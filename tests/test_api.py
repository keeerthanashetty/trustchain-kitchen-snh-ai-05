from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path
from typing import Any

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import main  # noqa: E402


class _SyncASGIClient:
    """Sync wrapper around httpx.AsyncClient + ASGITransport (avoids BlockingPortal sockets)."""

    def __init__(self, app: Any) -> None:
        self._transport = httpx.ASGITransport(app=app)

    def request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        async def _send() -> httpx.Response:
            async with httpx.AsyncClient(
                transport=self._transport, base_url="http://test"
            ) as client:
                return await client.request(method, url, **kwargs)

        return asyncio.run(_send())

    def get(self, url: str, **kwargs: Any) -> httpx.Response:
        return self.request("GET", url, **kwargs)

    def post(self, url: str, **kwargs: Any) -> httpx.Response:
        return self.request("POST", url, **kwargs)


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> _SyncASGIClient:
    monkeypatch.setattr(main, "DATA_PATH", tmp_path / "grocery_data.json")
    monkeypatch.setattr(main, "HISTORY_PATH", tmp_path / "audit_history.json")
    monkeypatch.setenv("VISION_PROVIDER", "mock")
    return _SyncASGIClient(main.app)


def test_health_and_default_inventory(client: _SyncASGIClient) -> None:
    assert client.get("/api/health").json() == {"status": "ok"}
    inv = client.get("/api/grocery/inventory/default")
    assert inv.status_code == 200
    assert inv.json()["inventory"] == []


def test_context_aware_recipes_exclude_spoiled_and_prioritize_perishables(
    client: _SyncASGIClient, tmp_path: Path
) -> None:
    data_file = tmp_path / "grocery_data.json"
    state = main._default_state()
    state["inventory"]["spoiled_test"] = [
        {"name": "broccoli", "quantity": "1", "unit": "head", "days_remaining": 2},
        {"name": "garlic", "quantity": "2", "unit": "cloves", "days_remaining": 10},
        {"name": "chicken breast", "quantity": "300", "unit": "g", "spoiled": True},
    ]
    data_file.write_text(json.dumps(state), encoding="utf-8")

    res = client.get("/api/recipes/recommendations/spoiled_test")
    assert res.status_code == 200
    recs = res.json()["recommendations"]
    assert len(recs) >= 3

    for rec in recs:
        available_names = {item["name"].casefold() for item in rec["available_ingredients"]}
        assert "chicken breast" not in available_names
        assert "audit_summary" in rec
        assert "decision" in rec["audit_summary"]
        assert "risk_score" in rec["audit_summary"]
        assert "calibrated_confidence" in rec["audit_summary"]

    assert "broccoli" in [p.casefold() for p in recs[0]["perishable_used"]]


def test_unified_shopping_list_reconciliation_deduplicates_items(
    client: _SyncASGIClient,
) -> None:
    r1 = client.post(
        "/api/grocery/ideal-inventory",
        json={
            "household_id": "default",
            "items": [
                {"name": "broccoli", "quantity": "1", "unit": "head"},
                {
                    "name": "sour cream",
                    "quantity": "2",
                    "unit": "tbsp",
                    "healthy_swap": "plain Greek yogurt",
                },
            ],
        },
    )
    assert r1.status_code == 200

    rec = client.post(
        "/api/grocery/weekly-list/default/reconcile",
        json={
            "source_label": "Test Recipe",
            "items": [
                {"name": "Sour Cream", "quantity": "2", "unit": "tbsp"},
                {"name": "avocado", "quantity": "1", "unit": "whole"},
            ],
        },
    )
    assert rec.status_code == 200
    items = rec.json()["items"]
    names = [item["name"].casefold() for item in items]
    assert names.count("sour cream") == 1
    assert "avocado" in names


def test_platform_comparison_and_cart_approval_to_order_history(
    client: _SyncASGIClient,
) -> None:
    client.post(
        "/api/grocery/weekly-list/default/reconcile",
        json={
            "source_label": "Power Bowl",
            "items": [
                {"name": "avocado", "quantity": "1", "unit": "whole"},
                {"name": "quinoa", "quantity": "150", "unit": "g"},
            ],
        },
    )

    comp = client.get("/api/grocery/platforms/compare/default")
    assert comp.status_code == 200
    body = comp.json()
    assert body["item_count"] == 2
    assert len(body["platforms"]) == 3
    for p in body["platforms"]:
        assert p["total_packs"] == 2
        assert p["handling_fee"] > 0
        assert p["delivery_fee"] > 0
        assert p["coupon_discount"] > 0

    best = next(p for p in body["platforms"] if p["is_best_value"])

    cart_res = client.post(
        "/api/grocery/cart",
        json={
            "household_id": "default",
            "platform": best["name"],
            "shopping_list_id": body["shopping_list_id"],
        },
    )
    assert cart_res.status_code == 200
    cart = cart_res.json()
    assert cart["status"] == "pending"

    dec = client.post(
        f"/api/grocery/cart/{cart['cart_id']}/decision",
        json={"approved": True, "notes": "Looks good"},
    )
    assert dec.status_code == 200
    assert dec.json()["status"] == "approved"

    orders = client.get("/api/grocery/orders/default").json()["orders"]
    assert len(orders) == 1
    assert orders[0]["cart_id"] == cart["cart_id"]


def test_high_risk_cart_is_blocked_on_approval(client: _SyncASGIClient) -> None:
    cart_res = client.post(
        "/api/grocery/cart",
        json={
            "household_id": "default",
            "items": [
                {"name": "truffle oil"},
                {"name": "saffron"},
                {"name": "pine nuts"},
                {"name": "burrata"},
            ],
        },
    )
    assert cart_res.status_code == 200
    cart = cart_res.json()
    assert cart["decision"] == "reject"

    dec = client.post(
        f"/api/grocery/cart/{cart['cart_id']}/decision",
        json={"approved": True},
    )
    assert dec.status_code == 200
    assert dec.json()["status"] == "blocked"
    assert dec.json()["cart_decision"] == "blocked_by_audit"


def test_scan_image_schema_and_spoilage_filtering(client: _SyncASGIClient) -> None:
    bad = client.post(
        "/api/grocery/inventory/vision_test/scan-image",
        files={"file": ("notes.txt", b"not an image", "text/plain")},
    )
    assert bad.status_code == 422

    res = client.post(
        "/api/grocery/inventory/vision_test/scan-image",
        files={"file": ("fridge.jpg", b"\xff\xd8\xff\xe0fake-jpeg-bytes", "image/jpeg")},
        data={"auto_reconcile_spoiled": "false"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["provider_used"] == "mock_vision"
    assert len(body["usable_items"]) >= 1
    assert len(body["spoiled_items"]) >= 1

    spoiled_names = {item["name"].casefold() for item in body["spoiled_items"]}
    usable_names = {item["name"].casefold() for item in body["usable_items"]}
    assert "spinach" in spoiled_names
    assert "spinach" not in usable_names
    for item in body["spoiled_items"]:
        assert item["freshness_status"] == "rotten"
        assert len(item["spoilage_cues"]) >= 1

    # Spoilage endpoint exposes both active items and spoiled_items
    spoilage = client.get("/api/grocery/spoilage/vision_test").json()
    assert {i["name"].casefold() for i in spoilage["spoiled_items"]} == spoiled_names

    # Recipe recommendations exclude rotten items
    recs = client.get("/api/recipes/recommendations/vision_test").json()["recommendations"]
    for rec in recs:
        avail = {i["name"].casefold() for i in rec["available_ingredients"]}
        assert not (avail & spoiled_names)


def test_end_to_end_image_upload_to_lowest_price_cart_approval(
    client: _SyncASGIClient,
) -> None:
    # 1. Upload fridge image with auto_reconcile_spoiled=true
    scan = client.post(
        "/api/grocery/inventory/e2e_house/scan-image",
        files={"file": ("fridge.png", b"\x89PNG\r\n\x1a\nfake-png", "image/png")},
        data={"auto_reconcile_spoiled": "true"},
    )
    assert scan.status_code == 200
    scan_body = scan.json()
    assert scan_body["replacement_shopping_list"] is not None
    replacement_names = {
        item["name"].casefold() for item in scan_body["replacement_shopping_list"]["items"]
    }
    # All rotten items (spinach + strawberries) are auto-added to replacement shopping list
    assert "spinach" in replacement_names
    assert "strawberries" in replacement_names

    # 2. Fetch context-aware recipe recommendations with instructions and ingredient quantities
    recs = client.get("/api/recipes/recommendations/e2e_house").json()["recommendations"]
    assert len(recs) >= 1
    assert len(recs[0]["instructions"]) >= 3
    assert recs[0]["prep_minutes"] > 0
    assert all("quantity" in ing for ing in recs[0]["ingredients"])
    bowl_rec = next(r for r in recs if len(r["missing_ingredients"]) > 0)

    # 3. Reconcile missing recipe items into weekly shopping list
    reconciled = client.post(
        "/api/grocery/weekly-list/e2e_house/reconcile",
        json={
            "source_label": bowl_rec["name"],
            "items": bowl_rec["missing_ingredients"],
        },
    )
    assert reconciled.status_code == 200
    assert "spinach" in {i["name"].casefold() for i in reconciled.json()["items"]}

    # 4. Compare prices across Blinkit, Zepto, Swiggy Instamart and pick cheapest
    comp = client.get("/api/grocery/platforms/compare/e2e_house").json()
    best = next(p for p in comp["platforms"] if p["is_best_value"])
    assert best["total"] == min(p["total"] for p in comp["platforms"])

    # 5. Create cart and approve
    cart = client.post(
        "/api/grocery/cart",
        json={
            "household_id": "e2e_house",
            "platform": best["name"],
            "shopping_list_id": comp["shopping_list_id"],
        },
    ).json()
    assert cart["status"] == "pending"

    decision = client.post(
        f"/api/grocery/cart/{cart['cart_id']}/decision",
        json={"approved": True, "notes": "E2E verified"},
    ).json()
    assert decision["status"] == "approved"

    orders = client.get("/api/grocery/orders/e2e_house").json()["orders"]
    assert len(orders) == 1
    assert orders[0]["cart_id"] == cart["cart_id"]
    assert orders[0]["platform"] == best["name"]

    # 6. Verify item removal from weekly shopping list
    removed = client.request(
        "DELETE",
        "/api/grocery/weekly-list/e2e_house/items",
        params={"item_name": "spinach"},
    )
    assert removed.status_code == 200
    assert "spinach" not in {i["name"].casefold() for i in removed.json()["items"]}


def test_gemini_vision_provider_parses_multimodal_json(
    client: _SyncASGIClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    class _FakeResp:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict[str, Any]:
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "items": [
                                                {
                                                    "name": "avocado",
                                                    "category": "fruits",
                                                    "quantity": "2",
                                                    "unit": "whole",
                                                    "freshness_status": "use_soon",
                                                    "spoilage_cues": ["softening stem"],
                                                    "days_remaining": 2,
                                                    "essential": False,
                                                },
                                                {
                                                    "name": "tomato",
                                                    "category": "vegetables",
                                                    "quantity": "3",
                                                    "unit": "whole",
                                                    "freshness_status": "rotten",
                                                    "spoilage_cues": ["white mold patch"],
                                                    "days_remaining": 0,
                                                    "essential": True,
                                                },
                                            ]
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ]
            }

    monkeypatch.setattr(main.requests, "post", lambda *args, **kwargs: _FakeResp())

    res = client.post(
        "/api/grocery/inventory/gemini_house/scan-image",
        files={"file": ("fridge.jpg", b"\xff\xd8\xff\xe0jpeg", "image/jpeg")},
        data={"provider": "gemini", "auto_reconcile_spoiled": "false"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["provider_used"].startswith("gemini:")
    assert body["provider_warning"] is None
    assert [i["name"] for i in body["usable_items"]] == ["avocado"]
    assert [i["name"] for i in body["spoiled_items"]] == ["tomato"]


def test_strict_recipes_and_inventory_update(client: _SyncASGIClient) -> None:
    put_res = client.request(
        "PUT",
        "/api/grocery/inventory/strict_house",
        json={
            "items": [
                {"name": "eggs", "quantity": "3", "unit": "whole"},
                {"name": "spinach", "quantity": "80", "unit": "g"},
                {"name": "olive oil", "quantity": "1", "unit": "tbsp"},
            ]
        },
    )
    assert put_res.status_code == 200
    assert len(put_res.json()["inventory"]) == 3

    strict_res = client.post(
        "/api/recipes/strict",
        json={"household_id": "strict_house"},
    )
    assert strict_res.status_code == 200
    recipes = strict_res.json()["recipes"]
    assert len(recipes) >= 1
    allowed = {"eggs", "spinach", "olive oil"}
    for recipe in recipes:
        assert recipe["strict_match"] is True
        assert "health_evaluation" in recipe
        assert recipe["health_evaluation"]["classification"] in {"Healthy", "Moderate", "Unhealthy"}
        for ing in recipe["ingredients"]:
            assert ing["name"].casefold() in allowed


def test_meal_health_tracker_and_date_filtering(client: _SyncASGIClient) -> None:
    # Initial load pre-populates 30 days of realistic meal data
    initial = client.get("/api/health-tracker/tracker_house")
    assert initial.status_code == 200
    body = initial.json()
    assert len(body["daily"]) == 30
    assert body["summary"]["total_meals"] >= 30

    # Log a healthy meal and an unhealthy meal
    healthy_res = client.post(
        "/api/health-tracker/tracker_house/log",
        json={
            "meal_name": "Grilled Chicken & Broccoli Salad",
            "ingredients": ["chicken breast", "broccoli", "spinach", "olive oil"],
            "source": "recipe",
        },
    )
    assert healthy_res.status_code == 200
    assert healthy_res.json()["health_evaluation"]["classification"] == "Healthy"
    assert healthy_res.json()["health_evaluation"]["score"] >= 75

    unhealthy_res = client.post(
        "/api/health-tracker/tracker_house/log",
        json={
            "meal_name": "Double Burger, Fries & Soda",
            "ingredients": ["burger", "fries", "soda", "cheese"],
            "source": "custom",
        },
    )
    assert unhealthy_res.status_code == 200
    assert unhealthy_res.json()["health_evaluation"]["classification"] == "Unhealthy"
    assert unhealthy_res.json()["health_evaluation"]["score"] < 50


def test_fridge_scan_auto_audit_and_per_item_feedback(client: _SyncASGIClient) -> None:
    scan_res = client.post(
        "/api/grocery/inventory/audit_house/scan-image",
        files={"file": ("fridge.jpg", b"\xff\xd8\xff\xe0jpeg", "image/jpeg")},
        data={"provider": "demo", "auto_reconcile_spoiled": "false"},
    )
    assert scan_res.status_code == 200
    assert len(scan_res.json()["detected_items"]) >= 1

    history_res = client.get("/api/audit/history")
    assert history_res.status_code == 200
    traces = history_res.json()["traces"]
    fridge_trace = next(
        (t for t in traces if str(t.get("recipe_name", "")).startswith("Fridge Photo Scan")),
        None,
    )
    assert fridge_trace is not None
    assert len(fridge_trace["evidence"]) >= 1

    item_res = client.post(
        f"/api/audit/{fridge_trace['trace_id']}/item-feedback",
        json={"item_index": 0, "accurate": True},
    )
    assert item_res.status_code == 200
    assert item_res.json()["trace"]["evidence"][0]["feedback"]["accurate"] is True
    assert item_res.json()["calibration"]["feedback_count"] >= 1

    item_res_2 = client.post(
        f"/api/audit/{fridge_trace['trace_id']}/item-feedback",
        json={"item_index": 0, "accurate": False},
    )
    assert item_res_2.status_code == 200
    assert item_res_2.json()["trace"]["evidence"][0]["feedback"]["accurate"] is False
