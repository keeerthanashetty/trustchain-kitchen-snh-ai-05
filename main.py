"""FastAPI grocery API and static frontend for TrustChain Kitchen."""

from __future__ import annotations

import base64
import io
import json
import os
import tempfile
import threading
import uuid
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import requests
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from PIL import Image
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import AliasChoices, BaseModel, ConfigDict, Field

from audit_engine import (
    Ingredient,
    KitchenInput,
    MacroTargets,
    Nutrition,
    Recipe,
    append_audit,
    create_audit,
    load_history,
    record_feedback,
    review_with_ollama,
    save_history,
)


APP_DIR = Path(__file__).resolve().parent
load_dotenv(APP_DIR / ".env")
STATIC_DIR = APP_DIR / "static"
SAMPLE_PATH = APP_DIR / "sample_input.json"
DATA_PATH = Path(os.environ.get("TRUSTCHAIN_GROCERY_DATA", APP_DIR / "grocery_data.json"))
HISTORY_PATH = APP_DIR / "audit_history.json"
_DATA_LOCK = threading.RLock()

app = FastAPI(title="TrustChain Smart Grocery API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class GroceryItem(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="allow")

    name: str = Field(
        min_length=1,
        validation_alias=AliasChoices("name", "item_name"),
    )
    quantity: str | None = None
    unit: str | None = None
    healthy_swap: str | None = None
    category: str | None = None


class IdealInventoryRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    household_id: str = "default"
    item_name: str | None = None
    name: str | None = None
    quantity: str | None = None
    unit: str | None = None
    healthy_swap: str | None = None
    category: str | None = None
    items: list[GroceryItem] | None = None


class CartRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    household_id: str = "default"
    items: list[GroceryItem] | None = None
    shopping_list_id: str | None = None
    recipe_input: KitchenInput | None = None
    platform: str | None = None


class AuditRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    input: KitchenInput
    use_ollama: bool = False
    ollama_model: str = "llama3.2"


class AuditFeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approved: bool
    notes: str = ""


class ReconcileShoppingListRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[GroceryItem]
    source_label: str = "recipe"


class VisionDetectedItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str = Field(min_length=1)
    category: Literal["fruits", "vegetables", "dairy", "proteins", "staples"] = "staples"
    quantity: str | None = None
    unit: str | None = None
    freshness_status: Literal["fresh", "use_soon", "rotten"] = "fresh"
    spoilage_cues: list[str] = Field(default_factory=list)
    days_remaining: int = Field(default=5, ge=0)
    essential: bool = False
    healthy_swap: str | None = None


class VisionScanResult(BaseModel):
    model_config = ConfigDict(extra="ignore")

    items: list[VisionDetectedItem] = Field(default_factory=list)


class CartDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    approved: bool | None = None
    decision: str | None = None
    notes: str = ""


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _default_state() -> dict[str, Any]:
    try:
        sample = json.loads(SAMPLE_PATH.read_text(encoding="utf-8"))
        starter_inventory = sample["detected_ingredients"]
    except (OSError, json.JSONDecodeError, KeyError, TypeError) as exc:
        raise RuntimeError(f"Could not initialize grocery inventory from {SAMPLE_PATH}: {exc}") from exc
    return {
        "version": 1,
        "inventory": {"default": starter_inventory},
        "spoiled_inventory": {},
        "ideal_inventory": {},
        "weekly_lists": {},
        "carts": {},
        "orders": {},
    }


def _read_state_unlocked() -> dict[str, Any]:
    if not DATA_PATH.exists():
        return _default_state()
    try:
        state = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=500, detail=f"Could not read grocery data: {exc}") from exc
    required = ("inventory", "ideal_inventory", "weekly_lists", "carts", "orders")
    if not isinstance(state, dict) or any(not isinstance(state.get(key), dict) for key in required):
        raise HTTPException(status_code=500, detail="Grocery data has an invalid structure.")
    state.setdefault("spoiled_inventory", {})
    return state


def _write_state_unlocked(state: dict[str, Any]) -> None:
    DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
    temp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=DATA_PATH.parent,
            prefix=f".{DATA_PATH.name}.",
            suffix=".tmp",
            delete=False,
        ) as temp_file:
            temp_path = temp_file.name
            json.dump(state, temp_file, indent=2, ensure_ascii=False)
            temp_file.write("\n")
            temp_file.flush()
            os.fsync(temp_file.fileno())
        os.replace(temp_path, DATA_PATH)
    except OSError as exc:
        if temp_path and os.path.exists(temp_path):
            os.unlink(temp_path)
        raise HTTPException(status_code=500, detail=f"Could not save grocery data: {exc}") from exc


def _as_items(items: list[dict[str, Any]]) -> list[GroceryItem]:
    return [GroceryItem.model_validate(item) for item in items]


def _audit_items(
    desired_items: list[dict[str, Any]],
    recipe_name: str,
    inventory: list[dict[str, Any]],
) -> dict[str, Any]:
    if not desired_items:
        return {
            "trace_id": str(uuid.uuid4()),
            "created_at": _now_iso(),
            "recipe_name": recipe_name,
            "decision": "approve",
            "risk_score": 0,
            "confidence": 0.75,
            "calibrated_confidence": 0.75,
            "calibration_feedback_count": 0,
            "missing_items": [],
            "healthy_swaps": [],
            "macro_violations": [],
            "evidence": [
                {
                    "check": "ingredient_availability",
                    "result": "not_applicable",
                    "detail": "There are no desired grocery items to compare.",
                }
            ],
            "input_snapshot": None,
            "llm_review": None,
            "feedback": None,
        }

    def audit_ingredient(item: dict[str, Any]) -> Ingredient:
        return Ingredient(
            name=item["name"],
            quantity=item.get("quantity"),
            unit=item.get("unit"),
            healthy_swap=item.get("healthy_swap"),
        )

    validated_inventory = [audit_ingredient(item) for item in inventory]
    recipe_ingredients = [audit_ingredient(item) for item in desired_items]
    audit_input = KitchenInput(
        detected_ingredients=validated_inventory,
        proposed_recipe=Recipe(
            name=recipe_name,
            ingredients=recipe_ingredients,
            nutrition_per_serving=Nutrition(
                calories=0,
                protein_g=0,
                carbs_g=0,
                fat_g=0,
            ),
        ),
        macro_targets=MacroTargets(),
    )
    return create_audit(audit_input)


def _comparison(state: dict[str, Any], household_id: str) -> dict[str, Any]:
    inventory = state["inventory"].get(household_id, [])
    ideal_items = state["ideal_inventory"].get(household_id, [])
    audit = _audit_items(ideal_items, "Ideal inventory comparison", inventory)
    return {
        "household_id": household_id,
        "inventory": inventory,
        "ideal_inventory": ideal_items,
        "missing_items": audit["missing_items"],
        "healthy_swaps": audit["healthy_swaps"],
        "macro_violations": audit["macro_violations"],
        "decision": audit["decision"],
        "risk_score": audit["risk_score"],
        "audit": audit,
    }


def _persist_audit(trace: dict[str, Any]) -> None:
    try:
        append_audit(HISTORY_PATH, trace)
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=f"Could not save audit trace: {exc}") from exc


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/grocery/inventory/{household_id}")
def get_inventory(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        return {"household_id": household_id, "inventory": state["inventory"].get(household_id, [])}


@app.get("/api/grocery/ideal-inventory/{household_id}")
def get_ideal_inventory(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        return {
            "household_id": household_id,
            "items": state["ideal_inventory"].get(household_id, []),
        }


@app.post("/api/grocery/ideal-inventory")
def add_ideal_inventory(request: IdealInventoryRequest) -> dict[str, Any]:
    if request.items is not None:
        submitted = [item.model_dump() for item in request.items]
    else:
        item_name = (request.item_name or request.name or "").strip()
        if not item_name:
            raise HTTPException(status_code=422, detail="Provide item_name, name, or items.")
        submitted = [
            GroceryItem(
                name=item_name,
                quantity=request.quantity,
                unit=request.unit,
                healthy_swap=request.healthy_swap,
                category=request.category,
            ).model_dump()
        ]
    with _DATA_LOCK:
        state = _read_state_unlocked()
        current = state["ideal_inventory"].setdefault(request.household_id, [])
        for item in submitted:
            identity = (item["name"].casefold(), (item.get("unit") or "").casefold())
            current[:] = [
                existing
                for existing in current
                if (
                    existing["name"].casefold(),
                    (existing.get("unit") or "").casefold(),
                )
                != identity
            ]
            current.append(item)
        _write_state_unlocked(state)
        return {"household_id": request.household_id, "items": current}


@app.delete("/api/grocery/ideal-inventory/{household_id}")
def remove_ideal_inventory(
    household_id: str,
    item_name: str = Query(min_length=1),
    unit: str = "",
) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        items = state["ideal_inventory"].get(household_id, [])
        kept = [
            item
            for item in items
            if not (
                item["name"].casefold() == item_name.casefold()
                and (item.get("unit") or "").casefold() == unit.casefold()
            )
        ]
        state["ideal_inventory"][household_id] = kept
        _write_state_unlocked(state)
        return {"household_id": household_id, "items": kept}


@app.get("/api/grocery/ideal-inventory/{household_id}/comparison")
def compare_ideal_inventory(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        return _comparison(_read_state_unlocked(), household_id)


@app.post("/api/grocery/ideal-inventory/{household_id}/generate-shopping-list")
def generate_shopping_list(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        comparison = _comparison(state, household_id)
        audit = comparison["audit"]
        _persist_audit(audit)
        shopping_list = {
            "shopping_list_id": str(uuid.uuid4()),
            "household_id": household_id,
            "created_at": _now_iso(),
            "items": audit["missing_items"],
            "healthy_swaps": audit["healthy_swaps"],
            "decision": audit["decision"],
            "risk_score": audit["risk_score"],
            "audit": audit,
        }
        state["weekly_lists"][household_id] = shopping_list
        _write_state_unlocked(state)
        return shopping_list


@app.get("/api/grocery/weekly-list/{household_id}/shopping")
def get_weekly_shopping_list(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        shopping_list = state["weekly_lists"].get(household_id)
        if shopping_list is None:
            return {
                "household_id": household_id,
                "shopping_list": None,
                "items": [],
                "healthy_swaps": [],
            }
        return deepcopy(shopping_list)


@app.get("/api/grocery/weekly-list/{household_id}/compare")
def compare_weekly_shopping_list(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        shopping_list = state["weekly_lists"].get(household_id)
        if shopping_list is None:
            return _comparison(state, household_id)
        return {
            "household_id": household_id,
            "shopping_list_id": shopping_list["shopping_list_id"],
            "items": shopping_list["items"],
            "healthy_swaps": shopping_list["healthy_swaps"],
            "decision": shopping_list["decision"],
            "risk_score": shopping_list["risk_score"],
            "audit": shopping_list["audit"],
        }


@app.post("/api/grocery/cart")
def create_cart(request: CartRequest) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        shopping_list = None
        if request.shopping_list_id:
            candidate = state["weekly_lists"].get(request.household_id)
            if candidate and candidate["shopping_list_id"] == request.shopping_list_id:
                shopping_list = candidate
            else:
                raise HTTPException(status_code=404, detail="Shopping list not found.")

        if request.recipe_input is not None:
            audit = create_audit(request.recipe_input)
        elif shopping_list is not None:
            audit = deepcopy(shopping_list["audit"])
        else:
            items = request.items or []
            if not items:
                raise HTTPException(
                    status_code=422,
                    detail="Provide items, recipe_input, or a shopping_list_id.",
                )
            audit = _audit_items(
                [item.model_dump() for item in items],
                "Grocery cart",
                state["inventory"].get(request.household_id, []),
            )

        _persist_audit(audit)
        cart_items = (
            [item.model_dump() for item in request.items]
            if request.items is not None
            else shopping_list["items"] + shopping_list["healthy_swaps"]
            if shopping_list
            else audit["missing_items"] + audit["healthy_swaps"]
        )
        cart = {
            "cart_id": str(uuid.uuid4()),
            "household_id": request.household_id,
            "platform": request.platform,
            "created_at": _now_iso(),
            "items": cart_items,
            "status": "pending",
            "decision": audit["decision"],
            "risk_score": audit["risk_score"],
            "missing_items": audit["missing_items"],
            "healthy_swaps": audit["healthy_swaps"],
            "audit": audit,
        }
        state["carts"][cart["cart_id"]] = cart
        _write_state_unlocked(state)
        return deepcopy(cart)


@app.get("/api/grocery/cart/{cart_id}")
def get_cart(cart_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        cart = _read_state_unlocked()["carts"].get(cart_id)
        if cart is None:
            raise HTTPException(status_code=404, detail="Cart not found.")
        return deepcopy(cart)


@app.post("/api/grocery/cart/{cart_id}/decision")
def decide_cart(cart_id: str, request: CartDecisionRequest) -> dict[str, Any]:
    approved = request.approved
    if approved is None and request.decision is not None:
        normalized = request.decision.strip().casefold()
        if normalized not in {"approve", "approved", "reject", "rejected"}:
            raise HTTPException(status_code=422, detail="Decision must be approve or reject.")
        approved = normalized in {"approve", "approved"}
    if approved is None:
        raise HTTPException(status_code=422, detail="Provide approved or decision.")

    with _DATA_LOCK:
        state = _read_state_unlocked()
        cart = state["carts"].get(cart_id)
        if cart is None:
            raise HTTPException(status_code=404, detail="Cart not found.")
        if cart["status"] != "pending":
            same_decision = cart.get("approved") is approved or (
                approved and cart.get("cart_decision") == "blocked_by_audit"
            )
            if same_decision:
                return deepcopy(cart)
            raise HTTPException(status_code=409, detail="Cart already has a final decision.")

        if approved and cart["audit"]["decision"] == "reject":
            cart["status"] = "blocked"
            cart["approved"] = False
            cart["cart_decision"] = "blocked_by_audit"
        elif approved:
            cart["status"] = "approved"
            cart["approved"] = True
            cart["cart_decision"] = "approved"
            order = {
                "order_id": str(uuid.uuid4()),
                "household_id": cart["household_id"],
                "cart_id": cart_id,
                "platform": cart.get("platform"),
                "created_at": _now_iso(),
                "items": cart["items"],
                "decision": cart["decision"],
                "risk_score": cart["risk_score"],
                "missing_items": cart["missing_items"],
                "healthy_swaps": cart["healthy_swaps"],
                "audit": cart["audit"],
            }
            state["orders"].setdefault(cart["household_id"], []).append(order)
        else:
            cart["status"] = "rejected"
            cart["approved"] = False
            cart["cart_decision"] = "rejected_by_user"

        cart["decision_notes"] = request.notes
        cart["decided_at"] = _now_iso()
        _write_state_unlocked(state)
        return deepcopy(cart)


@app.get("/api/grocery/orders/{household_id}")
def get_orders(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        orders = _read_state_unlocked()["orders"].get(household_id, [])
        return {"household_id": household_id, "orders": orders}


# ---------------------------------------------------------------------------
# TrustChain Audit, Spoilage, Recipe Recommendations & Platform Comparison APIs
# ---------------------------------------------------------------------------

_SPOILAGE_CATALOG: dict[str, tuple[int, str, bool]] = {
    "chicken breast": (2, "Use or freeze within 48 hours", False),
    "broccoli": (3, "Keep in crisper drawer; cook soon", True),
    "greek yogurt": (5, "Refrigerate at <=4°C", False),
    "plain greek yogurt": (5, "Refrigerate at <=4°C", False),
    "sour cream": (6, "Keep sealed in fridge", False),
    "spinach": (2, "High moisture—use in smoothies or sauté", True),
    "milk": (3, "Store on middle shelf, not door", False),
    "garlic": (14, "Keep in cool, dry, ventilated spot", True),
    "brown rice": (90, "Airtight pantry container", False),
    "olive oil": (180, "Store away from heat and light", False),
    "avocado": (2, "Ripening fast—use soon", True),
    "tomato": (3, "Store stem-side down", True),
    "banana": (2, "Use before over-ripening", True),
}

_PRODUCE_KEYWORDS = {
    "broccoli",
    "spinach",
    "garlic",
    "avocado",
    "tomato",
    "banana",
    "apple",
    "carrot",
    "onion",
    "pepper",
    "lettuce",
    "cucumber",
    "lemon",
    "berries",
    "kale",
}

_PLATFORM_PROFILES: dict[str, dict[str, Any]] = {
    "blinkit": {
        "id": "blinkit",
        "name": "Blinkit",
        "eta_minutes": 11,
        "delivery_fee": 25,
        "handling_fee": 5,
        "coupon_code": "BLINK20",
        "coupon_min_subtotal": 120,
        "coupon_discount": 20,
        "multiplier": 1.0,
        "tagline": "10-min express delivery",
    },
    "zepto": {
        "id": "zepto",
        "name": "Zepto",
        "eta_minutes": 14,
        "delivery_fee": 19,
        "handling_fee": 4,
        "coupon_code": "ZEPTO15",
        "coupon_min_subtotal": 120,
        "coupon_discount": 15,
        "multiplier": 0.96,
        "tagline": "Lowest delivery fee",
    },
    "instamart": {
        "id": "instamart",
        "name": "Swiggy Instamart",
        "eta_minutes": 18,
        "delivery_fee": 29,
        "handling_fee": 6,
        "coupon_code": "INSTA25",
        "coupon_min_subtotal": 120,
        "coupon_discount": 25,
        "multiplier": 1.04,
        "tagline": "Wide fresh-produce stock",
    },
}


def _enrich_spoilage_items(inventory: list[dict[str, Any]]) -> list[dict[str, Any]]:
    enriched: list[dict[str, Any]] = []
    for item in inventory:
        name_key = item["name"].strip().casefold()
        catalog_entry = _SPOILAGE_CATALOG.get(name_key)
        default_days = 4 + (sum(ord(ch) for ch in name_key) % 10)
        is_produce = catalog_entry[2] if catalog_entry else any(k in name_key for k in _PRODUCE_KEYWORDS)
        days_remaining = (
            int(item["days_remaining"])
            if isinstance(item.get("days_remaining"), (int, float))
            else (catalog_entry[0] if catalog_entry else default_days)
        )
        if item.get("spoiled") is True:
            days_remaining = 0
        tip = catalog_entry[1] if catalog_entry else "Store in airtight container"
        if days_remaining <= 0:
            urgency = "spoiled"
        elif days_remaining <= 2:
            urgency = "urgent"
        elif days_remaining <= 5:
            urgency = "soon"
        else:
            urgency = "fresh"
        enriched.append(
            {
                **item,
                "days_remaining": days_remaining,
                "urgency": urgency,
                "is_perishable_produce": is_produce,
                "storage_tip": tip,
            }
        )
    enriched.sort(key=lambda entry: entry["days_remaining"])
    return enriched


def _estimate_item_base_price(name: str) -> int:
    # Deterministic INR estimate derived from item name so prices stay stable across reloads.
    lower = name.strip().casefold()
    known = {
        "sour cream": 145,
        "plain greek yogurt": 110,
        "greek yogurt": 110,
        "chicken breast": 260,
        "brown rice": 165,
        "broccoli": 85,
        "olive oil": 390,
        "garlic": 45,
        "spinach": 40,
        "avocado": 160,
        "quinoa": 220,
        "paneer": 120,
        "tofu": 95,
    }
    if lower in known:
        return known[lower]
    return 60 + (sum(ord(ch) for ch in lower) % 140)


@app.get("/api/audit/sample")
def get_audit_sample() -> dict[str, Any]:
    try:
        return json.loads(SAMPLE_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=500, detail=f"Could not read sample input: {exc}") from exc


@app.post("/api/audit")
def run_audit(request: AuditRequest) -> dict[str, Any]:
    try:
        history = load_history(HISTORY_PATH)
        trace = create_audit(request.input, history.get("calibration"))
        append_audit(HISTORY_PATH, trace)
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    ollama_error: str | None = None
    if request.use_ollama:
        try:
            review = review_with_ollama(trace, model=request.ollama_model.strip() or "llama3.2")
            trace["llm_review"] = review
            current_history = load_history(HISTORY_PATH)
            for saved_trace in current_history["traces"]:
                if saved_trace.get("trace_id") == trace["trace_id"]:
                    saved_trace["llm_review"] = review
                    break
            save_history(HISTORY_PATH, current_history)
        except RuntimeError as exc:
            ollama_error = str(exc)

    return {"trace": trace, "ollama_error": ollama_error}


@app.get("/api/audit/history")
def get_audit_history() -> dict[str, Any]:
    try:
        return load_history(HISTORY_PATH)
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/audit/{trace_id}/feedback")
def submit_audit_feedback(trace_id: str, request: AuditFeedbackRequest) -> dict[str, Any]:
    try:
        calibration = record_feedback(
            HISTORY_PATH,
            trace_id,
            approved=request.approved,
            notes=request.notes,
        )
        history = load_history(HISTORY_PATH)
        updated_trace = next(
            (item for item in history["traces"] if item.get("trace_id") == trace_id),
            None,
        )
        if updated_trace is None:
            raise HTTPException(status_code=404, detail="Audit trace not found.")
        return {"trace": updated_trace, "calibration": calibration}
    except RuntimeError as exc:
        status_code = 404 if "not found" in str(exc).casefold() else 500
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc


@app.get("/api/grocery/spoilage/{household_id}")
def get_spoilage_alerts(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        inventory = state["inventory"].get(household_id, [])
        spoiled_inventory = state.get("spoiled_inventory", {}).get(household_id, [])
    return {
        "household_id": household_id,
        "items": _enrich_spoilage_items(inventory),
        "spoiled_items": spoiled_inventory,
    }


_ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}


def _mock_vision_scan(filename: str) -> list[dict[str, Any]]:
    """Deterministic offline VLM fallback returning fresh, use_soon, and rotten items."""
    lower_name = (filename or "").casefold()
    items: list[dict[str, Any]] = [
        {
            "name": "broccoli",
            "category": "vegetables",
            "quantity": "1",
            "unit": "head",
            "freshness_status": "use_soon",
            "spoilage_cues": ["slight yellowing on outer florets"],
            "days_remaining": 2,
            "essential": True,
        },
        {
            "name": "chicken breast",
            "category": "proteins",
            "quantity": "350",
            "unit": "g",
            "freshness_status": "use_soon",
            "spoilage_cues": ["chilled pack near use-by window"],
            "days_remaining": 2,
            "essential": True,
        },
        {
            "name": "garlic",
            "category": "vegetables",
            "quantity": "2",
            "unit": "cloves",
            "freshness_status": "fresh",
            "spoilage_cues": [],
            "days_remaining": 14,
            "essential": False,
        },
        {
            "name": "brown rice",
            "category": "staples",
            "quantity": "200",
            "unit": "g",
            "freshness_status": "fresh",
            "spoilage_cues": [],
            "days_remaining": 90,
            "essential": True,
        },
        {
            "name": "olive oil",
            "category": "staples",
            "quantity": "1",
            "unit": "tbsp",
            "freshness_status": "fresh",
            "spoilage_cues": [],
            "days_remaining": 180,
            "essential": False,
        },
        {
            "name": "spinach",
            "category": "vegetables",
            "quantity": "150",
            "unit": "g",
            "freshness_status": "rotten",
            "spoilage_cues": ["darkened slimy leaves", "wilting and moisture pooling"],
            "days_remaining": 0,
            "essential": True,
        },
        {
            "name": "strawberries",
            "category": "fruits",
            "quantity": "200",
            "unit": "g",
            "freshness_status": "rotten",
            "spoilage_cues": ["white fuzzy mold spots", "soft bruised skin"],
            "days_remaining": 0,
            "essential": False,
        },
    ]
    if "milk" in lower_name or "dairy" in lower_name:
        items.append(
            {
                "name": "milk",
                "category": "dairy",
                "quantity": "1",
                "unit": "L",
                "freshness_status": "rotten",
                "spoilage_cues": ["curdled separation", "bloated carton"],
                "days_remaining": 0,
                "essential": True,
            }
        )
    return items


def _prepare_image_payload(image_bytes: bytes, content_type: str) -> tuple[str, str]:
    """Downscale large phone/studio photos to <=1024px JPEG for fast VLM inference."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            img.thumbnail((1024, 1024))
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=85)
            return base64.b64encode(buf.getvalue()).decode("ascii"), "image/jpeg"
    except Exception:
        mime = content_type if content_type in {"image/jpeg", "image/png", "image/webp"} else "image/jpeg"
        return base64.b64encode(image_bytes).decode("ascii"), mime


def _analyze_fridge_image_with_vlm(
    image_bytes: bytes,
    filename: str,
    provider: str | None = None,
    content_type: str = "image/jpeg",
) -> tuple[VisionScanResult, str, str | None]:
    selected_provider = (provider or os.environ.get("VISION_PROVIDER", "mock")).strip().casefold()
    prompt = (
        "Inspect this fridge or grocery photo and list every clearly visible food item. "
        "Classify each item's freshness_status as 'fresh', 'use_soon', or 'rotten', "
        "include any visible spoilage_cues (empty array if fresh), estimate days_remaining, "
        "and set essential=true for everyday staples like milk, eggs, bread, spinach, chicken, rice."
    )
    encoded, mime_type = _prepare_image_payload(image_bytes, content_type)

    if selected_provider == "gemini":
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        primary_model = os.environ.get("GEMINI_VISION_MODEL", "gemini-3.5-flash").strip() or "gemini-3.5-flash"
        if not api_key:
            fallback = VisionScanResult.model_validate({"items": _mock_vision_scan(filename)})
            return fallback, "mock_vision_fallback", "GEMINI_API_KEY is not set; used offline fallback."

        response_schema = {
            "type": "OBJECT",
            "properties": {
                "items": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "name": {"type": "STRING"},
                            "category": {
                                "type": "STRING",
                                "enum": ["fruits", "vegetables", "dairy", "proteins", "staples"],
                            },
                            "quantity": {"type": "STRING", "nullable": True},
                            "unit": {"type": "STRING", "nullable": True},
                            "freshness_status": {
                                "type": "STRING",
                                "enum": ["fresh", "use_soon", "rotten"],
                            },
                            "spoilage_cues": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "days_remaining": {"type": "INTEGER"},
                            "essential": {"type": "BOOLEAN"},
                        },
                        "required": ["name", "category", "freshness_status", "spoilage_cues", "days_remaining", "essential"],
                    },
                }
            },
            "required": ["items"],
        }

        candidate_models = list(
            dict.fromkeys([primary_model, "gemini-3.5-flash", "gemini-3-flash-preview", "gemini-3.5-flash-lite"])
        )
        last_error = "Unknown Gemini error"
        for model in candidate_models:
            try:
                resp = requests.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    headers={"x-goog-api-key": api_key},
                    json={
                        "contents": [
                            {
                                "parts": [
                                    {"text": prompt},
                                    {"inlineData": {"mimeType": mime_type, "data": encoded}},
                                ]
                            }
                        ],
                        "generationConfig": {
                            "responseMimeType": "application/json",
                            "responseSchema": response_schema,
                        },
                    },
                    timeout=30,
                )
                resp.raise_for_status()
                body = resp.json()
                text = body["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(text)
                return VisionScanResult.model_validate(parsed), f"gemini:{model}", None
            except Exception as exc:
                last_error = str(exc)
                if isinstance(exc, requests.HTTPError) and exc.response is not None:
                    try:
                        last_error = exc.response.json().get("error", {}).get("message", last_error)
                    except Exception:
                        pass
                continue

        fallback = VisionScanResult.model_validate({"items": _mock_vision_scan(filename)})
        return (
            fallback,
            "mock_vision_fallback",
            f"Gemini vision unavailable ({last_error}); used offline fallback.",
        )

    if selected_provider == "ollama":
        endpoint = os.environ.get("OLLAMA_VISION_ENDPOINT", "http://localhost:11434/api/generate")
        model = os.environ.get("OLLAMA_VISION_MODEL", "llama3.2-vision")
        try:
            resp = requests.post(
                endpoint,
                json={
                    "model": model,
                    "prompt": prompt,
                    "images": [encoded],
                    "format": "json",
                    "stream": False,
                },
                timeout=30,
            )
            resp.raise_for_status()
            parsed = json.loads(resp.json()["response"])
            return VisionScanResult.model_validate(parsed), f"ollama:{model}", None
        except Exception as exc:  # Fallback cleanly to mock mode if local VLM is unavailable.
            fallback = VisionScanResult.model_validate({"items": _mock_vision_scan(filename)})
            return fallback, "mock_vision_fallback", f"Ollama vision unavailable ({exc}); used offline fallback."

    return VisionScanResult.model_validate({"items": _mock_vision_scan(filename)}), "mock_vision", None


@app.post("/api/grocery/inventory/{household_id}/scan-image")
async def scan_fridge_image(
    household_id: str,
    file: UploadFile = File(...),
    auto_reconcile_spoiled: bool = Form(False),
    provider: str | None = Form(None),
) -> dict[str, Any]:
    content_type = (file.content_type or "").casefold()
    ext = Path(file.filename or "").suffix.casefold()
    if content_type not in _ALLOWED_IMAGE_TYPES and ext not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise HTTPException(
            status_code=422,
            detail="Unsupported image format. Upload JPG, PNG, or WebP.",
        )

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=422, detail="Uploaded image file is empty.")

    normalized_mime = "image/jpeg" if content_type == "image/jpg" else content_type
    scan_result, provider_used, provider_warning = _analyze_fridge_image_with_vlm(
        image_bytes,
        file.filename or "fridge.jpg",
        provider=provider,
        content_type=normalized_mime or "image/jpeg",
    )

    usable_items: list[dict[str, Any]] = []
    spoiled_items: list[dict[str, Any]] = []
    for detected in scan_result.items:
        item_dict = detected.model_dump()
        if detected.freshness_status == "rotten":
            item_dict["spoiled"] = True
            item_dict["days_remaining"] = 0
            spoiled_items.append(item_dict)
        else:
            if detected.freshness_status == "use_soon" and item_dict["days_remaining"] > 3:
                item_dict["days_remaining"] = 2
            usable_items.append(item_dict)

    replacement_shopping_list: dict[str, Any] | None = None
    with _DATA_LOCK:
        state = _read_state_unlocked()
        state["inventory"][household_id] = usable_items
        state.setdefault("spoiled_inventory", {})[household_id] = spoiled_items

        if auto_reconcile_spoiled and spoiled_items:
            spoiled_replacements = [
                {
                    "name": item["name"],
                    "quantity": item.get("quantity"),
                    "unit": item.get("unit"),
                    "healthy_swap": item.get("healthy_swap"),
                    "category": item.get("category"),
                }
                for item in spoiled_items
            ]
            ideal_comparison = _comparison(state, household_id)
            existing_weekly = state["weekly_lists"].get(household_id)
            existing_items = existing_weekly.get("items", []) if existing_weekly else []
            merged: list[dict[str, Any]] = []
            seen: set[tuple[str, str]] = set()
            for src in [*existing_items, *ideal_comparison["missing_items"], *spoiled_replacements]:
                key = (src["name"].strip().casefold(), (src.get("unit") or "").strip().casefold())
                if key in seen:
                    continue
                seen.add(key)
                merged.append(src)
            audit = _audit_items(merged, "Spoiled replacement & weekly list", usable_items)
            _persist_audit(audit)
            replacement_shopping_list = {
                "shopping_list_id": str(uuid.uuid4()),
                "household_id": household_id,
                "created_at": _now_iso(),
                "items": merged,
                "healthy_swaps": audit["healthy_swaps"],
                "decision": audit["decision"],
                "risk_score": audit["risk_score"],
                "audit": audit,
                "reconciled_count": len(merged),
            }
            state["weekly_lists"][household_id] = replacement_shopping_list

        _write_state_unlocked(state)

    return {
        "household_id": household_id,
        "provider_used": provider_used,
        "provider_warning": provider_warning,
        "detected_items": [item.model_dump() for item in scan_result.items],
        "usable_items": usable_items,
        "spoiled_items": spoiled_items,
        "replacement_shopping_list": replacement_shopping_list,
    }


_RECIPE_GUIDES: dict[str, dict[str, Any]] = {
    "Chicken, Brown Rice & Broccoli Bowl": {
        "prep_minutes": 10,
        "cook_minutes": 20,
        "instructions": [
            "Rinse 150 g brown rice and simmer in 350 ml salted water for 18 minutes until tender; drain excess water.",
            "Dice 300 g chicken breast into bite-sized cubes and season with salt, pepper, and a pinch of garlic.",
            "Heat 1 tbsp olive oil in a skillet over medium-high heat and sear chicken for 6–7 minutes until golden and cooked through.",
            "Steam or blanch 1 head of broccoli florets for 3–4 minutes until bright green and tender-crisp.",
            "Divide rice, chicken, and broccoli into 2 bowls and top with 2 tbsp sour cream (or plain Greek yogurt).",
        ],
    },
    "Garlic Stir-Fry Chicken & Broccoli": {
        "prep_minutes": 8,
        "cook_minutes": 12,
        "instructions": [
            "Slice 300 g chicken breast into thin strips and chop 1 head of broccoli into small, even florets.",
            "Mince 2 cloves of garlic finely so it infuses the oil evenly.",
            "Heat 1 tbsp olive oil in a wide wok or skillet over medium-high heat; stir-fry chicken 5 minutes until browned.",
            "Toss in the minced garlic and broccoli florets with 2 tbsp water; cover and steam-fry 4 minutes until tender-crisp.",
            "Season to taste with salt and cracked black pepper and serve hot across 2 portions.",
        ],
    },
    "Roasted Broccoli & Garlic Brown Rice Bowl": {
        "prep_minutes": 10,
        "cook_minutes": 22,
        "instructions": [
            "Cook 150 g brown rice in boiling salted water for 18–20 minutes until fluffy.",
            "Toss 1 head chopped broccoli and 2 minced garlic cloves with 1 tbsp olive oil, salt, and pepper.",
            "Roast at 210°C (or pan-char in a hot skillet) for 10–12 minutes until edges caramelize.",
            "Slice 1 avocado (or spoon plain Greek yogurt as a light creamy swap).",
            "Layer warm brown rice, roasted garlic broccoli, and avocado into 2 serving bowls.",
        ],
    },
    "Smashed Avocado & Tomato Sourdough Toast": {
        "prep_minutes": 7,
        "cook_minutes": 5,
        "instructions": [
            "Toast 2 thick slices of bread until golden and crisp.",
            "Halve 1 ripe avocado, scoop into a bowl, and mash with juice from 1/2 lemon, salt, and pepper.",
            "Wilt 100 g fresh spinach in a dry warm pan for 60 seconds, or layer raw leaves directly over toast.",
            "Halve 150 g cherry tomatoes and scatter over the mashed avocado.",
            "Finish with a squeeze of fresh lemon and serve immediately.",
        ],
    },
    "Crispy Paneer & Quinoa Power Bowl": {
        "prep_minutes": 10,
        "cook_minutes": 18,
        "instructions": [
            "Rinse 150 g quinoa and simmer in 300 ml water for 14 minutes until fluffy.",
            "Cube 200 g paneer (or firm tofu) and pan-sear in 1 tbsp olive oil for 4–5 minutes until crisp on all sides.",
            "Steam 1 head of broccoli florets for 3 minutes until bright green.",
            "Slice 1 ripe avocado and assemble quinoa, broccoli, and crispy paneer in 2 bowls.",
        ],
    },
}


@app.get("/api/recipes/recommendations/{household_id}")
def get_recipe_recommendations(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        inventory = _read_state_unlocked()["inventory"].get(household_id, [])

    enriched_inventory = _enrich_spoilage_items(inventory)
    # Use only fresh, non-spoiled ingredients currently in household inventory.
    fresh_enriched = [item for item in enriched_inventory if item["urgency"] != "spoiled"]
    fresh_inventory = [
        {
            "name": item["name"],
            "quantity": item.get("quantity"),
            "unit": item.get("unit"),
            "healthy_swap": item.get("healthy_swap"),
        }
        for item in fresh_enriched
    ]
    fresh_names = {item["name"].strip().casefold() for item in fresh_inventory}
    perishable_names = {
        item["name"].strip().casefold()
        for item in fresh_enriched
        if item.get("is_perishable_produce") or item["urgency"] in {"urgent", "soon"}
    }

    try:
        calibration = load_history(HISTORY_PATH).get("calibration")
    except RuntimeError:
        calibration = None

    sample_payload = json.loads(SAMPLE_PATH.read_text(encoding="utf-8"))
    candidates: list[dict[str, Any]] = [
        sample_payload,
        {
            "schema_version": "1.0",
            "detected_ingredients": fresh_inventory,
            "proposed_recipe": {
                "name": "Garlic Stir-Fry Chicken & Broccoli",
                "description": "Zero-waste skillet prioritizing perishable broccoli and expiring chicken breast.",
                "servings": 2,
                "ingredients": [
                    {"name": "chicken breast", "quantity": "300", "unit": "g"},
                    {"name": "broccoli", "quantity": "1", "unit": "head"},
                    {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
                    {"name": "garlic", "quantity": "2", "unit": "cloves"},
                ],
                "nutrition_per_serving": {
                    "calories": 410,
                    "protein_g": 44,
                    "carbs_g": 12,
                    "fat_g": 19,
                },
            },
            "macro_targets": sample_payload.get("macro_targets", {}),
        },
        {
            "schema_version": "1.0",
            "detected_ingredients": fresh_inventory,
            "proposed_recipe": {
                "name": "Roasted Broccoli & Garlic Brown Rice Bowl",
                "description": "Plant-forward bowl rescuing fresh broccoli and garlic with pantry rice.",
                "servings": 2,
                "ingredients": [
                    {"name": "broccoli", "quantity": "1", "unit": "head"},
                    {"name": "garlic", "quantity": "2", "unit": "cloves"},
                    {"name": "brown rice", "quantity": "150", "unit": "g"},
                    {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
                    {"name": "avocado", "quantity": "1", "unit": "whole", "healthy_swap": "plain Greek yogurt"},
                ],
                "nutrition_per_serving": {
                    "calories": 480,
                    "protein_g": 14,
                    "carbs_g": 64,
                    "fat_g": 18,
                },
            },
            "macro_targets": sample_payload.get("macro_targets", {}),
        },
        {
            "schema_version": "1.0",
            "detected_ingredients": fresh_inventory,
            "proposed_recipe": {
                "name": "Smashed Avocado & Tomato Sourdough Toast",
                "description": "Quick fresh breakfast using ripe avocado, spinach, cherry tomatoes, and lemon.",
                "servings": 2,
                "ingredients": [
                    {"name": "bread", "quantity": "2", "unit": "slices"},
                    {"name": "avocado", "quantity": "1", "unit": "whole"},
                    {"name": "spinach", "quantity": "100", "unit": "g"},
                    {"name": "cherry tomatoes", "quantity": "150", "unit": "g"},
                    {"name": "lemon", "quantity": "1", "unit": "whole"},
                ],
                "nutrition_per_serving": {
                    "calories": 360,
                    "protein_g": 11,
                    "carbs_g": 42,
                    "fat_g": 17,
                },
            },
            "macro_targets": sample_payload.get("macro_targets", {}),
        },
        {
            "schema_version": "1.0",
            "detected_ingredients": fresh_inventory,
            "proposed_recipe": {
                "name": "Crispy Paneer & Quinoa Power Bowl",
                "description": "High-fiber bowl using fresh broccoli alongside specialty grains.",
                "servings": 2,
                "ingredients": [
                    {"name": "paneer", "quantity": "200", "unit": "g", "healthy_swap": "tofu"},
                    {"name": "quinoa", "quantity": "150", "unit": "g"},
                    {"name": "broccoli", "quantity": "1", "unit": "head"},
                    {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
                    {"name": "avocado", "quantity": "1", "unit": "whole"},
                ],
                "nutrition_per_serving": {
                    "calories": 690,
                    "protein_g": 28,
                    "carbs_g": 62,
                    "fat_g": 32,
                },
            },
            "macro_targets": sample_payload.get("macro_targets", {}),
        },
    ]

    recommendations: list[dict[str, Any]] = []
    for idx, candidate in enumerate(candidates):
        payload = {**candidate, "detected_ingredients": fresh_inventory}
        audit = create_audit(KitchenInput.model_validate(payload), calibration)
        recipe = payload["proposed_recipe"]
        ingredients = recipe["ingredients"]
        available = [
            ing for ing in ingredients if ing["name"].strip().casefold() in fresh_names
        ]
        perishable_used = [
            ing["name"]
            for ing in available
            if ing["name"].strip().casefold() in perishable_names
        ]
        matched = len(available)
        match_pct = round((matched / len(ingredients)) * 100) if ingredients else 0
        guide = _RECIPE_GUIDES.get(
            recipe["name"],
            {
                "prep_minutes": 10,
                "cook_minutes": 15,
                "instructions": [
                    "Prepare and measure all ingredients.",
                    "Cook protein and vegetables until tender and evenly seasoned.",
                    "Plate into bowls and serve warm.",
                ],
            },
        )
        recommendations.append(
            {
                "id": f"rec-{idx + 1}",
                "name": recipe["name"],
                "description": recipe.get("description", ""),
                "servings": recipe.get("servings", 1),
                "prep_minutes": guide["prep_minutes"],
                "cook_minutes": guide["cook_minutes"],
                "instructions": guide["instructions"],
                "ingredients": [
                    {
                        **ing,
                        "in_fridge": ing["name"].strip().casefold() in fresh_names,
                    }
                    for ing in ingredients
                ],
                "matched_count": matched,
                "total_ingredients": len(ingredients),
                "match_percent": match_pct,
                "perishable_used": perishable_used,
                "available_ingredients": available,
                "missing_ingredients": audit["missing_items"],
                "healthy_swaps": audit["healthy_swaps"],
                "nutrition_per_serving": recipe["nutrition_per_serving"],
                "audit_summary": {
                    "decision": audit["decision"],
                    "risk_score": audit["risk_score"],
                    "confidence": audit["confidence"],
                    "calibrated_confidence": audit["calibrated_confidence"],
                    "macro_violations": audit["macro_violations"],
                },
                "kitchen_input": payload,
            }
        )

    recommendations.sort(
        key=lambda rec: (len(rec["perishable_used"]), rec["match_percent"]),
        reverse=True,
    )
    return {"household_id": household_id, "recommendations": recommendations}


@app.post("/api/grocery/weekly-list/{household_id}/reconcile")
def reconcile_weekly_shopping_list(
    household_id: str, request: ReconcileShoppingListRequest
) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        ideal_comparison = _comparison(state, household_id)
        existing_weekly = state["weekly_lists"].get(household_id)
        existing_items = existing_weekly.get("items", []) if existing_weekly else []

        merged: list[dict[str, Any]] = []
        seen: set[tuple[str, str]] = set()
        for source_item in [
            *existing_items,
            *ideal_comparison["missing_items"],
            *[item.model_dump() for item in request.items],
        ]:
            key = (
                source_item["name"].strip().casefold(),
                (source_item.get("unit") or "").strip().casefold(),
            )
            if key in seen:
                continue
            seen.add(key)
            merged.append(source_item)

        audit = _audit_items(
            merged,
            f"Unified weekly shopping list ({request.source_label})",
            state["inventory"].get(household_id, []),
        )
        _persist_audit(audit)

        shopping_list = {
            "shopping_list_id": str(uuid.uuid4()),
            "household_id": household_id,
            "created_at": _now_iso(),
            "items": merged,
            "healthy_swaps": audit["healthy_swaps"],
            "decision": audit["decision"],
            "risk_score": audit["risk_score"],
            "audit": audit,
            "reconciled_count": len(merged),
        }
        state["weekly_lists"][household_id] = shopping_list
        _write_state_unlocked(state)
        return shopping_list


@app.delete("/api/grocery/weekly-list/{household_id}/items")
def remove_weekly_list_item(
    household_id: str,
    item_name: str = Query(min_length=1),
    unit: str = "",
) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        weekly = state["weekly_lists"].get(household_id)
        if weekly is None:
            raise HTTPException(status_code=404, detail="Weekly shopping list not found.")
        unit_filter = unit.strip().casefold()
        kept = [
            item
            for item in weekly.get("items", [])
            if not (
                item["name"].strip().casefold() == item_name.strip().casefold()
                and (not unit_filter or (item.get("unit") or "").strip().casefold() == unit_filter)
            )
        ]
        audit = _audit_items(
            kept,
            "Unified weekly shopping list",
            state["inventory"].get(household_id, []),
        )
        _persist_audit(audit)
        weekly["items"] = kept
        weekly["healthy_swaps"] = audit["healthy_swaps"]
        weekly["decision"] = audit["decision"]
        weekly["risk_score"] = audit["risk_score"]
        weekly["audit"] = audit
        weekly["reconciled_count"] = len(kept)
        _write_state_unlocked(state)
        return deepcopy(weekly)


@app.get("/api/grocery/platforms/compare/{household_id}")
def compare_platforms(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        weekly_list = state["weekly_lists"].get(household_id)
        if weekly_list is not None:
            items = weekly_list.get("items", [])
            shopping_list_id = weekly_list.get("shopping_list_id")
        else:
            comp = _comparison(state, household_id)
            items = comp["missing_items"]
            shopping_list_id = None

    platform_quotes: list[dict[str, Any]] = []
    for platform_id, profile in _PLATFORM_PROFILES.items():
        quoted_items = []
        subtotal = 0
        total_packs = 0
        for item in items:
            base = _estimate_item_base_price(item["name"])
            unit_price = max(15, round(base * profile["multiplier"]))
            pack_count = 1
            line_total = unit_price * pack_count
            subtotal += line_total
            total_packs += pack_count
            quoted_items.append(
                {
                    "name": item["name"],
                    "quantity": item.get("quantity"),
                    "unit": item.get("unit"),
                    "healthy_swap": item.get("healthy_swap"),
                    "pack_count": pack_count,
                    "price": line_total,
                    "in_stock": True,
                }
            )
        delivery_fee = profile["delivery_fee"] if items else 0
        handling_fee = profile["handling_fee"] if items else 0
        coupon_code = (
            profile["coupon_code"]
            if items and subtotal >= profile["coupon_min_subtotal"]
            else None
        )
        coupon_discount = profile["coupon_discount"] if coupon_code else 0
        total = max(0, subtotal + delivery_fee + handling_fee - coupon_discount)
        platform_quotes.append(
            {
                "platform_id": platform_id,
                "name": profile["name"],
                "eta_minutes": profile["eta_minutes"],
                "tagline": profile["tagline"],
                "total_packs": total_packs,
                "delivery_fee": delivery_fee,
                "handling_fee": handling_fee,
                "coupon_code": coupon_code,
                "coupon_discount": coupon_discount,
                "subtotal": subtotal,
                "total": total,
                "items": quoted_items,
            }
        )

    if items and platform_quotes:
        cheapest_total = min(q["total"] for q in platform_quotes)
        for quote in platform_quotes:
            quote["is_best_value"] = quote["total"] == cheapest_total
    else:
        for quote in platform_quotes:
            quote["is_best_value"] = False

    return {
        "household_id": household_id,
        "shopping_list_id": shopping_list_id,
        "item_count": len(items),
        "platforms": platform_quotes,
    }


if STATIC_DIR.exists():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="frontend")
