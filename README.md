# TrustChain AI

**Every decision. Every signal. Every reason.**

TrustChain AI is a local, synthetic loan-risk decision auditing demonstration. It evaluates explicit policy rules, tracks evidence provenance and freshness timestamps, flags contradictory or unverified claims, supports counterfactual **Decision Replay**, and stores an immutable JSON trace for each versioned outcome. It is decision support for a hackathon demonstration—not a credit model, lending recommendation, or production underwriting system.

## Architecture

```mermaid
flowchart LR
  UI[React + TypeScript<br/>Vite · Tailwind · Recharts · React Flow] -->|Bearer Auth + HTTP /api| API[FastAPI + Pydantic<br/>User-scoped RBAC & Sessions]
  API --> ENGINE[Deterministic Reasoning Engine<br/>policies · freshness · conflicts · replay diff]
  ENGINE --> TRACE[Trace Generator<br/>Versioned JSON + SHA-256 fingerprint]
  API --> DB[(SQLite<br/>users · decisions · evidence · audit · policy history)]
  TRACE --> DB
  EVAL[Synthetic Benchmark Evaluator<br/>32 labelled cases · P/R/F1 · conflict metrics] --> ENGINE
  UI -->|replay · graph · traces · evaluation| API
```

## Reasoning & Algorithm Explanations

### 1. Deterministic Policy & Causation Rules
Every assessment evaluates explicit configurable thresholds (and records each triggered rule's actual value, threshold, and effect in `triggered_rules`):
- **Income minimum** (`minimum_income`, default `1800` USD) → `REJECT` if below.
- **Debt-to-income limit** (`maximum_debt_to_income`, default `0.45`) → `REJECT` if exceeded.
- **Payment history** (`reject_on_poor_payment_history`, default `true`) → `REJECT` (or `REVIEW` when disabled) for `poor`; `REVIEW` for `mixed`; treated as missing information (not negative evidence) for `unknown`.
- **Employment duration** (`minimum_employment_months`, default `6`) → `REVIEW` if below.

### 2. Evidence Freshness, Conflicts & Missing Information
- **Contradictory sources**: Evidence claims are grouped case-insensitively. When multiple sources report differing values for the same claim, a conflict record is created listing each source, value, and verification status, forcing `REVIEW` (unless already `REJECT` by policy).
- **Timestamp freshness policy**: Evidence is flagged as **stale** if explicitly marked `verification: "stale"` OR if its `observed_at` ISO-8601 timestamp is older than `max_evidence_age_days` (default `90` days).
- **Missing critical information**: `payment_history == "unknown"` and missing `identity` / `identity verified` claims reduce completeness (`1 - len(missing) / 2`) and trigger `REVIEW`.

### 3. Heuristic Confidence Score (Not a Calibrated Probability)
```
confidence = clamp(
  0.35,
  0.95,
  0.62 + 0.28 * mean_evidence_quality
       - 0.14 * conflicts
       - 0.06 * missing_items
       - 0.04 * unverified_items
       - 0.06 * stale_items
)
```
Where `evidence_quality = reliability * verification_weight` (`1.0` for `verified`, `0.65` for `unverified`, `0.40` for `stale`). This is a transparent rule-based heuristic, **not a calibrated probability**.

### 4. Decision Replay & Versioning
Replaying a decision (`POST /api/decisions/{id}/replay`) preserves the original `v1` decision and SHA-256 trace untouched, creates a linked `v2+` decision (`parent_decision_id`, `root_decision_id`, `version`), computes evidence additions/removals/modifications, tracks resolved or newly introduced conflicts, calculates the confidence delta, and explains why the recommendation changed or stayed the same.

### 5. Security, Database & Credentials Hygiene
- **Per-user isolation**: All decisions, traces, evidence, audit events, feedback, calibration snapshots, and policy configurations are scoped by `user_id` via bearer session tokens (`PBKDF2-HMAC-SHA256` passwords + SHA-256 hashed tokens in `user_sessions`). Users cannot view, replay, or modify another user's records.
- **Demo credentials in production**: Set `TRUSTCHAIN_ENV=production` to disable default development credentials. In production, demo login is disabled unless both `TRUSTCHAIN_DEMO_EMAIL` and `TRUSTCHAIN_DEMO_PASSWORD` are explicitly configured. See [backend/.env.example](file:///c:/Users/SST/Desktop/trustchain-ai/backend/.env.example).
- **Database & secret protection**: Never share or commit `backend/trustchain.db`, `backend/trustchain.db.bak-*`, or `.env` files, as they may contain user accounts, session hashes, and private audit records. Both are excluded in `.gitignore`. Use synthetic demo accounts for presentations.
- **SHA-256 integrity caveat**: The trace SHA-256 hash is an integrity fingerprint for comparison against a trusted copy. **It does not authenticate the producer or make SQLite records tamper-proof** if an attacker modifies both the database payload and stored hash.

## Run on Windows

Use two PowerShell terminals (Python 3.11+ and Node.js LTS):

**Terminal 1 — backend**

```powershell
cd C:\Users\SST\Desktop\trustchain-ai\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn trustchain.main:app --reload
```

**Terminal 2 — frontend**

```powershell
cd C:\Users\SST\Desktop\trustchain-ai\frontend
npm.cmd install
npm.cmd run dev
```

Open `http://127.0.0.1:5173`. API docs are at `http://127.0.0.1:8000/docs`.

## Verify & Run Benchmark Evaluation

```powershell
cd C:\Users\SST\Desktop\trustchain-ai\backend
.\.venv\Scripts\python.exe -m pytest
.\.venv\Scripts\python.exe scripts\run_evaluation.py

cd C:\Users\SST\Desktop\trustchain-ai\frontend
npm.cmd test
npm.cmd run build
```

## Five-minute Hackathon Demo Script

In development mode (`TRUSTCHAIN_ENV=development`), sign in with `analyst@trustchain.ai` / `TrustChain123!` or register a private account from the **Create account** tab.

1. **Overview**: Show the first-run empty state (no fake data) and the synthetic environment banner.
2. **Decision workspace**: Load **Conflicting evidence** (or upload a JSON evidence file) and click **Run analysis**. Show the `REVIEW` decision, source disagreement explanation, triggered policy checks, and heuristic score caveat.
3. **Decision replay**: Click **Replay decision** on the result, update or resolve the conflicting payroll claim (or adjust an `observed_at` date), and click **Run replay analysis**. Highlight the preserved `v1` trace, the `REVIEW → APPROVE` transition, confidence delta, resolved conflict list, and evidence diff.
4. **Evidence explorer**: Filter by decision and click nodes (`source → claim → conflict/policy → decision`) plus inspect the registered evidence ledger.
5. **Audit trail & Policy settings**: Search or filter by outcome/date, inspect chronological events (`decision_created`, `conflicts_detected`, `decision_replayed`), click **Download trace**, and adjust **Evidence freshness limit** in **Policy settings** to show versioned policy history.
6. **Outcome feedback & Model evaluation**: Record synthetic feedback, then open **Model evaluation** to show precision/recall/F1 across the 32-case synthetic rule-coverage benchmark, separate conflict detection F1, heuristic-confidence vs match comparison, and downloadable JSON evaluation reports.

## API surface

- `GET /api/health`, `GET /api/auth/config` (public)
- `POST /api/auth/login`, `POST /api/auth/register`, `GET /api/auth/me`, `POST /api/auth/logout`
- `GET /api/scenarios`, `GET /api/datasets/synthetic`
- `GET|POST /api/decisions`, `GET /api/decisions/{id}`, `GET /api/decisions/{id}/trace`
- `POST /api/decisions/{id}/replay`, `GET /api/decisions/{id}/replays`
- `GET /api/evidence`, `GET /api/audit-events`, `GET /api/graph`
- `GET /api/feedback`, `POST /api/decisions/{id}/feedback`
- `GET|PUT /api/policies`, `GET /api/policies/history`
- `GET /api/evaluation`, `GET /api/evaluation/benchmark`, `GET /api/evaluation/report`
- `POST /api/evaluation/calibrate`, `GET /api/evaluation/calibrations`
