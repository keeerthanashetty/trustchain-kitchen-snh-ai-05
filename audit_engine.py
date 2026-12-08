"""Deterministic recipe auditing, optional local-LLM review, and audit history."""

from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from pydantic import BaseModel, ConfigDict, Field


class Ingredient(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1)
    quantity: str | None = None
    unit: str | None = None
    healthy_swap: str | None = None


class Nutrition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    calories: float = Field(ge=0)
    protein_g: float = Field(ge=0)
    carbs_g: float = Field(ge=0)
    fat_g: float = Field(ge=0)


class Recipe(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1)
    description: str = ""
    servings: int = Field(default=1, ge=1)
    ingredients: list[Ingredient] = Field(min_length=1)
    nutrition_per_serving: Nutrition


class MacroTargets(BaseModel):
    model_config = ConfigDict(extra="forbid")

    calories_max: float | None = Field(default=None, ge=0)
    protein_g_min: float | None = Field(default=None, ge=0)
    carbs_g_max: float | None = Field(default=None, ge=0)
    fat_g_max: float | None = Field(default=None, ge=0)


class KitchenInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = "1.0"
    detected_ingredients: list[Ingredient]
    proposed_recipe: Recipe
    macro_targets: MacroTargets = Field(default_factory=MacroTargets)


class HistoryError(RuntimeError):
    """Raised when audit history cannot be safely read or written."""


_HISTORY_LOCK = threading.Lock()
_NAME_CLEANER = re.compile(r"[^a-z0-9 ]+")
_MACRO_RULES = (
    ("calories", "calories_max", "max", "calories"),
    ("protein_g", "protein_g_min", "min", "protein"),
    ("carbs_g", "carbs_g_max", "max", "carbohydrates"),
    ("fat_g", "fat_g_max", "max", "fat"),
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _normalized_name(name: str) -> str:
    return " ".join(_NAME_CLEANER.sub(" ", name.casefold()).split())


def _read_history_unlocked(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {
            "version": 1,
            "traces": [],
            "feedback": {},
            "calibration": {
                "feedback_count": 0,
                "approval_rate": None,
                "calibrated_confidence": None,
                "last_updated": None,
            },
        }
    try:
        history = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HistoryError(f"Could not read audit history at {path}: {exc}") from exc

    if not isinstance(history, dict) or not isinstance(history.get("traces"), list):
        raise HistoryError(f"Audit history at {path} has an invalid structure.")
    history.setdefault("version", 1)
    history.setdefault("feedback", {})
    history.setdefault(
        "calibration",
        {
            "feedback_count": 0,
            "approval_rate": None,
            "calibrated_confidence": None,
            "last_updated": None,
        },
    )
    return history


def _write_history_unlocked(path: Path, history: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=path.parent,
            prefix=f".{path.name}.",
            suffix=".tmp",
            delete=False,
        ) as temp_file:
            temp_path = temp_file.name
            json.dump(history, temp_file, indent=2, ensure_ascii=False)
            temp_file.write("\n")
            temp_file.flush()
            os.fsync(temp_file.fileno())
        os.replace(temp_path, path)
    except OSError as exc:
        if temp_path and os.path.exists(temp_path):
            os.unlink(temp_path)
        raise HistoryError(f"Could not save audit history at {path}: {exc}") from exc


def load_history(path: str | Path) -> dict[str, Any]:
    """Load history, returning an empty schema when the file does not exist."""
    with _HISTORY_LOCK:
        return _read_history_unlocked(Path(path))


def save_history(path: str | Path, history: dict[str, Any]) -> None:
    """Persist a validated in-memory history document atomically."""
    history_path = Path(path)
    if not isinstance(history.get("traces"), list):
        raise HistoryError("Cannot save audit history without a traces list.")
    with _HISTORY_LOCK:
        _write_history_unlocked(history_path, history)


def create_audit(
    payload: KitchenInput, calibration: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Create an explainable rule-based audit from validated kitchen input."""
    inventory = {_normalized_name(item.name) for item in payload.detected_ingredients}
    missing: list[dict[str, Any]] = []
    swaps: list[dict[str, Any]] = []
    evidence: list[dict[str, str]] = []

    for ingredient in payload.proposed_recipe.ingredients:
        if _normalized_name(ingredient.name) not in inventory:
            entry = {
                "name": ingredient.name,
                "quantity": ingredient.quantity,
                "unit": ingredient.unit,
            }
            missing.append(entry)
            evidence.append(
                {
                    "check": "ingredient_availability",
                    "result": "missing",
                    "detail": f"{ingredient.name} is not in the detected-ingredient list.",
                }
            )
            if ingredient.healthy_swap:
                swaps.append(
                    {
                        "for_item": ingredient.name,
                        "name": ingredient.healthy_swap,
                        "quantity": ingredient.quantity,
                        "unit": ingredient.unit,
                    }
                )
        else:
            evidence.append(
                {
                    "check": "ingredient_availability",
                    "result": "available",
                    "detail": f"{ingredient.name} matches a detected ingredient.",
                }
            )

    nutrition = payload.proposed_recipe.nutrition_per_serving
    targets = payload.macro_targets
    violations: list[dict[str, Any]] = []
    checked_targets = 0
    for macro_name, target_name, direction, label in _MACRO_RULES:
        limit = getattr(targets, target_name)
        if limit is None:
            continue
        checked_targets += 1
        actual = getattr(nutrition, macro_name)
        failed = actual > limit if direction == "max" else actual < limit
        evidence.append(
            {
                "check": "macro_target",
                "result": "outside_target" if failed else "within_target",
                "detail": (
                    f"{label} per serving is {actual:g}; "
                    f"target is {'at most' if direction == 'max' else 'at least'} {limit:g}."
                ),
            }
        )
        if failed:
            violations.append(
                {
                    "macro": label,
                    "actual": actual,
                    "target": limit,
                    "direction": direction,
                }
            )

    # The score is a transparent triage signal, not a medical or nutrition judgment.
    risk_score = min(100, len(missing) * 15 + len(violations) * 20)
    confidence = 0.9 if checked_targets == len(_MACRO_RULES) else 0.75
    confidence -= min(0.25, len(missing) * 0.03)
    confidence = round(max(0.5, confidence), 2)

    prior_rate = (calibration or {}).get("approval_rate")
    feedback_count = int((calibration or {}).get("feedback_count", 0))
    calibrated_confidence = confidence
    if prior_rate is not None and feedback_count >= 3:
        # A small, visible adjustment uses prior user decisions without hiding the base score.
        calibrated_confidence = round(0.8 * confidence + 0.2 * float(prior_rate), 2)

    decision = "approve" if risk_score <= 20 else "review"
    if risk_score >= 60:
        decision = "reject"

    if not checked_targets:
        evidence.append(
            {
                "check": "macro_target",
                "result": "not_configured",
                "detail": "No macro targets were supplied; macro compliance was not assessed.",
            }
        )

    trace_id = str(uuid.uuid4())
    created_at = _now_iso()
    digest_payload = json.dumps(
        {
            "trace_id": trace_id,
            "created_at": created_at,
            "recipe_name": payload.proposed_recipe.name,
            "decision": decision,
            "risk_score": risk_score,
            "evidence": evidence,
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    trace_hash = hashlib.sha256(digest_payload.encode("utf-8")).hexdigest()

    return {
        "trace_id": trace_id,
        "trace_hash": trace_hash,
        "created_at": created_at,
        "recipe_name": payload.proposed_recipe.name,
        "decision": decision,
        "risk_score": risk_score,
        "confidence": confidence,
        "calibrated_confidence": calibrated_confidence,
        "calibration_feedback_count": feedback_count,
        "missing_items": missing,
        "healthy_swaps": swaps,
        "macro_violations": violations,
        "evidence": evidence,
        "input_snapshot": payload.model_dump(mode="json"),
        "llm_review": None,
        "feedback": None,
    }


def append_audit(path: str | Path, trace: dict[str, Any]) -> None:
    """Persist one audit trace atomically."""
    history_path = Path(path)
    with _HISTORY_LOCK:
        history = _read_history_unlocked(history_path)
        history["traces"].append(trace)
        _write_history_unlocked(history_path, history)


def record_feedback(
    path: str | Path,
    trace_id: str,
    approved: bool,
    notes: str = "",
) -> dict[str, Any]:
    """Save or replace human feedback and refresh the transparent calibration state."""
    history_path = Path(path)
    with _HISTORY_LOCK:
        history = _read_history_unlocked(history_path)
        trace = next(
            (item for item in history["traces"] if item.get("trace_id") == trace_id),
            None,
        )
        if trace is None:
            raise HistoryError(f"Audit trace {trace_id} was not found.")

        feedback = {
            "approved": approved,
            "notes": notes.strip(),
            "updated_at": _now_iso(),
        }
        trace["feedback"] = feedback
        history["feedback"][trace_id] = feedback
        decisions = [
            item["approved"]
            for item in history["feedback"].values()
            if isinstance(item, dict) and isinstance(item.get("approved"), bool)
        ]
        approval_rate = sum(decisions) / len(decisions) if decisions else None
        history["calibration"] = {
            "feedback_count": len(decisions),
            "approval_rate": round(approval_rate, 4) if approval_rate is not None else None,
            "calibrated_confidence": (
                round(approval_rate, 4) if approval_rate is not None else None
            ),
            "last_updated": feedback["updated_at"],
        }
        _write_history_unlocked(history_path, history)
        return history["calibration"]


def record_item_feedback(
    path: str | Path,
    trace_id: str,
    item_index: int,
    accurate: bool,
) -> dict[str, Any]:
    """Save per-item accuracy feedback on a trace evidence row and refresh calibration."""
    history_path = Path(path)
    with _HISTORY_LOCK:
        history = _read_history_unlocked(history_path)
        trace = next(
            (item for item in history["traces"] if item.get("trace_id") == trace_id),
            None,
        )
        if trace is None:
            raise HistoryError(f"Audit trace {trace_id} was not found.")

        evidence = trace.get("evidence")
        if not isinstance(evidence, list) or item_index < 0 or item_index >= len(evidence):
            raise HistoryError(f"Evidence item {item_index} was not found in trace {trace_id}.")

        updated_at = _now_iso()
        evidence[item_index]["feedback"] = {
            "accurate": accurate,
            "updated_at": updated_at,
        }
        history["feedback"][f"{trace_id}:{item_index}"] = {
            "approved": accurate,
            "updated_at": updated_at,
        }
        decisions = [
            item["approved"]
            for item in history["feedback"].values()
            if isinstance(item, dict) and isinstance(item.get("approved"), bool)
        ]
        approval_rate = sum(decisions) / len(decisions) if decisions else None
        history["calibration"] = {
            "feedback_count": len(decisions),
            "approval_rate": round(approval_rate, 4) if approval_rate is not None else None,
            "calibrated_confidence": (
                round(approval_rate, 4) if approval_rate is not None else None
            ),
            "last_updated": updated_at,
        }
        _write_history_unlocked(history_path, history)
        return history["calibration"]


def create_fridge_scan_audit(
    detected_items: list[dict[str, Any]],
    provider_used: str,
    calibration: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Create a verifiable TrustChain audit trace for a fridge vision scan."""
    evidence: list[dict[str, Any]] = []
    confidences: list[float] = []
    for item in detected_items:
        name = str(item.get("name", "Unknown item")).strip()
        qty = item.get("quantity")
        unit = str(item.get("unit") or "").strip()
        qty_str = f" ({qty} {unit})".strip() if qty is not None else ""
        freshness = str(item.get("freshness_status", "fresh")).replace("_", " ")
        conf = float(item.get("confidence", 0.85))
        confidences.append(conf)
        evidence.append(
            {
                "check": "FRIDGE_VISION",
                "result": freshness,
                "item": name,
                "detail": f"Detected {name}{qty_str} · {freshness} · {round(conf * 100)}% vision confidence",
            }
        )

    base_conf = round(sum(confidences) / len(confidences), 4) if confidences else 0.5
    cal_conf = base_conf
    cal_count = 0
    if isinstance(calibration, dict):
        cal_count = int(calibration.get("feedback_count") or 0)
        if isinstance(calibration.get("calibrated_confidence"), (int, float)) and cal_count > 0:
            cal_conf = round(0.5 * base_conf + 0.5 * float(calibration["calibrated_confidence"]), 4)

    risk_score = max(5, min(95, round((1.0 - base_conf) * 100)))
    decision = "approve" if base_conf >= 0.75 else "review"
    created_at = _now_iso()
    trace_id = str(uuid.uuid4())
    payload = {
        "trace_id": trace_id,
        "created_at": created_at,
        "recipe_name": f"Fridge Photo Scan ({len(detected_items)} items · {provider_used})",
        "decision": decision,
        "risk_score": risk_score,
        "confidence": base_conf,
        "evidence": evidence,
    }
    trace_hash = hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()

    return {
        **payload,
        "trace_hash": trace_hash,
        "calibrated_confidence": cal_conf,
        "calibration_feedback_count": cal_count,
        "missing_items": [],
        "healthy_swaps": [],
        "macro_violations": [],
        "evidence_summary": {
            "total_checks": len(evidence),
            "passed_checks": len(evidence),
            "failed_checks": 0,
        },
        "feedback": None,
    }


def review_with_ollama(
    trace: dict[str, Any],
    endpoint: str = "http://localhost:11434/api/generate",
    model: str = "llama3.2",
    timeout: float = 30,
) -> dict[str, Any]:
    """Request a JSON-only advisory review from a local Ollama model."""
    prompt = {
        "task": (
            "Review this deterministic recipe audit for possible missed risks. "
            "Do not give medical advice. Return JSON with keys summary (string) and "
            "findings (array of objects with severity, finding, and evidence). "
            "Use an empty findings array if no additional issue is evident."
        ),
        "audit": {
            "recipe_name": trace["recipe_name"],
            "decision": trace["decision"],
            "missing_items": trace["missing_items"],
            "macro_violations": trace["macro_violations"],
            "evidence": trace["evidence"],
        },
    }
    try:
        response = requests.post(
            endpoint,
            json={
                "model": model,
                "prompt": json.dumps(prompt, ensure_ascii=False),
                "format": "json",
                "stream": False,
            },
            timeout=timeout,
        )
        response.raise_for_status()
        envelope = response.json()
        result = json.loads(envelope["response"])
    except requests.RequestException as exc:
        raise RuntimeError(f"Could not reach local Ollama at {endpoint}: {exc}") from exc
    except (KeyError, TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"Ollama returned an invalid JSON review: {exc}") from exc

    if not isinstance(result, dict) or not isinstance(result.get("findings"), list):
        raise RuntimeError("Ollama review must be a JSON object with a findings array.")
    result.setdefault("summary", "")
    return result
