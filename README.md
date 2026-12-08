# TrustChain Kitchen — SNH-AI-05: Self-Auditing AI Decision Engine

TrustChain Kitchen is a local-first application that brings kitchen inventory and recipe proposals, transparent decision audits, outcome recalibration, and mock grocery ordering into one end-to-end system. It includes a Streamlit audit dashboard and a FastAPI grocery API with a small browser frontend.

## Unified architecture

### 1. Kitchen Perception & Recipe Pipeline

The pipeline represents the kitchen's detected ingredients and a proposed recipe, including servings, nutrition per serving, optional healthy swaps, and macro targets. The current dashboard accepts this data through an editable JSON input; a perception or recipe-generation component can provide its output using the same versioned contract.

### 2. TrustChain Self-Auditing Engine

The audit engine validates the input contract and checks recipe ingredients against detected inventory. It records evidence provenance for ingredient availability and configured macro constraints, calculates a transparent risk score and confidence, and emits a machine-readable decision trace. Traces and feedback are stored in `audit_history.json`. Human outcome feedback updates approval-rate calibration and can adjust reported confidence after enough feedback is available. Optional local Ollama review is advisory; deterministic checks remain authoritative.

### 3. Automated Grocery Handoff Connector

The connector builds a structured order request from missing ingredients and healthy swaps, previews the request in the dashboard, and sends it to the configured mock grocery store endpoint.

### 4. Smart Grocery API and browser UI

`main.py` serves the CORS-enabled FastAPI backend at `/api` and static files from `static/`. Grocery inventory comparisons, generated lists, carts, and order decisions all include the deterministic `create_audit()` result. A high-risk (`REJECT`) trace blocks cart approval. The API's demo `default` household starts from `sample_input.json`; other household inventories begin empty. Grocery state is written atomically to the ignored `grocery_data.json` file.

## Setup

Run these commands from the `trustchain_kitchen` project directory:

```shell
py -3.13 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
ollama pull llama3.2
streamlit run app.py
```

Ollama is optional and is only needed for local advisory review. Install and start Ollama before pulling the model. The deterministic audit and grocery preview do not require Ollama. The activation command shown is for Windows PowerShell; use the activation script for your shell on other platforms.

Start the grocery API and browser UI in another terminal from this directory:

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8001 --reload
```

Open `http://127.0.0.1:8001/` for the grocery UI. The API is at `http://127.0.0.1:8001/api`; interactive API documentation is at `http://127.0.0.1:8001/docs`. The UI persists its current cart ID in browser `localStorage` and refreshes the cart badge on dashboard load. Order-history details open and close on click.

Run the audit engine and API tests with:

```powershell
.\.venv\Scripts\python.exe -m pytest
```

## JSON data contract

`sample_input.json` is a complete example of the `schema_version: "1.0"` contract:

```json
{
  "schema_version": "1.0",
  "detected_ingredients": [
    { "name": "chicken breast", "quantity": "350", "unit": "g" }
  ],
  "proposed_recipe": {
    "name": "Example bowl",
    "description": "Optional description",
    "servings": 1,
    "ingredients": [
      {
        "name": "chicken breast",
        "quantity": "150",
        "unit": "g",
        "healthy_swap": "tofu"
      }
    ],
    "nutrition_per_serving": {
      "calories": 500,
      "protein_g": 35,
      "carbs_g": 55,
      "fat_g": 15
    }
  },
  "macro_targets": {
    "calories_max": 650,
    "protein_g_min": 30,
    "carbs_g_max": 70,
    "fat_g_max": 25
  }
}
```

Ingredient quantities and units are descriptive and are not compared against inventory amounts. Availability uses normalized, case-insensitive exact-name matching. Macro targets are optional; supported limits are `calories_max`, `protein_g_min`, `carbs_g_max`, and `fat_g_max`. The input schema rejects unknown fields so contract changes are explicit.

## Audit behavior and persistence

Each trace captures the input snapshot, evidence, missing items, healthy swaps, macro violations, risk score, confidence, decision, and optional advisory review. Risk adds 15 points per missing ingredient and 20 per macro violation, capped at 100. Decisions are `APPROVE` at risk 0–20, `REVIEW` at 21–59, and `REJECT` at 60–100. Confidence reflects whether all macro targets are configured and the number of missing ingredients. After at least three feedback labels, approval-rate calibration contributes 20% to reported confidence; it does not change ingredient or nutrition rules.

`audit_history.json` stores versioned audit traces, the latest feedback label for each trace, and aggregate calibration state. Writes are atomic. The history is local to this project and may contain demonstration data; review it before publishing if it should not be shared.

These scores and decisions are triage aids, not medical or dietetic advice.

## Mock grocery store

The default mock-store base URL is `http://localhost:3000`, with the order endpoint `/api/orders`. Set `MOCK_GROCERY_BASE_URL` to use a different base URL, then enter the endpoint path in the dashboard. The connector sends a JSON request containing the source, audit trace ID, recipe name, missing items, and healthy swaps. Adapt `build_order_payload()` in `store_connector.py` if the mock store expects a different contract.
