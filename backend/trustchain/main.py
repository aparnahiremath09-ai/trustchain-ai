from collections import Counter
from datetime import datetime, timedelta, timezone
import os
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .auth import (
    auth_public_config,
    create_session,
    ensure_demo_user,
    get_current_user,
    hash_password,
    resolve_session,
    user_dict,
    verify_password,
)
from .database import engine, ensure_schema, get_db
from .engine import DEFAULT_POLICIES, analyze, compare_decisions, create_trace, new_id
from .evaluation import evaluate_dataset, evaluate_feedback_records, load_synthetic_dataset
from .models import (
    AuditEvent,
    CalibrationRun,
    Decision,
    Evidence,
    Feedback,
    PolicyHistory,
    PolicySetting,
    User,
    UserSession,
)
from .schemas import (
    DecisionInput,
    FeedbackInput,
    LoginInput,
    PasswordChangeInput,
    PolicyUpdate,
    ProfileUpdateInput,
    RegisterInput,
    ReplayInput,
)

ensure_schema(engine)
app = FastAPI(title="TrustChain AI", description="Synthetic loan-risk decision auditing demonstration.", version="1.1.0")
cors_origins = [
    origin.strip()
    for origin in os.getenv("TRUSTCHAIN_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def current_policies(db: Session, user_id: str) -> dict:
    record = db.scalar(select(PolicySetting).where(PolicySetting.user_id == user_id))
    if record is None:
        return {**DEFAULT_POLICIES, "version": 1}
    return {
        "minimum_income": record.minimum_income,
        "maximum_debt_to_income": record.maximum_debt_to_income,
        "minimum_employment_months": record.minimum_employment_months,
        "reject_on_poor_payment_history": record.reject_on_poor_payment_history,
        "max_evidence_age_days": record.max_evidence_age_days,
        "version": record.version,
    }


def event(
    db: Session,
    user_id: str,
    decision_id: str | None,
    event_type: str,
    description: str,
    details: dict | None = None,
    record_id: str | None = None,
):
    db.add(
        AuditEvent(
            user_id=user_id,
            decision_id=decision_id,
            record_id=record_id or decision_id or "",
            event_type=event_type,
            description=description,
            details=details or {},
        )
    )


def evidence_dict(item: Evidence) -> dict:
    return {
        "id": item.id,
        "claim": item.claim,
        "value": item.value,
        "source": item.source,
        "verification": item.verification,
        "reliability": item.reliability,
        "observed_at": item.observed_at,
    }


def decision_dict(item: Decision) -> dict:
    return {
        "id": item.id,
        "parent_decision_id": item.parent_decision_id,
        "root_decision_id": item.root_decision_id or item.id,
        "version": item.version,
        "created_at": item.created_at.isoformat(),
        "outcome": item.outcome,
        "confidence": item.confidence,
        "explanation": item.explanation,
        "inputs": item.inputs,
        "analysis": item.analysis,
        "trace_hash": item.trace_hash,
        "replay_summary": item.replay_summary,
        "has_feedback": item.feedback is not None,
    }


def _get_user_decision(db: Session, decision_id: str, user_id: str) -> Decision:
    item = db.scalar(select(Decision).where(Decision.id == decision_id, Decision.user_id == user_id))
    if item is None:
        raise HTTPException(404, "Decision not found.")
    return item


def _record_decision_events(db: Session, user_id: str, decision_id: str, analysis: dict, records: list[dict], scenario: str | None, *, is_replay: bool = False):
    if is_replay:
        event(db, user_id, decision_id, "decision_replayed", "Decision replayed with updated evidence.", {"scenario": scenario})
    else:
        event(db, user_id, decision_id, "decision_created", "Decision analysis created.", {"scenario": scenario})
    event(db, user_id, decision_id, "evidence_registered", f"{len(records)} evidence item(s) registered.", {"count": len(records)})
    if analysis["conflicts"]:
        event(db, user_id, decision_id, "conflicts_detected", f"{len(analysis['conflicts'])} unresolved conflict(s) detected.", {"conflicts": analysis["conflicts"]})
    if analysis.get("stale_evidence"):
        event(db, user_id, decision_id, "stale_evidence_detected", f"{len(analysis['stale_evidence'])} stale evidence item(s) flagged.", {"stale": analysis["stale_details"]})
    event(db, user_id, decision_id, "policy_evaluated", "Configured policy rules evaluated.", {"rules": analysis["policy_rules"], "triggered_rules": analysis.get("triggered_rules", [])})
    event(db, user_id, decision_id, "confidence_calculated", "Transparent heuristic confidence calculated; not a calibrated probability.", {"confidence": analysis["confidence"]})
    event(db, user_id, decision_id, "decision_generated", f"Decision outcome: {analysis['outcome']}.", {"outcome": analysis["outcome"]})


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "trustchain-api", "version": app.version}


@app.get("/api/auth/config")
def auth_config():
    return auth_public_config()


@app.post("/api/auth/login")
def login(payload: LoginInput, db: Session = Depends(get_db)):
    ensure_demo_user(db)
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(401, "The email or password is incorrect.")
    token = create_session(db, user, remember=payload.remember)
    return {"authenticated": True, "token": token, "user": user_dict(user)}


@app.post("/api/auth/register", status_code=201)
def register(payload: RegisterInput, db: Session = Depends(get_db)):
    ensure_demo_user(db)
    email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise HTTPException(409, "An account with this email already exists.")
    user = User(
        id=new_id(),
        name=payload.name.strip(),
        email=email,
        role=payload.role.strip() or "Decision auditor",
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_session(db, user, remember=payload.remember)
    return {"authenticated": True, "token": token, "user": user_dict(user)}


@app.get("/api/auth/me")
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    total_decisions = db.scalar(select(func.count(Decision.id)).where(Decision.user_id == current_user.id)) or 0
    total_replays = db.scalar(
        select(func.count(Decision.id)).where(Decision.user_id == current_user.id, Decision.version > 1)
    ) or 0
    total_feedback = db.scalar(
        select(func.count(Feedback.id))
        .join(Decision, Feedback.decision_id == Decision.id)
        .where(Decision.user_id == current_user.id)
    ) or 0
    active_sessions = db.scalar(
        select(func.count(UserSession.id)).where(
            UserSession.user_id == current_user.id,
            UserSession.expires_at > datetime.now(timezone.utc),
        )
    ) or 0
    return {
        "authenticated": True,
        "user": user_dict(current_user),
        "stats": {
            "total_decisions": total_decisions,
            "total_replays": total_replays,
            "total_feedback": total_feedback,
            "active_sessions": active_sessions,
        },
    }


@app.put("/api/auth/profile")
def update_profile(
    payload: ProfileUpdateInput,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.name = payload.name
    current_user.role = payload.role
    db.commit()
    db.refresh(current_user)
    return {"authenticated": True, "user": user_dict(current_user)}


@app.post("/api/auth/password")
def change_password(
    payload: PasswordChangeInput,
    session: UserSession = Depends(resolve_session),
    db: Session = Depends(get_db),
):
    user = session.user
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect.")
    user.password_hash = hash_password(payload.new_password)
    other_sessions = db.scalars(
        select(UserSession).where(UserSession.user_id == user.id, UserSession.id != session.id)
    ).all()
    for other in other_sessions:
        db.delete(other)
    db.commit()
    return {"updated": True}


@app.get("/api/auth/sessions")
def list_sessions(
    session: UserSession = Depends(resolve_session),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    rows = db.scalars(
        select(UserSession)
        .where(UserSession.user_id == session.user_id)
        .order_by(UserSession.created_at.desc())
    ).all()
    results = []
    for row in rows:
        exp = row.expires_at if row.expires_at.tzinfo is not None else row.expires_at.replace(tzinfo=timezone.utc)
        if exp <= now:
            continue
        results.append({
            "id": row.id,
            "created_at": row.created_at.isoformat(),
            "expires_at": exp.isoformat(),
            "is_current": row.id == session.id,
        })
    return results


@app.delete("/api/auth/sessions/{session_id}")
def revoke_session(
    session_id: str,
    session: UserSession = Depends(resolve_session),
    db: Session = Depends(get_db),
):
    target = db.scalar(
        select(UserSession).where(UserSession.id == session_id, UserSession.user_id == session.user_id)
    )
    if target is None:
        raise HTTPException(404, "Session not found.")
    if target.id == session.id:
        raise HTTPException(400, "Use Sign out to end your current session.")
    db.delete(target)
    db.commit()
    return {"revoked": True}


@app.post("/api/auth/logout")
def logout(session: UserSession = Depends(resolve_session), db: Session = Depends(get_db)):
    db.delete(session)
    db.commit()
    return {"authenticated": False}


@app.get("/api/scenarios")
def scenarios(_: User = Depends(get_current_user)):
    recent_date = (datetime.now(timezone.utc) - timedelta(days=5)).date().isoformat()
    stale_date = (datetime.now(timezone.utc) - timedelta(days=150)).date().isoformat()
    return [
        {"id": "consistent", "name": "Consistent evidence", "description": "Complete, verified, and fresh supporting records.", "payment_history": "good", "evidence": [
            {"claim": "identity", "value": "verified", "source": "Synthetic identity registry", "verification": "verified", "reliability": 0.95, "observed_at": recent_date},
            {"claim": "employment", "value": "active", "source": "Synthetic employer record", "verification": "verified", "reliability": 0.9, "observed_at": recent_date}]},
        {"id": "conflicting", "name": "Conflicting evidence", "description": "Two sources disagree about employment status.", "payment_history": "good", "evidence": [
            {"claim": "identity", "value": "verified", "source": "Synthetic identity registry", "verification": "verified", "reliability": 0.9, "observed_at": recent_date},
            {"claim": "employment", "value": "active", "source": "Synthetic employer record", "verification": "verified", "reliability": 0.85, "observed_at": recent_date},
            {"claim": "employment", "value": "inactive", "source": "Synthetic payroll record", "verification": "verified", "reliability": 0.8, "observed_at": recent_date}]},
        {"id": "missing", "name": "Missing critical information", "description": "Payment history and identity verification are absent.", "payment_history": "unknown", "evidence": []},
        {"id": "unverified", "name": "Unverified evidence", "description": "Evidence is present but its source is not verified.", "payment_history": "mixed", "evidence": [
            {"claim": "identity", "value": "verified", "source": "Applicant-provided document", "verification": "unverified", "reliability": 0.55, "observed_at": recent_date}]},
        {"id": "stale", "name": "Stale evidence", "description": "A supporting record exceeds the 90-day freshness policy.", "payment_history": "good", "evidence": [
            {"claim": "identity", "value": "verified", "source": "Synthetic identity registry", "verification": "verified", "reliability": 0.9, "observed_at": recent_date},
            {"claim": "employment", "value": "active", "source": "Archived employer record", "verification": "verified", "reliability": 0.7, "observed_at": stale_date}]},
        {"id": "policy-violation", "name": "Policy violation", "description": "Debt-to-income ratio exceeds the configured policy.", "payment_history": "good", "evidence": [
            {"claim": "identity", "value": "verified", "source": "Synthetic identity registry", "verification": "verified", "reliability": 0.9, "observed_at": recent_date}]},
        {"id": "mixed-reliability", "name": "Differing reliability", "description": "Sources provide differing reliability estimates.", "payment_history": "good", "evidence": [
            {"claim": "identity", "value": "verified", "source": "Synthetic identity registry", "verification": "verified", "reliability": 0.98, "observed_at": recent_date},
            {"claim": "employment", "value": "active", "source": "Applicant statement", "verification": "unverified", "reliability": 0.35, "observed_at": recent_date}]},
    ]


@app.post("/api/decisions", status_code=201)
def create_decision(payload: DecisionInput, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    inputs = payload.model_dump()
    active_policies = current_policies(db, current_user.id)
    analysis = analyze(inputs, active_policies)
    decision_id = new_id()
    records = []
    for row in inputs["evidence"]:
        record = Evidence(id=new_id(), decision_id=decision_id, **row)
        db.add(record)
        records.append({"id": record.id, **row})
    trace, trace_hash = create_trace(decision_id, inputs, analysis, records, active_policies, version=1)
    decision = Decision(
        id=decision_id,
        user_id=current_user.id,
        parent_decision_id=None,
        root_decision_id=decision_id,
        version=1,
        outcome=analysis["outcome"],
        confidence=analysis["confidence"],
        explanation=analysis["explanation"],
        inputs=inputs,
        analysis=analysis,
        trace=trace,
        trace_hash=trace_hash,
    )
    db.add(decision)
    _record_decision_events(db, current_user.id, decision_id, analysis, records, payload.scenario)
    db.commit()
    return decision_dict(decision)


@app.post("/api/decisions/{decision_id}/replay", status_code=201)
def replay_decision(
    decision_id: str,
    payload: ReplayInput,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    parent = _get_user_decision(db, decision_id, current_user.id)
    root_id = parent.root_decision_id or parent.id
    max_version = db.scalar(
        select(func.max(Decision.version)).where(
            Decision.user_id == current_user.id,
            Decision.root_decision_id == root_id,
        )
    )
    next_version = int(max_version or parent.version or 1) + 1

    next_inputs = {
        **parent.inputs,
        "evidence": [item.model_dump() for item in payload.evidence],
    }
    active_policies = current_policies(db, current_user.id)
    analysis = analyze(next_inputs, active_policies)
    replay_summary = compare_decisions(parent.inputs, parent.analysis, next_inputs, analysis)
    replay_summary["parent_version"] = parent.version
    replay_summary["new_version"] = next_version
    if payload.note.strip():
        replay_summary["note"] = payload.note.strip()

    new_decision_id = new_id()
    records = []
    for row in next_inputs["evidence"]:
        record = Evidence(id=new_id(), decision_id=new_decision_id, **row)
        db.add(record)
        records.append({"id": record.id, **row})

    trace, trace_hash = create_trace(
        new_decision_id,
        next_inputs,
        analysis,
        records,
        active_policies,
        version=next_version,
        parent_decision_id=parent.id,
        replay_summary=replay_summary,
    )
    replayed = Decision(
        id=new_decision_id,
        user_id=current_user.id,
        parent_decision_id=parent.id,
        root_decision_id=root_id,
        version=next_version,
        outcome=analysis["outcome"],
        confidence=analysis["confidence"],
        explanation=analysis["explanation"],
        inputs=next_inputs,
        analysis=analysis,
        trace=trace,
        trace_hash=trace_hash,
        replay_summary=replay_summary,
    )
    db.add(replayed)
    _record_decision_events(
        db,
        current_user.id,
        new_decision_id,
        analysis,
        records,
        next_inputs.get("scenario"),
        is_replay=True,
    )
    db.commit()
    return decision_dict(replayed)


@app.get("/api/decisions/{decision_id}/replays")
def list_replays(decision_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    target = _get_user_decision(db, decision_id, current_user.id)
    root_id = target.root_decision_id or target.id
    rows = db.scalars(
        select(Decision)
        .where(Decision.user_id == current_user.id, Decision.root_decision_id == root_id)
        .order_by(Decision.version.asc(), Decision.created_at.asc())
    ).all()
    if not rows:
        return [decision_dict(target)]
    return [decision_dict(row) for row in rows]


@app.get("/api/decisions")
def list_decisions(
    db: Session = Depends(get_db),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
):
    rows = db.scalars(
        select(Decision)
        .where(Decision.user_id == current_user.id)
        .order_by(Decision.created_at.desc())
        .limit(limit)
    ).all()
    return [decision_dict(row) for row in rows]


@app.get("/api/decisions/{decision_id}")
def get_decision(decision_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return decision_dict(_get_user_decision(db, decision_id, current_user.id))


@app.get("/api/decisions/{decision_id}/trace")
def get_trace(decision_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    item = _get_user_decision(db, decision_id, current_user.id)
    return {"trace": item.trace, "trace_hash": item.trace_hash}


@app.get("/api/evidence")
def list_evidence(
    decision_id: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = (
        select(Evidence)
        .join(Decision, Evidence.decision_id == Decision.id)
        .where(Decision.user_id == current_user.id)
        .order_by(Evidence.created_at.desc())
    )
    if decision_id:
        _get_user_decision(db, decision_id, current_user.id)
        query = query.where(Evidence.decision_id == decision_id)
    return [{"id": row.id, "decision_id": row.decision_id, **evidence_dict(row)} for row in db.scalars(query).all()]


@app.get("/api/audit-events")
def list_audit_events(
    decision_id: str | None = None,
    limit: int = Query(default=200, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if decision_id:
        _get_user_decision(db, decision_id, current_user.id)
        query = (
            select(AuditEvent)
            .where(AuditEvent.user_id == current_user.id, AuditEvent.decision_id == decision_id)
            .order_by(AuditEvent.created_at.asc())
        )
    else:
        query = (
            select(AuditEvent)
            .where(AuditEvent.user_id == current_user.id)
            .order_by(AuditEvent.created_at.desc())
            .limit(limit)
        )
    return [
        {
            "id": row.id,
            "decision_id": row.decision_id,
            "record_id": row.record_id,
            "event_type": row.event_type,
            "description": row.description,
            "details": row.details,
            "created_at": row.created_at.isoformat(),
        }
        for row in db.scalars(query).all()
    ]


@app.get("/api/feedback")
def list_feedback(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rows = db.scalars(
        select(Feedback)
        .join(Decision, Feedback.decision_id == Decision.id)
        .where(Decision.user_id == current_user.id)
        .order_by(Feedback.created_at.desc())
    ).all()
    return [
        {
            "id": row.id,
            "decision_id": row.decision_id,
            "actual_outcome": row.actual_outcome,
            "predicted_outcome": row.decision.outcome,
            "matches_prediction": row.matches_prediction,
            "factors": row.factors,
            "note": row.note,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]


@app.post("/api/decisions/{decision_id}/feedback", status_code=201)
def submit_feedback(
    decision_id: str,
    payload: FeedbackInput,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    decision = _get_user_decision(db, decision_id, current_user.id)
    if decision.feedback:
        raise HTTPException(409, "Outcome feedback has already been submitted for this decision.")
    matches = decision.outcome == payload.actual_outcome
    factors = []
    if not matches:
        if decision.analysis["missing_information"]:
            factors.append("missing_evidence")
        if decision.analysis["conflicts"]:
            factors.append("contradictory_evidence")
        if decision.analysis["unverified_evidence"]:
            factors.append("invalid_source_reliability_assumption")
        if decision.analysis.get("stale_evidence"):
            factors.append("stale_evidence")
        if decision.analysis["policy_rules"]:
            factors.append("policy_mismatch")
        factors.append("prediction_error")
    else:
        factors.append("inconclusive_attribution")
    record = Feedback(
        id=new_id(),
        decision_id=decision_id,
        actual_outcome=payload.actual_outcome,
        matches_prediction=matches,
        factors=factors,
        note=payload.note,
    )
    db.add(record)
    event(
        db,
        current_user.id,
        decision_id,
        "outcome_submitted",
        "Observed outcome recorded; original trace retained.",
        {"actual_outcome": payload.actual_outcome, "matches_prediction": matches, "possible_factors": factors},
    )
    db.commit()
    return {
        "id": record.id,
        "decision_id": decision_id,
        "predicted_outcome": decision.outcome,
        "actual_outcome": payload.actual_outcome,
        "matches_prediction": matches,
        "possible_factors": factors,
        "attribution_note": "Possible contributing factors only; this attribution does not establish a proven root cause.",
    }


@app.get("/api/policies")
def get_policies(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    policies = current_policies(db, current_user.id)
    return {"version": f"configurable-{policies['version']}", "policies": {k: v for k, v in policies.items() if k != "version"}}


@app.put("/api/policies")
def update_policies(payload: PolicyUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    values = payload.model_dump(exclude={"note"})
    record = db.scalar(select(PolicySetting).where(PolicySetting.user_id == current_user.id))
    if record is None:
        record = PolicySetting(user_id=current_user.id, version=2, **values)
        db.add(record)
        next_version = 2
    else:
        next_version = int(record.version or 1) + 1
        for key, value in values.items():
            setattr(record, key, value)
        record.version = next_version
        record.updated_at = datetime.now(timezone.utc)

    db.add(
        PolicyHistory(
            user_id=current_user.id,
            version=next_version,
            policies=values,
            changed_by_email=current_user.email,
            note=payload.note.strip(),
        )
    )
    event(
        db,
        current_user.id,
        None,
        "policy_updated",
        f"Policy thresholds updated to v{next_version}.",
        {"version": next_version, **values},
        record_id=f"policy:v{next_version}",
    )
    db.commit()
    return {"version": f"configurable-{next_version}", "policies": values}


@app.get("/api/policies/history")
def policy_history(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rows = db.scalars(
        select(PolicyHistory)
        .where(PolicyHistory.user_id == current_user.id)
        .order_by(PolicyHistory.version.desc(), PolicyHistory.created_at.desc())
    ).all()
    return [
        {
            "id": row.id,
            "version": row.version,
            "policies": row.policies,
            "changed_by_email": row.changed_by_email,
            "note": row.note,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]


@app.get("/api/evaluation")
def evaluation(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    decisions = db.scalars(select(Decision).where(Decision.user_id == current_user.id)).all()
    feedback_metrics = evaluate_feedback_records(decisions)
    counts = Counter(row.outcome for row in decisions)
    return {
        "total_decisions": len(decisions),
        "decision_counts": {key: counts.get(key, 0) for key in ("APPROVE", "REVIEW", "REJECT")},
        "average_confidence": round(sum(row.confidence for row in decisions) / len(decisions), 3) if decisions else None,
        "unresolved_conflicts": sum(len(row.analysis["conflicts"]) for row in decisions),
        "awaiting_feedback": len(decisions) - feedback_metrics["evaluated_records"],
        "evaluated_records": feedback_metrics["evaluated_records"],
        "accuracy": feedback_metrics["accuracy"],
        "feedback_metrics": feedback_metrics,
        "confidence_distribution": [
            {"range": "0–49%", "count": sum(row.confidence < 0.5 for row in decisions)},
            {"range": "50–69%", "count": sum(0.5 <= row.confidence < 0.7 for row in decisions)},
            {"range": "70–84%", "count": sum(0.7 <= row.confidence < 0.85 for row in decisions)},
            {"range": "85–100%", "count": sum(row.confidence >= 0.85 for row in decisions)},
        ],
    }


@app.get("/api/evaluation/benchmark")
def evaluation_benchmark(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return evaluate_dataset(policies=current_policies(db, current_user.id))


@app.get("/api/evaluation/report")
def evaluation_report(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    decisions = db.scalars(select(Decision).where(Decision.user_id == current_user.id)).all()
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "generated_for": current_user.email,
        "benchmark": evaluate_dataset(policies=current_policies(db, current_user.id)),
        "workspace_feedback": evaluate_feedback_records(decisions),
    }
    return JSONResponse(
        content=report,
        headers={"Content-Disposition": 'attachment; filename="trustchain-evaluation-report.json"'},
    )


@app.get("/api/datasets/synthetic")
def synthetic_dataset(_: User = Depends(get_current_user)):
    return load_synthetic_dataset()


@app.post("/api/evaluation/calibrate", status_code=201)
def record_calibration(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rows = db.scalars(select(Decision).where(Decision.user_id == current_user.id)).all()
    evaluated = [row for row in rows if row.feedback is not None]
    run = CalibrationRun(
        user_id=current_user.id,
        evaluated_records=len(evaluated),
        accuracy=sum(row.feedback.matches_prediction for row in evaluated) / len(evaluated) if evaluated else None,
        mean_confidence=sum(row.confidence for row in evaluated) / len(evaluated) if evaluated else None,
    )
    db.add(run)
    db.commit()
    event(
        db,
        current_user.id,
        evaluated[0].id if evaluated else None,
        "calibration_run_recorded",
        "Calibration summary recorded.",
        {"evaluated_records": len(evaluated)},
        record_id=f"calibration:{run.id}",
    )
    db.commit()
    return {
        "id": run.id,
        "evaluated_records": run.evaluated_records,
        "accuracy": run.accuracy,
        "mean_confidence": run.mean_confidence,
        "created_at": run.created_at.isoformat(),
    }


@app.get("/api/evaluation/calibrations")
def calibration_history(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rows = db.scalars(
        select(CalibrationRun)
        .where(CalibrationRun.user_id == current_user.id)
        .order_by(CalibrationRun.created_at.desc())
    ).all()
    return [
        {
            "id": row.id,
            "evaluated_records": row.evaluated_records,
            "accuracy": row.accuracy,
            "mean_confidence": row.mean_confidence,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]


@app.get("/api/graph")
def evidence_graph(
    decision_id: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = select(Decision).where(Decision.user_id == current_user.id).order_by(Decision.created_at.desc())
    if decision_id:
        _get_user_decision(db, decision_id, current_user.id)
        query = query.where(Decision.id == decision_id)
    decisions = db.scalars(query).all()
    nodes, edges = [], []
    for decision in decisions:
        decision_node = f"decision:{decision.id}"
        nodes.append({
            "id": decision_node,
            "type": "decision",
            "label": f"{decision.outcome} (v{decision.version})",
            "data": {"decision_id": decision.id, "version": decision.version, "confidence": decision.confidence},
        })
        evidence_rows = db.scalars(select(Evidence).where(Evidence.decision_id == decision.id)).all()
        claim_nodes: dict[str, str] = {}
        source_nodes_by_claim: dict[str, list[str]] = {}
        for evidence in evidence_rows:
            evidence_node = f"evidence:{evidence.id}"
            nodes.append({"id": evidence_node, "type": "source", "label": evidence.source, "data": evidence_dict(evidence)})
            claim_key = evidence.claim.strip().lower()
            claim_node = claim_nodes.get(claim_key)
            if claim_node is None:
                claim_node = f"claim:{decision.id}:{len(claim_nodes)}"
                claim_nodes[claim_key] = claim_node
                nodes.append({"id": claim_node, "type": "claim", "label": evidence.claim, "data": {"values": []}})
            claim_record = next(node for node in nodes if node["id"] == claim_node)
            if evidence.value not in claim_record["data"]["values"]:
                claim_record["data"]["values"].append(evidence.value)
            source_nodes_by_claim.setdefault(claim_key, []).append(evidence_node)
            edges.append({"id": f"supports:{evidence.id}", "source": evidence_node, "target": claim_node, "label": "Supports"})
        for index, conflict in enumerate(decision.analysis["conflicts"]):
            conflict_id = f"conflict:{decision.id}:{index}"
            nodes.append({"id": conflict_id, "type": "conflict", "label": conflict["claim"], "data": conflict})
            edges.append({"id": f"conflict-edge:{decision.id}:{index}", "source": conflict_id, "target": decision_node, "label": "Used by"})
            for source_node in source_nodes_by_claim.get(conflict["claim"].strip().lower(), []):
                edges.append({"id": f"contradicts:{conflict_id}:{source_node}", "source": source_node, "target": conflict_id, "label": "Contradicts"})
        policy_id = f"policy:{decision.id}"
        nodes.append({"id": policy_id, "type": "policy", "label": "Policy checks", "data": {"rules": decision.analysis["policy_rules"]}})
        edges.append({"id": f"governed:{decision.id}", "source": policy_id, "target": decision_node, "label": "Governed by"})
        for claim_node in claim_nodes.values():
            edges.append({"id": f"used:{claim_node}", "source": claim_node, "target": decision_node, "label": "Used by"})
    return {"nodes": nodes, "edges": edges}
