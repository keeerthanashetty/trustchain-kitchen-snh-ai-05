"""FastAPI grocery API and static frontend for TrustChain Kitchen."""

from __future__ import annotations

import base64
import io
import json
import os
import re
import tempfile
import threading
import uuid
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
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
    create_fridge_scan_audit,
    load_history,
    record_feedback,
    record_item_feedback,
    review_with_ollama,
    save_history,
)


APP_DIR = Path(__file__).resolve().parent
load_dotenv(APP_DIR / ".env")
STATIC_DIR = APP_DIR / "static"
SAMPLE_PATH = APP_DIR / "sample_input.json"
_IS_VERCEL = bool(os.environ.get("VERCEL"))
_RUNTIME_DIR = Path(tempfile.gettempdir()) if _IS_VERCEL else APP_DIR
DATA_PATH = Path(os.environ.get("TRUSTCHAIN_GROCERY_DATA", _RUNTIME_DIR / "grocery_data.json"))
HISTORY_PATH = Path(os.environ.get("TRUSTCHAIN_AUDIT_HISTORY", _RUNTIME_DIR / "audit_history.json"))
if _IS_VERCEL and not HISTORY_PATH.exists():
    _bundled_history = APP_DIR / "audit_history.json"
    if _bundled_history.exists():
        try:
            HISTORY_PATH.write_text(_bundled_history.read_text(encoding="utf-8"), encoding="utf-8")
        except OSError:
            pass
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


class InventoryUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    items: list[GroceryItem]


class StrictRecipeRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    household_id: str = "default"
    ingredients: list[GroceryItem] | None = None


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


class AuditItemFeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_index: int
    accurate: bool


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
    return {
        "version": 1,
        "inventory": {"default": []},
        "spoiled_inventory": {},
        "ideal_inventory": {},
        "weekly_lists": {},
        "carts": {},
        "orders": {},
        "meal_logs": {},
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
    state.setdefault("meal_logs", {})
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


@app.put("/api/grocery/inventory/{household_id}")
def update_inventory(household_id: str, request: InventoryUpdateRequest) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        state["inventory"][household_id] = [item.model_dump() for item in request.items]
        _write_state_unlocked(state)
        return {"household_id": household_id, "inventory": state["inventory"][household_id]}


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


@app.post("/api/audit/{trace_id}/item-feedback")
def submit_audit_item_feedback(
    trace_id: str, request: AuditItemFeedbackRequest
) -> dict[str, Any]:
    try:
        calibration = record_item_feedback(
            HISTORY_PATH,
            trace_id,
            item_index=request.item_index,
            accurate=request.accurate,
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
        existing_items = state["inventory"].get(household_id, [])
        merged_inventory: list[dict[str, Any]] = []
        seen_names: set[str] = set()
        for entry in [*existing_items, *usable_items]:
            key = str(entry.get("name", "")).strip().casefold()
            if not key or key in seen_names:
                continue
            seen_names.add(key)
            merged_inventory.append(entry)
        state["inventory"][household_id] = merged_inventory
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

    detected_dicts = [item.model_dump() for item in scan_result.items]
    if detected_dicts:
        try:
            history = load_history(HISTORY_PATH)
            scan_audit = create_fridge_scan_audit(
                detected_dicts,
                provider_used=provider_used,
                calibration=history.get("calibration"),
            )
            _persist_audit(scan_audit)
        except Exception:
            pass

    return {
        "household_id": household_id,
        "provider_used": provider_used,
        "provider_warning": provider_warning,
        "detected_items": detected_dicts,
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


_RECIPE_CACHE: dict[tuple[str, tuple[str, ...]], tuple[list[dict[str, Any]], str]] = {}


def _curate_recipes_with_gemini(
    fresh_inventory: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]] | None, str]:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None, "fallback"

    primary_model = os.environ.get("GEMINI_VISION_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
    inv_lines = ", ".join(
        f"{item['name']} ({item.get('quantity') or ''} {item.get('unit') or ''})".strip()
        for item in fresh_inventory
    )
    prompt = (
        "You are a practical chef. Curate 3 to 4 realistic, delicious recipes using ONLY or primarily "
        f"these ingredients currently in the user's fridge: {inv_lines}. "
        "Reuse the exact ingredient names from the fridge list whenever possible so they match 100%, "
        "prioritize perishable vegetables/proteins, and keep prep/cooking instructions clear and concise."
    )
    response_schema = {
        "type": "OBJECT",
        "properties": {
            "recipes": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "name": {"type": "STRING"},
                        "description": {"type": "STRING"},
                        "servings": {"type": "INTEGER"},
                        "prep_minutes": {"type": "INTEGER"},
                        "cook_minutes": {"type": "INTEGER"},
                        "ingredients": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "name": {"type": "STRING"},
                                    "quantity": {"type": "STRING"},
                                    "unit": {"type": "STRING"},
                                    "healthy_swap": {"type": "STRING", "nullable": True},
                                },
                                "required": ["name", "quantity", "unit"],
                            },
                        },
                        "instructions": {"type": "ARRAY", "items": {"type": "STRING"}},
                        "nutrition_per_serving": {
                            "type": "OBJECT",
                            "properties": {
                                "calories": {"type": "INTEGER"},
                                "protein_g": {"type": "INTEGER"},
                                "carbs_g": {"type": "INTEGER"},
                                "fat_g": {"type": "INTEGER"},
                            },
                            "required": ["calories", "protein_g", "carbs_g", "fat_g"],
                        },
                    },
                    "required": [
                        "name",
                        "description",
                        "servings",
                        "prep_minutes",
                        "cook_minutes",
                        "ingredients",
                        "instructions",
                        "nutrition_per_serving",
                    ],
                },
            }
        },
        "required": ["recipes"],
    }

    candidate_models = list(
        dict.fromkeys([primary_model, "gemini-2.5-flash", "gemini-3-flash-preview", "gemini-3.5-flash"])
    )
    for model in candidate_models:
        try:
            resp = requests.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                headers={"x-goog-api-key": api_key},
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {
                        "responseMimeType": "application/json",
                        "responseSchema": response_schema,
                    },
                },
                timeout=20,
            )
            resp.raise_for_status()
            text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
            parsed = json.loads(text)
            recipes = parsed.get("recipes")
            if isinstance(recipes, list) and recipes:
                return recipes[:4], f"gemini:{model}"
        except Exception:
            continue
    return None, "fallback"


def _curate_recipes_fallback(
    fresh_inventory: list[dict[str, Any]],
    fresh_names: set[str],
    perishable_names: set[str],
) -> list[dict[str, Any]]:
    """Build fridge-tailored recipes from catalog matches + dynamic composition when Gemini is unavailable."""
    scored: list[tuple[int, int, dict[str, Any]]] = []
    for rec in _STRICT_RECIPE_CATALOG:
        ings = rec["ingredients"]
        matched = [ing for ing in ings if ing["name"].strip().casefold() in fresh_names]
        if not matched:
            continue
        perish_hits = sum(1 for ing in matched if ing["name"].strip().casefold() in perishable_names)
        scored.append((perish_hits, len(matched), rec))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    selected: list[dict[str, Any]] = [item[2] for item in scored[:4]]

    # Always ensure at least 3 tailored recipes if the fridge has items, synthesizing from actual items if needed.
    if len(selected) < 3 and fresh_inventory:
        names = [item["name"] for item in fresh_inventory]
        existing_titles = {r["name"].casefold() for r in selected}
        chosen = fresh_inventory[:4]
        title = f"Fresh {' & '.join(i['name'].title() for i in chosen[:3])} Skillet"
        if title.casefold() not in existing_titles:
            selected.insert(
                0,
                {
                    "name": title,
                    "description": f"Custom fridge-only meal using your {', '.join(names[:4])}.",
                    "servings": 2,
                    "prep_minutes": 8,
                    "cook_minutes": 14,
                    "ingredients": [
                        {
                            "name": i["name"],
                            "quantity": i.get("quantity") or "1",
                            "unit": i.get("unit") or "portion",
                        }
                        for i in chosen
                    ],
                    "instructions": [
                        f"Wash, chop, and portion your {', '.join(i['name'] for i in chosen)}.",
                        f"Sauté {chosen[0]['name']} first over medium heat for 5–6 minutes.",
                        f"Fold in {', '.join(i['name'] for i in chosen[1:])} and cook until tender and evenly combined."
                        if len(chosen) > 1
                        else "Season lightly and plate warm.",
                    ],
                    "nutrition_per_serving": {
                        "calories": 260 + 50 * len(chosen),
                        "protein_g": 14 + 5 * len(chosen),
                        "carbs_g": 18 + 6 * len(chosen),
                        "fat_g": 9 + 3 * len(chosen),
                    },
                },
            )
    return selected[:4]


@app.get("/api/recipes/recommendations/{household_id}")
def get_recipe_recommendations(household_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        inventory = _read_state_unlocked()["inventory"].get(household_id, [])

    enriched_inventory = _enrich_spoilage_items(inventory)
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

    if not fresh_inventory:
        return {"household_id": household_id, "recommendations": [], "curated_by": "none"}

    fresh_names = {item["name"].strip().casefold() for item in fresh_inventory}
    perishable_names = {
        item["name"].strip().casefold()
        for item in fresh_enriched
        if item.get("is_perishable_produce") or item["urgency"] in {"urgent", "soon"}
    }

    cache_key = (household_id, tuple(sorted(fresh_names)))
    if cache_key in _RECIPE_CACHE:
        cached_recs, cached_source = _RECIPE_CACHE[cache_key]
        return {"household_id": household_id, "recommendations": cached_recs, "curated_by": cached_source}

    try:
        calibration = load_history(HISTORY_PATH).get("calibration")
    except RuntimeError:
        calibration = None

    sample_payload = json.loads(SAMPLE_PATH.read_text(encoding="utf-8"))
    curated_recipes, curated_source = _curate_recipes_with_gemini(fresh_inventory)
    if not curated_recipes:
        curated_recipes = _curate_recipes_fallback(fresh_inventory, fresh_names, perishable_names)
        curated_source = "fridge_catalog"

    recommendations: list[dict[str, Any]] = []
    for idx, recipe in enumerate(curated_recipes):
        ingredients = recipe.get("ingredients") or []
        if not ingredients:
            continue
        payload = {
            "schema_version": "1.0",
            "detected_ingredients": fresh_inventory,
            "proposed_recipe": {
                "name": recipe["name"],
                "description": recipe.get("description", ""),
                "servings": max(1, int(recipe.get("servings", 2))),
                "ingredients": [
                    {
                        "name": ing["name"],
                        "quantity": ing.get("quantity"),
                        "unit": ing.get("unit"),
                        "healthy_swap": ing.get("healthy_swap"),
                    }
                    for ing in ingredients
                ],
                "nutrition_per_serving": recipe.get(
                    "nutrition_per_serving",
                    {"calories": 350, "protein_g": 20, "carbs_g": 30, "fat_g": 12},
                ),
            },
            "macro_targets": sample_payload.get("macro_targets", {}),
        }
        audit = create_audit(KitchenInput.model_validate(payload), calibration)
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
        guide = _RECIPE_GUIDES.get(recipe["name"], {})
        prep_mins = int(recipe.get("prep_minutes") or guide.get("prep_minutes", 10))
        cook_mins = int(recipe.get("cook_minutes") or guide.get("cook_minutes", 15))
        instructions = recipe.get("instructions") or guide.get(
            "instructions",
            [
                "Prepare and measure all ingredients.",
                "Cook protein and vegetables until tender and evenly seasoned.",
                "Plate into bowls and serve warm.",
            ],
        )
        recommendations.append(
            {
                "id": f"rec-{idx + 1}",
                "name": recipe["name"],
                "description": recipe.get("description", ""),
                "servings": max(1, int(recipe.get("servings", 2))),
                "prep_minutes": prep_mins,
                "cook_minutes": cook_mins,
                "instructions": instructions,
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
                "nutrition_per_serving": payload["proposed_recipe"]["nutrition_per_serving"],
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
    _RECIPE_CACHE[cache_key] = (recommendations, curated_source)
    return {
        "household_id": household_id,
        "recommendations": recommendations,
        "curated_by": curated_source,
    }


_STRICT_RECIPE_CATALOG: list[dict[str, Any]] = [
    {
        "name": "Garlic Stir-Fry Chicken & Broccoli",
        "description": "Quick high-protein skillet using chicken breast, crisp broccoli, and garlic.",
        "servings": 2,
        "prep_minutes": 8,
        "cook_minutes": 12,
        "ingredients": [
            {"name": "chicken breast", "quantity": "300", "unit": "g"},
            {"name": "broccoli", "quantity": "1", "unit": "head"},
            {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
            {"name": "garlic", "quantity": "2", "unit": "cloves"},
        ],
        "instructions": [
            "Slice chicken breast into thin strips and chop broccoli into bite-sized florets.",
            "Mince garlic cloves and heat olive oil in a wide skillet over medium-high heat.",
            "Sear chicken for 5–6 minutes until golden, then add garlic and broccoli.",
            "Stir-fry 4 minutes until broccoli is bright green and tender-crisp, then serve.",
        ],
        "nutrition_per_serving": {"calories": 410, "protein_g": 44, "carbs_g": 12, "fat_g": 19},
    },
    {
        "name": "Chicken, Brown Rice & Broccoli Bowl",
        "description": "Balanced meal-prep bowl built from chicken breast, brown rice, and broccoli.",
        "servings": 2,
        "prep_minutes": 10,
        "cook_minutes": 20,
        "ingredients": [
            {"name": "chicken breast", "quantity": "300", "unit": "g"},
            {"name": "brown rice", "quantity": "150", "unit": "g"},
            {"name": "broccoli", "quantity": "1", "unit": "head"},
            {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
        ],
        "instructions": [
            "Simmer brown rice until tender and fluffy.",
            "Dice chicken breast and sear in olive oil for 6–7 minutes until cooked through.",
            "Steam or sauté broccoli florets for 3–4 minutes until tender-crisp.",
            "Assemble rice, chicken, and broccoli into bowls and serve warm.",
        ],
        "nutrition_per_serving": {"calories": 470, "protein_g": 45, "carbs_g": 48, "fat_g": 12},
    },
    {
        "name": "Roasted Broccoli & Garlic Brown Rice",
        "description": "Savory plant-forward bowl with caramelized broccoli, garlic, and brown rice.",
        "servings": 2,
        "prep_minutes": 8,
        "cook_minutes": 20,
        "ingredients": [
            {"name": "broccoli", "quantity": "1", "unit": "head"},
            {"name": "garlic", "quantity": "2", "unit": "cloves"},
            {"name": "brown rice", "quantity": "150", "unit": "g"},
            {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
        ],
        "instructions": [
            "Cook brown rice until fluffy.",
            "Toss broccoli florets and minced garlic in olive oil and pan-roast until edges char.",
            "Fold roasted garlic broccoli into the warm brown rice and serve.",
        ],
        "nutrition_per_serving": {"calories": 360, "protein_g": 11, "carbs_g": 54, "fat_g": 11},
    },
    {
        "name": "Spinach & Egg Power Scramble",
        "description": "Fast, nutrient-packed breakfast scramble using fresh eggs and spinach.",
        "servings": 1,
        "prep_minutes": 4,
        "cook_minutes": 6,
        "ingredients": [
            {"name": "eggs", "quantity": "3", "unit": "whole"},
            {"name": "spinach", "quantity": "80", "unit": "g"},
            {"name": "olive oil", "quantity": "1", "unit": "tsp"},
        ],
        "instructions": [
            "Whisk eggs in a bowl until smooth.",
            "Warm olive oil in a non-stick skillet and wilt spinach for 1 minute.",
            "Pour in eggs and fold gently over medium-low heat until softly set.",
        ],
        "nutrition_per_serving": {"calories": 270, "protein_g": 21, "carbs_g": 3, "fat_g": 19},
    },
    {
        "name": "Spinach, Tomato & Cheese Omelette",
        "description": "Fluffy café-style omelette folded with spinach, tomatoes, and melted cheese.",
        "servings": 1,
        "prep_minutes": 5,
        "cook_minutes": 6,
        "ingredients": [
            {"name": "eggs", "quantity": "3", "unit": "whole"},
            {"name": "spinach", "quantity": "60", "unit": "g"},
            {"name": "tomatoes", "quantity": "1", "unit": "medium"},
            {"name": "cheese", "quantity": "40", "unit": "g"},
        ],
        "instructions": [
            "Dice tomatoes and roughly chop spinach; beat eggs in a bowl.",
            "Pour eggs into a warm pan; scatter spinach, tomatoes, and cheese over one half.",
            "Fold omelette once edges set and cook 1 more minute until cheese melts.",
        ],
        "nutrition_per_serving": {"calories": 350, "protein_g": 26, "carbs_g": 6, "fat_g": 24},
    },
    {
        "name": "Classic Egg & Cheese Toast",
        "description": "Crisp toasted bread topped with creamy scrambled eggs and melted cheese.",
        "servings": 1,
        "prep_minutes": 3,
        "cook_minutes": 6,
        "ingredients": [
            {"name": "bread", "quantity": "2", "unit": "slices"},
            {"name": "eggs", "quantity": "2", "unit": "whole"},
            {"name": "cheese", "quantity": "30", "unit": "g"},
        ],
        "instructions": [
            "Toast bread slices until golden and crisp.",
            "Soft-scramble eggs in a pan and fold in cheese until melty.",
            "Spoon cheesy eggs onto the warm toast and serve immediately.",
        ],
        "nutrition_per_serving": {"calories": 380, "protein_g": 22, "carbs_g": 28, "fat_g": 19},
    },
    {
        "name": "Smashed Avocado & Tomato Toast",
        "description": "Bright, fresh toast layered with mashed avocado and juicy tomatoes.",
        "servings": 1,
        "prep_minutes": 5,
        "cook_minutes": 3,
        "ingredients": [
            {"name": "bread", "quantity": "2", "unit": "slices"},
            {"name": "avocado", "quantity": "1", "unit": "whole"},
            {"name": "tomatoes", "quantity": "1", "unit": "medium"},
        ],
        "instructions": [
            "Toast bread slices until crisp.",
            "Mash ripe avocado with a fork and spread generously over toast.",
            "Top with sliced tomatoes and serve fresh.",
        ],
        "nutrition_per_serving": {"calories": 340, "protein_g": 9, "carbs_g": 36, "fat_g": 18},
    },
    {
        "name": "Smashed Avocado & Egg Toast",
        "description": "Creamy avocado toast crowned with pan-cooked eggs.",
        "servings": 1,
        "prep_minutes": 4,
        "cook_minutes": 5,
        "ingredients": [
            {"name": "bread", "quantity": "2", "unit": "slices"},
            {"name": "avocado", "quantity": "1", "unit": "whole"},
            {"name": "eggs", "quantity": "2", "unit": "whole"},
        ],
        "instructions": [
            "Toast bread slices and mash avocado onto each slice.",
            "Fry or poach eggs until whites are set and yolks remain rich.",
            "Place eggs over avocado toast and enjoy warm.",
        ],
        "nutrition_per_serving": {"calories": 440, "protein_g": 19, "carbs_g": 32, "fat_g": 27},
    },
    {
        "name": "Creamy Milk & Banana Smoothie",
        "description": "Chilled, naturally sweet 2-ingredient smoothie ready in 2 minutes.",
        "servings": 1,
        "prep_minutes": 2,
        "cook_minutes": 0,
        "ingredients": [
            {"name": "milk", "quantity": "250", "unit": "ml"},
            {"name": "banana", "quantity": "1", "unit": "whole"},
        ],
        "instructions": [
            "Peel and slice banana into a blender.",
            "Pour in chilled milk and blend 30 seconds until velvety smooth.",
        ],
        "nutrition_per_serving": {"calories": 230, "protein_g": 9, "carbs_g": 39, "fat_g": 5},
    },
    {
        "name": "Greek Yogurt & Berry Parfait",
        "description": "Cool, high-protein yogurt bowl layered with fresh berries.",
        "servings": 1,
        "prep_minutes": 3,
        "cook_minutes": 0,
        "ingredients": [
            {"name": "greek yogurt", "quantity": "180", "unit": "g"},
            {"name": "berries", "quantity": "100", "unit": "g"},
        ],
        "instructions": [
            "Spoon chilled Greek yogurt into a serving bowl.",
            "Top with fresh berries and serve immediately.",
        ],
        "nutrition_per_serving": {"calories": 190, "protein_g": 18, "carbs_g": 19, "fat_g": 4},
    },
    {
        "name": "Garlic Sautéed Broccoli & Spinach",
        "description": "Vibrant 10-minute green veggie side or light bowl.",
        "servings": 2,
        "prep_minutes": 5,
        "cook_minutes": 7,
        "ingredients": [
            {"name": "broccoli", "quantity": "1", "unit": "head"},
            {"name": "spinach", "quantity": "100", "unit": "g"},
            {"name": "garlic", "quantity": "2", "unit": "cloves"},
            {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
        ],
        "instructions": [
            "Heat olive oil in a skillet and sauté minced garlic for 30 seconds.",
            "Add broccoli florets and cook 4–5 minutes until tender-crisp.",
            "Toss in spinach for 1 minute until wilted and glossy.",
        ],
        "nutrition_per_serving": {"calories": 140, "protein_g": 5, "carbs_g": 11, "fat_g": 8},
    },
    {
        "name": "Paneer & Spinach Skillet",
        "description": "Golden seared paneer cubes tossed with wilted spinach and garlic.",
        "servings": 2,
        "prep_minutes": 6,
        "cook_minutes": 10,
        "ingredients": [
            {"name": "paneer", "quantity": "200", "unit": "g"},
            {"name": "spinach", "quantity": "120", "unit": "g"},
            {"name": "garlic", "quantity": "2", "unit": "cloves"},
            {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
        ],
        "instructions": [
            "Cube paneer and sear in olive oil until golden on the edges.",
            "Add minced garlic and fresh spinach, tossing 2 minutes until wilted.",
        ],
        "nutrition_per_serving": {"calories": 330, "protein_g": 20, "carbs_g": 6, "fat_g": 25},
    },
    {
        "name": "Crispy Tofu & Broccoli Stir-Fry",
        "description": "Plant-based protein skillet with crispy tofu, broccoli, and garlic.",
        "servings": 2,
        "prep_minutes": 8,
        "cook_minutes": 12,
        "ingredients": [
            {"name": "tofu", "quantity": "220", "unit": "g"},
            {"name": "broccoli", "quantity": "1", "unit": "head"},
            {"name": "garlic", "quantity": "2", "unit": "cloves"},
            {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
        ],
        "instructions": [
            "Cube tofu and pan-sear in olive oil until crisp and golden.",
            "Add minced garlic and broccoli florets; stir-fry 4 minutes until tender-crisp.",
        ],
        "nutrition_per_serving": {"calories": 260, "protein_g": 18, "carbs_g": 12, "fat_g": 15},
    },
]


def _normalize_ingredient_key(name: str) -> str:
    cleaned = name.strip().casefold()
    aliases = {
        "egg": "eggs",
        "cherry tomatoes": "tomatoes",
        "cherry tomato": "tomatoes",
        "tomato": "tomatoes",
        "bananas": "banana",
        "apples": "apple",
        "onions": "onion",
        "carrots": "carrot",
        "bell peppers": "bell pepper",
        "yogurt": "greek yogurt",
        "plain greek yogurt": "greek yogurt",
        "cheddar": "cheese",
        "mozzarella": "cheese",
        "sourdough": "bread",
        "toast": "bread",
        "strawberries": "berries",
        "blueberries": "berries",
        "mixed berries": "berries",
    }
    if cleaned in aliases:
        return aliases[cleaned]
    if cleaned.endswith("s") and len(cleaned) > 3 and cleaned[:-1] in aliases:
        return aliases[cleaned[:-1]]
    return cleaned


@app.post("/api/recipes/strict")
def generate_strict_recipes(request: StrictRecipeRequest) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        if request.ingredients is not None:
            raw_items = [item.model_dump() for item in request.ingredients]
        else:
            raw_items = state["inventory"].get(request.household_id, [])

    enriched = _enrich_spoilage_items(raw_items)
    usable = [item for item in enriched if item["urgency"] != "spoiled"]

    available_by_key: dict[str, dict[str, Any]] = {}
    for item in usable:
        key = _normalize_ingredient_key(item["name"])
        if key not in available_by_key:
            available_by_key[key] = item
        raw_key = item["name"].strip().casefold()
        if raw_key not in available_by_key:
            available_by_key[raw_key] = item

    strict_recipes: list[dict[str, Any]] = []
    for idx, recipe in enumerate(_STRICT_RECIPE_CATALOG):
        req_ings = recipe["ingredients"]
        if all(_normalize_ingredient_key(ing["name"]) in available_by_key for ing in req_ings):
            strict_recipes.append(
                {
                    "id": f"strict-{idx + 1}",
                    "name": recipe["name"],
                    "description": recipe["description"],
                    "servings": recipe["servings"],
                    "prep_minutes": recipe["prep_minutes"],
                    "cook_minutes": recipe["cook_minutes"],
                    "ingredients": [
                        {
                            "name": available_by_key[_normalize_ingredient_key(ing["name"])]["name"],
                            "quantity": ing.get("quantity"),
                            "unit": ing.get("unit"),
                            "in_fridge": True,
                        }
                        for ing in req_ings
                    ],
                    "instructions": recipe["instructions"],
                    "nutrition_per_serving": recipe["nutrition_per_serving"],
                    "strict_match": True,
                }
            )

    # If fewer than 2 catalog recipes match 100%, synthesize strict recipes exclusively from usable items.
    if len(strict_recipes) < 2 and len(usable) >= 2:
        existing_names = {r["name"].casefold() for r in strict_recipes}
        display_names = [item["name"] for item in usable]

        if len(usable) >= 3:
            chosen = usable[:4]
        else:
            chosen = usable[:2]
        chosen_names = [c["name"] for c in chosen]
        synth_name = f"Fresh {' & '.join(n.title() for n in chosen_names[:3])} Medley"
        if synth_name.casefold() not in existing_names:
            strict_recipes.append(
                {
                    "id": "strict-synth-1",
                    "name": synth_name,
                    "description": f"100% fridge-only dish crafted strictly from {', '.join(chosen_names)}.",
                    "servings": 2,
                    "prep_minutes": 6,
                    "cook_minutes": 12,
                    "ingredients": [
                        {
                            "name": c["name"],
                            "quantity": c.get("quantity") or "1",
                            "unit": c.get("unit") or "portion",
                            "in_fridge": True,
                        }
                        for c in chosen
                    ],
                    "instructions": [
                        f"Prep and portion your {', '.join(chosen_names)} into even bite-sized pieces.",
                        f"Cook any hearty items ({chosen_names[0]}) first in a warm pan for 5–7 minutes.",
                        f"Fold in {', '.join(chosen_names[1:])} and toss gently until heated through and combined.",
                        "Plate immediately—zero extra pantry items required.",
                    ],
                    "nutrition_per_serving": {
                        "calories": 240 + 55 * len(chosen),
                        "protein_g": 12 + 6 * len(chosen),
                        "carbs_g": 18 + 5 * len(chosen),
                        "fat_g": 9 + 3 * len(chosen),
                    },
                    "strict_match": True,
                }
            )

        if len(strict_recipes) < 2 and len(display_names) >= 2:
            pair = usable[:2]
            pair_name = f"Quick {pair[0]['name'].title()} + {pair[1]['name'].title()} Plate"
            if pair_name.casefold() not in existing_names:
                strict_recipes.append(
                    {
                        "id": "strict-synth-2",
                        "name": pair_name,
                        "description": f"Simple 2-ingredient pairing using only {pair[0]['name']} and {pair[1]['name']}.",
                        "servings": 1,
                        "prep_minutes": 4,
                        "cook_minutes": 6,
                        "ingredients": [
                            {
                                "name": p["name"],
                                "quantity": p.get("quantity") or "1",
                                "unit": p.get("unit") or "serving",
                                "in_fridge": True,
                            }
                            for p in pair
                        ],
                        "instructions": [
                            f"Prepare {pair[0]['name']} and {pair[1]['name']} cleanly.",
                            f"Combine {pair[0]['name']} with {pair[1]['name']} (warm or chilled depending on preference) and serve.",
                        ],
                        "nutrition_per_serving": {
                            "calories": 260,
                            "protein_g": 14,
                            "carbs_g": 22,
                            "fat_g": 11,
                        },
                        "strict_match": True,
                    }
                )

    for rec in strict_recipes:
        rec["health_evaluation"] = _evaluate_meal_health(
            rec["name"],
            [ing["name"] for ing in rec["ingredients"]],
            rec.get("nutrition_per_serving"),
        )

    return {
        "household_id": request.household_id,
        "used_ingredients": [item["name"] for item in usable],
        "recipes": strict_recipes,
    }


_HEALTHY_KEYWORDS = {
    "broccoli", "spinach", "kale", "lettuce", "salad", "tomato", "tomatoes",
    "avocado", "garlic", "carrot", "carrots", "bell pepper", "cucumber",
    "chicken breast", "grilled chicken", "salmon", "fish", "tofu", "lentils",
    "eggs", "egg", "greek yogurt", "yogurt", "berries", "apple", "banana",
    "brown rice", "quinoa", "oats", "oatmeal", "olive oil", "steamed", "roasted",
    "bowl", "medley", "smoothie", "parfait", "stir-fry", "stir fry", "skillet",
    "omelette", "scramble",
}

_MODERATE_KEYWORDS = {
    "cheese", "paneer", "bread", "toast", "pasta", "white rice", "sandwich",
    "wrap", "butter", "milk", "cream", "sour cream", "noodles",
}

_UNHEALTHY_KEYWORDS = {
    "fried", "deep-fried", "deep fried", "fries", "french fries", "burger",
    "pizza", "donut", "doughnut", "cake", "pastry", "cookie", "cookies",
    "ice cream", "soda", "cola", "milkshake", "candy", "chips", "nachos",
    "nuggets", "pakora", "samosa", "bacon", "sausage", "hot dog",
    "instant noodles", "ramen", "sugary", "sugar", "syrup", "chocolate",
    "brownie", "wings",
}


def _evaluate_meal_health(
    meal_name: str,
    ingredients: list[str] | None = None,
    nutrition: dict[str, Any] | None = None,
) -> dict[str, Any]:
    ing_list = [i.strip() for i in (ingredients or []) if i and i.strip()]
    combined_text = f"{meal_name} {' '.join(ing_list)}".casefold()

    healthy_hits = [kw for kw in _HEALTHY_KEYWORDS if re.search(rf"\b{re.escape(kw)}\b", combined_text)]
    moderate_hits = [kw for kw in _MODERATE_KEYWORDS if re.search(rf"\b{re.escape(kw)}\b", combined_text)]
    unhealthy_hits = [kw for kw in _UNHEALTHY_KEYWORDS if re.search(rf"\b{re.escape(kw)}\b", combined_text)]

    score = 68
    score += min(28, len(healthy_hits) * 8)
    score -= min(15, len(moderate_hits) * 4)
    score -= min(58, len(unhealthy_hits) * 22)

    if nutrition:
        calories = float(nutrition.get("calories") or 0)
        protein = float(nutrition.get("protein_g") or 0)
        fat = float(nutrition.get("fat_g") or 0)
        if protein >= 18:
            score += 8
        elif 0 < protein < 8 and calories > 300:
            score -= 6
        if calories > 750:
            score -= 12
        elif 150 <= calories <= 550:
            score += 4
        if fat > 35:
            score -= 10

    score = max(12, min(98, round(score)))

    if score >= 75:
        classification = "Healthy"
        if healthy_hits:
            highlights = ", ".join(sorted(set(healthy_hits))[:3])
            reason = f"Packed with whole-food nutrients ({highlights})."
        else:
            reason = "Balanced calories and nutrient-dense ingredients."
    elif score >= 50:
        classification = "Moderate"
        if unhealthy_hits:
            reason = f"Balanced overall, though includes richer items ({unhealthy_hits[0]})."
        elif moderate_hits:
            reason = f"Moderate energy profile with {', '.join(sorted(set(moderate_hits))[:2])}."
        else:
            reason = "Decent everyday meal; pair with extra greens for a boost."
    else:
        classification = "Unhealthy"
        if unhealthy_hits:
            culprits = ", ".join(sorted(set(unhealthy_hits))[:2])
            reason = f"High in processed/rich ingredients ({culprits}) and low veggie fiber."
        else:
            reason = "Calorie-dense or heavily processed profile; balance with fresh produce."

    return {
        "score": score,
        "classification": classification,
        "reason": reason,
    }


def _seed_default_meal_logs() -> list[dict[str, Any]]:
    """Generate realistic past-30-day sample meals so the health graph is immediately interactive."""
    today = date.today()
    templates: list[tuple[str, list[str], dict[str, int]]] = [
        ("Garlic Stir-Fry Chicken & Broccoli", ["chicken breast", "broccoli", "garlic", "olive oil"], {"calories": 410, "protein_g": 44, "carbs_g": 12, "fat_g": 19}),
        ("Spinach & Egg Power Scramble", ["eggs", "spinach", "olive oil"], {"calories": 270, "protein_g": 21, "carbs_g": 3, "fat_g": 19}),
        ("Greek Yogurt & Berry Parfait", ["greek yogurt", "berries"], {"calories": 190, "protein_g": 18, "carbs_g": 19, "fat_g": 4}),
        ("Classic Egg & Cheese Toast", ["bread", "eggs", "cheese"], {"calories": 380, "protein_g": 22, "carbs_g": 28, "fat_g": 19}),
        ("Crispy Cheese Burger & Fries", ["burger", "fries", "cheese", "bread"], {"calories": 860, "protein_g": 28, "carbs_g": 78, "fat_g": 46}),
        ("Smashed Avocado & Tomato Toast", ["bread", "avocado", "tomatoes"], {"calories": 340, "protein_g": 9, "carbs_g": 36, "fat_g": 18}),
        ("Roasted Broccoli & Garlic Brown Rice", ["broccoli", "garlic", "brown rice", "olive oil"], {"calories": 360, "protein_g": 11, "carbs_g": 54, "fat_g": 11}),
        ("Pepperoni Pizza & Soda", ["pizza", "cheese", "soda"], {"calories": 820, "protein_g": 24, "carbs_g": 92, "fat_g": 38}),
        ("Paneer & Spinach Skillet", ["paneer", "spinach", "garlic", "olive oil"], {"calories": 330, "protein_g": 20, "carbs_g": 6, "fat_g": 25}),
        ("Chocolate Donut & Milkshake", ["donut", "chocolate", "milkshake"], {"calories": 760, "protein_g": 9, "carbs_g": 98, "fat_g": 36}),
        ("Chicken, Brown Rice & Broccoli Bowl", ["chicken breast", "brown rice", "broccoli", "olive oil"], {"calories": 470, "protein_g": 45, "carbs_g": 48, "fat_g": 12}),
        ("Crispy Tofu & Broccoli Stir-Fry", ["tofu", "broccoli", "garlic", "olive oil"], {"calories": 260, "protein_g": 18, "carbs_g": 12, "fat_g": 15}),
    ]
    # Realistic 30-day cadence (most days healthy, occasional moderate/cheat days)
    day_pattern: list[tuple[int, list[int]]] = [
        (0, [1, 0]),
        (1, [2, 10]),
        (2, [3, 6]),
        (3, [1, 4]),
        (4, [2, 11]),
        (5, [5, 0]),
        (6, [1, 8]),
        (7, [3, 7]),
        (8, [2, 10]),
        (9, [1, 6]),
        (10, [5, 11]),
        (11, [3, 8]),
        (12, [1, 9]),
        (13, [2, 0]),
        (14, [6, 3]),
        (15, [1, 10]),
        (16, [4, 7]),
        (17, [2, 11]),
        (18, [1, 5]),
        (19, [8, 3]),
        (20, [0, 2]),
        (21, [6, 10]),
        (22, [9]),
        (23, [1, 11]),
        (24, [3, 5]),
        (25, [2, 0]),
        (26, [8, 6]),
        (27, [1, 4]),
        (28, [2, 10]),
        (29, [5, 11]),
    ]
    logs: list[dict[str, Any]] = []
    for days_ago, indices in day_pattern:
        day_str = (today - timedelta(days=days_ago)).isoformat()
        for idx in indices:
            meal_name, ings, nutri = templates[idx]
            health = _evaluate_meal_health(meal_name, ings, nutri)
            logs.append(
                {
                    "id": str(uuid.uuid4()),
                    "meal_name": meal_name,
                    "ingredients": ings,
                    "nutrition": nutri,
                    "date": day_str,
                    "created_at": f"{day_str}T12:30:00+00:00",
                    "source": "sample",
                    **health,
                }
            )
    return logs


class MealLogRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    meal_name: str = Field(min_length=1)
    ingredients: list[str] = Field(default_factory=list)
    nutrition: dict[str, Any] | None = None
    date: str | None = None
    source: str = "recipe"


def _build_health_tracker_payload(
    household_id: str,
    all_logs: list[dict[str, Any]],
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    today = date.today()
    try:
        end_dt = date.fromisoformat(end_date) if end_date else today
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid end_date format (expected YYYY-MM-DD).") from exc
    try:
        start_dt = date.fromisoformat(start_date) if start_date else (end_dt - timedelta(days=29))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid start_date format (expected YYYY-MM-DD).") from exc

    if start_dt > end_dt:
        start_dt, end_dt = end_dt, start_dt

    by_day: dict[str, list[dict[str, Any]]] = {}
    filtered_logs: list[dict[str, Any]] = []
    for entry in all_logs:
        entry_date_str = str(entry.get("date", ""))[:10]
        try:
            entry_dt = date.fromisoformat(entry_date_str)
        except ValueError:
            continue
        if start_dt <= entry_dt <= end_dt:
            filtered_logs.append(entry)
            by_day.setdefault(entry_date_str, []).append(entry)

    filtered_logs.sort(key=lambda item: (item.get("date", ""), item.get("created_at", "")), reverse=True)

    daily: list[dict[str, Any]] = []
    healthy_days = 0
    moderate_days = 0
    unhealthy_days = 0
    logged_scores: list[int] = []

    cursor = start_dt
    while cursor <= end_dt:
        day_str = cursor.isoformat()
        day_meals = by_day.get(day_str, [])
        if day_meals:
            avg_score = round(sum(int(m["score"]) for m in day_meals) / len(day_meals))
            logged_scores.append(avg_score)
            if avg_score >= 75:
                classification = "Healthy"
                healthy_days += 1
            elif avg_score >= 50:
                classification = "Moderate"
                moderate_days += 1
            else:
                classification = "Unhealthy"
                unhealthy_days += 1
        else:
            avg_score = None
            classification = "No Data"

        daily.append(
            {
                "date": day_str,
                "score": avg_score,
                "classification": classification,
                "meal_count": len(day_meals),
                "meals": day_meals,
            }
        )
        cursor += timedelta(days=1)

    total_logged_days = len(logged_scores)
    average_score = round(sum(logged_scores) / total_logged_days) if total_logged_days else 0

    return {
        "household_id": household_id,
        "start_date": start_dt.isoformat(),
        "end_date": end_dt.isoformat(),
        "logs": filtered_logs,
        "daily": daily,
        "summary": {
            "total_days_in_range": len(daily),
            "total_logged_days": total_logged_days,
            "healthy_days": healthy_days,
            "moderate_days": moderate_days,
            "unhealthy_days": unhealthy_days,
            "average_score": average_score,
            "total_meals": len(filtered_logs),
        },
    }


@app.get("/api/health-tracker/{household_id}")
def get_health_tracker(
    household_id: str,
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        meal_logs_map = state.setdefault("meal_logs", {})
        if household_id not in meal_logs_map:
            meal_logs_map[household_id] = _seed_default_meal_logs()
            _write_state_unlocked(state)
        logs = list(meal_logs_map[household_id])
    return _build_health_tracker_payload(household_id, logs, start_date=start_date, end_date=end_date)


@app.post("/api/health-tracker/{household_id}/log")
def log_meal_health(household_id: str, request: MealLogRequest) -> dict[str, Any]:
    target_date = (request.date or date.today().isoformat()).strip()[:10]
    try:
        date.fromisoformat(target_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid date format (expected YYYY-MM-DD).") from exc

    health = _evaluate_meal_health(request.meal_name, request.ingredients, request.nutrition)
    entry = {
        "id": str(uuid.uuid4()),
        "meal_name": request.meal_name.strip(),
        "ingredients": [i.strip() for i in request.ingredients if i and i.strip()],
        "nutrition": request.nutrition,
        "date": target_date,
        "created_at": _now_iso(),
        "source": request.source,
        **health,
    }

    with _DATA_LOCK:
        state = _read_state_unlocked()
        meal_logs_map = state.setdefault("meal_logs", {})
        if household_id not in meal_logs_map:
            meal_logs_map[household_id] = _seed_default_meal_logs()
        meal_logs_map[household_id].append(entry)
        _write_state_unlocked(state)
        logs = list(meal_logs_map[household_id])

    return {
        "entry": entry,
        "health_evaluation": health,
        "tracker": _build_health_tracker_payload(household_id, logs),
    }


@app.delete("/api/health-tracker/{household_id}/log/{log_id}")
def delete_meal_log(household_id: str, log_id: str) -> dict[str, Any]:
    with _DATA_LOCK:
        state = _read_state_unlocked()
        meal_logs_map = state.setdefault("meal_logs", {})
        existing = meal_logs_map.get(household_id, [])
        kept = [item for item in existing if item.get("id") != log_id]
        meal_logs_map[household_id] = kept
        _write_state_unlocked(state)
    return {"household_id": household_id, "deleted": len(existing) != len(kept)}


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
