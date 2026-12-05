"""HTTP connector for a configurable local mock-grocery ordering endpoint."""

from __future__ import annotations

from typing import Any
from urllib.parse import urljoin

import requests


class StoreConnectorError(RuntimeError):
    """Raised when a grocery order cannot be submitted or parsed."""


def build_order_payload(trace: dict[str, Any]) -> dict[str, Any]:
    """Create a stable, machine-readable order request from an audit trace."""
    return {
        "source": "trustchain-kitchen",
        "audit_trace_id": trace["trace_id"],
        "recipe_name": trace["recipe_name"],
        "items": trace["missing_items"],
        "healthy_swaps": trace["healthy_swaps"],
    }


def submit_order(
    base_url: str,
    trace: dict[str, Any],
    endpoint_path: str = "/api/orders",
    timeout: float = 10,
) -> dict[str, Any]:
    """POST missing ingredients and healthy swap options to the configured store."""
    normalized_base = base_url.strip()
    if not normalized_base:
        raise StoreConnectorError("Set the mock grocery website base URL first.")
    if not normalized_base.startswith(("http://", "https://")):
        raise StoreConnectorError("The mock grocery website URL must start with http:// or https://.")

    url = urljoin(normalized_base.rstrip("/") + "/", endpoint_path.lstrip("/"))
    try:
        response = requests.post(
            url,
            json=build_order_payload(trace),
            timeout=timeout,
        )
        response.raise_for_status()
    except requests.RequestException as exc:
        raise StoreConnectorError(f"Grocery order request failed for {url}: {exc}") from exc

    try:
        body = response.json()
    except requests.JSONDecodeError:
        body = {"response_text": response.text}
    return {
        "status_code": response.status_code,
        "url": url,
        "response": body,
    }
