"""TrustChain Kitchen Streamlit dashboard."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import streamlit as st
from pydantic import ValidationError

from audit_engine import (
    KitchenInput,
    append_audit,
    create_audit,
    load_history,
    record_feedback,
    review_with_ollama,
    save_history,
)
from store_connector import StoreConnectorError, submit_order


APP_DIR = Path(__file__).resolve().parent
SAMPLE_PATH = APP_DIR / "sample_input.json"
HISTORY_PATH = APP_DIR / "audit_history.json"


def get_input_payload() -> KitchenInput:
    """Load the sample kitchen perception and recipe pipeline input."""
    return KitchenInput.model_validate_json(SAMPLE_PATH.read_text(encoding="utf-8"))


def _history_summary(history: dict[str, Any]) -> tuple[int, str]:
    traces = history["traces"]
    calibration = history["calibration"]
    rate = calibration.get("approval_rate")
    rate_text = "Not calibrated yet" if rate is None else f"{rate:.0%} approval feedback rate"
    return len(traces), rate_text


st.set_page_config(
    page_title="TrustChain Kitchen",
    page_icon="🥗",
    layout="wide",
)
st.title("TrustChain Kitchen")
st.caption("SNH-AI-05: Self-Auditing AI Decision Engine")

try:
    history = load_history(HISTORY_PATH)
except RuntimeError as exc:
    st.error(str(exc))
    st.stop()

column_input, column_audit, column_action = st.columns([1.15, 1.35, 1.0], gap="large")

with column_input:
    st.subheader("1. Kitchen Perception & Recipe Input")
    try:
        default_input = SAMPLE_PATH.read_text(encoding="utf-8")
    except OSError as exc:
        st.error(f"Could not read {SAMPLE_PATH}: {exc}")
        default_input = "{}"
    input_text = st.text_area(
        "JSON input",
        value=st.session_state.get("input_text", default_input),
        height=510,
        help="Edit this versioned JSON input to test a different kitchen inventory or recipe proposal.",
    )
    st.session_state["input_text"] = input_text
    use_ollama = st.checkbox("Add local Ollama advisory review", value=False)
    ollama_model = st.text_input("Ollama model", value="llama3.2", disabled=not use_ollama)
    if st.button("Run TrustChain audit", type="primary", use_container_width=True):
        st.session_state.pop("audit_trace", None)
        st.session_state.pop("ollama_error", None)
        st.session_state.pop("ollama_review", None)
        try:
            payload = KitchenInput.model_validate_json(input_text)
            trace = create_audit(payload, history.get("calibration"))
            append_audit(HISTORY_PATH, trace)
            st.session_state["audit_trace"] = trace
            if use_ollama:
                try:
                    review = review_with_ollama(trace, model=ollama_model.strip() or "llama3.2")
                    trace["llm_review"] = review
                    st.session_state["ollama_review"] = review
                    # Update the saved copy so the advisory accompanies its deterministic trace.
                    current_history = load_history(HISTORY_PATH)
                    for saved_trace in current_history["traces"]:
                        if saved_trace["trace_id"] == trace["trace_id"]:
                            saved_trace["llm_review"] = review
                            break
                    save_history(HISTORY_PATH, current_history)
                except RuntimeError as exc:
                    st.session_state["ollama_error"] = str(exc)
        except ValidationError as exc:
            st.error(f"Input does not match the contract: {exc}")
        except (json.JSONDecodeError, RuntimeError, OSError) as exc:
            st.error(f"Audit could not be completed: {exc}")

with column_audit:
    st.subheader("2. TrustChain Self-Auditing Engine")
    trace = st.session_state.get("audit_trace")
    if trace is None:
        st.info("Run an audit to see the decision trace.")
    else:
        decision = trace["decision"]
        if decision == "approve":
            st.success(f"Decision: {decision.upper()}")
        elif decision == "review":
            st.warning(f"Decision: {decision.upper()} — human review recommended")
        else:
            st.error(f"Decision: {decision.upper()}")
        metric_a, metric_b = st.columns(2)
        metric_a.metric("Risk score", f"{trace['risk_score']}/100")
        metric_b.metric("Confidence", f"{trace['calibrated_confidence']:.0%}")
        st.caption(
            f"Base confidence {trace['confidence']:.0%}; "
            f"calibration feedback used: {trace['calibration_feedback_count']}."
        )
        st.markdown(f"**Recipe:** {trace['recipe_name']}")
        if trace["macro_violations"]:
            st.markdown("**Macro target violations**")
            st.dataframe(trace["macro_violations"], hide_index=True, use_container_width=True)
        else:
            st.success("No supplied macro limits were exceeded.")
        if trace["missing_items"]:
            st.markdown("**Not detected in the kitchen**")
            st.dataframe(trace["missing_items"], hide_index=True, use_container_width=True)
        else:
            st.success("All recipe ingredients match detected ingredients.")
        with st.expander("Evidence and machine-readable trace", expanded=True):
            st.dataframe(trace["evidence"], hide_index=True, use_container_width=True)
            st.code(json.dumps(trace, indent=2, ensure_ascii=False), language="json")

        if st.session_state.get("ollama_error"):
            st.warning(st.session_state["ollama_error"])
        if st.session_state.get("ollama_review"):
            st.markdown("**Local Ollama advisory (non-authoritative)**")
            st.write(st.session_state["ollama_review"].get("summary", ""))
            st.json(st.session_state["ollama_review"].get("findings", []))

with column_action:
    st.subheader("3. Automated Grocery Handoff Connector")
    trace = st.session_state.get("audit_trace")
    total_audits, feedback_summary = _history_summary(history)
    st.metric("Saved audit traces", total_audits)
    st.caption(feedback_summary)

    if trace is not None:
        st.markdown("**Human feedback**")
        existing_feedback = trace.get("feedback")
        if existing_feedback:
            st.caption(
                "Saved feedback: "
                + ("approved" if existing_feedback["approved"] else "not approved")
            )
        feedback_choice = st.radio(
            "Was this decision appropriate?",
            ["No feedback", "Approved", "Not approved"],
            index=0,
            key=f"feedback-choice-{trace['trace_id']}",
        )
        feedback_notes = st.text_input(
            "Feedback note (optional)", key=f"feedback-note-{trace['trace_id']}"
        )
        if st.button("Save feedback", disabled=feedback_choice == "No feedback"):
            try:
                record_feedback(
                    HISTORY_PATH,
                    trace["trace_id"],
                    approved=feedback_choice == "Approved",
                    notes=feedback_notes,
                )
                refreshed = load_history(HISTORY_PATH)
                updated_trace = next(
                    item
                    for item in refreshed["traces"]
                    if item["trace_id"] == trace["trace_id"]
                )
                st.session_state["audit_trace"] = updated_trace
                st.success("Feedback saved and calibration state updated.")
                st.rerun()
            except RuntimeError as exc:
                st.error(str(exc))

        st.divider()
        st.markdown("**Mock grocery order**")
        base_url = st.text_input(
            "Store base URL",
            value=os.environ.get("MOCK_GROCERY_BASE_URL", "http://localhost:3000"),
        )
        endpoint = st.text_input("Order endpoint", value="/api/orders")
        order_payload = {
            "source": "trustchain-kitchen",
            "audit_trace_id": trace["trace_id"],
            "recipe_name": trace["recipe_name"],
            "items": trace["missing_items"],
            "healthy_swaps": trace["healthy_swaps"],
        }
        st.caption("Order preview")
        st.json(order_payload)
        if st.button(
            "Send to mock grocery site",
            disabled=not (trace["missing_items"] or trace["healthy_swaps"]),
            use_container_width=True,
        ):
            try:
                result = submit_order(base_url, trace, endpoint_path=endpoint)
                st.success(f"Store responded with HTTP {result['status_code']}.")
                st.json(result["response"])
            except StoreConnectorError as exc:
                st.error(str(exc))
    else:
        st.info("The audit feedback and order controls appear after an audit.")

with st.expander("Recent audit history"):
    recent = list(reversed(history["traces"][-10:]))
    if recent:
        st.dataframe(
            [
                {
                    "created_at": item["created_at"],
                    "recipe": item["recipe_name"],
                    "decision": item["decision"],
                    "risk": item["risk_score"],
                    "feedback": (
                        "approved"
                        if (item.get("feedback") or {}).get("approved") is True
                        else "not approved"
                        if (item.get("feedback") or {}).get("approved") is True
                        else "pending"
                    ),
                }
                for item in recent
            ],
            hide_index=True,
            use_container_width=True,
        )
    else:
        st.caption("No traces saved yet.")
