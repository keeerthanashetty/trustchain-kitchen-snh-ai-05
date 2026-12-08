# TrustChain Kitchen — SNH-AI-05: Self-Auditing AI Decision Engine

TrustChain Kitchen is a local-first pantry perception, recipe auditing, and smart grocery application built for **SNH-AI-05 (TrustChain AI: Self-Auditing AI Decision Engine)**. It combines a FastAPI backend (`main.py`), deterministic self-auditing engine (`audit_engine.py`), multimodal fridge scanning (Gemini Vision / Ollama Vision / offline demo mode), and a React + Vite + TypeScript + Tailwind CSS frontend (`frontend/` built into `static/`).

## Architecture

1. **Vision Fridge Scanner (`POST /api/grocery/inventory/{household_id}/scan-image`)**
   - Accepts JPG, PNG, and WebP photos of fridge shelves.
   - Supports **Gemini Vision** (`GEMINI_API_KEY` via `.env`), **Local Ollama Vision** (`llama3.2-vision`), or an offline deterministic demo fallback.
   - Syncs `fresh` and `use_soon` items into active inventory, flags `rotten` items in a dedicated discard alert, excludes spoiled items from recipes, and optionally auto-adds rotten items to the shopping list.

2. **Context-Aware Recipes & TrustChain Audit Engine ([audit_engine.py](audit_engine.py))**
   - Generates meal recommendations from non-spoiled ingredients prioritizing perishable produce, including exact ingredient quantities and step-by-step instructions.
   - Computes deterministic risk scores (`0–100`), calibrated confidence, healthy swaps, macro target checks, and machine-readable decision traces (`audit_history.json`).

3. **Weekly Plan, Unified Reconciliation & Price Comparison ([main.py](main.py))**
   - Reconciles missing recipe ingredients, Ideal Weekly Inventory gaps, and spoiled replacements into a deduplicated weekly shopping list (`POST /api/grocery/weekly-list/{household_id}/reconcile`).
   - Compares basket totals across **Blinkit**, **Zepto**, and **Swiggy Instamart** (pack counts, delivery/handling fees, coupons) and provides direct search deep-links into Blinkit, Zepto, Swiggy Instamart, and Zomato.
   - Stages carts with client-side `localStorage` persistence and enforces the TrustChain `REJECT` policy gate before logging approved orders.

## Setup & Running Locally

### 1. Python Backend & Prebuilt Frontend

From the `trustchain_kitchen` directory:

```powershell
py -3.13 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8001
```

Open **http://127.0.0.1:8001/** for the web app (or **http://127.0.0.1:8001/docs** for interactive OpenAPI docs).

### 2. Optional: Enable Gemini Vision

Create a local `.env` file inside `trustchain_kitchen/`:

```env
GEMINI_API_KEY=your_api_key_here
VISION_PROVIDER=gemini
GEMINI_VISION_MODEL=gemini-3.5-flash
```

### 3. Frontend Development (Optional)

If modifying the React frontend in `frontend/`:

```powershell
cd frontend
npm install
npm run dev       # Vite dev server on :5173 proxying /api -> :8001
npm run build     # Outputs production bundle into ../static/
```

### 4. Run Tests

```powershell
python -m pytest tests/test_api.py -v
```
