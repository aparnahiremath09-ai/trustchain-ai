"""Deterministic loan-risk decision engine, replay differ, and trace builder."""

from datetime import datetime, timezone
import hashlib
import json
import uuid


DEFAULT_POLICIES = {
    "minimum_income": 1800,
    "maximum_debt_to_income": 0.45,
    "minimum_employment_months": 6,
    "reject_on_poor_payment_history": True,
    "max_evidence_age_days": 90,
}

TRACE_INTEGRITY_NOTE = (
    "The SHA-256 fingerprint detects accidental modification when compared against a trusted copy. "
    "It does not authenticate the producer or make stored records tamper-proof."
)


def _parse_observed_at(raw: str | None) -> datetime | None:
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    normalized = cleaned.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=timezone.utc)


def _detect_conflicts(evidence: list[dict]) -> list[dict]:
    """Group claims case-insensitively and flag any claim with disagreeing values."""
    claims_by_key: dict[str, dict] = {}
    for item in evidence:
        claim_raw = item["claim"].strip()
        claim_key = claim_raw.lower()
        value_raw = item["value"].strip()
        bucket = claims_by_key.setdefault(claim_key, {"label": claim_raw, "values": set(), "sources": []})
        bucket["values"].add(value_raw.lower())
        bucket["sources"].append({
            "source": item["source"].strip(),
            "value": value_raw,
            "verification": item["verification"],
        })

    conflicts: list[dict] = []
    for claim_key, bucket in claims_by_key.items():
        if len(bucket["values"]) <= 1:
            continue
        source_summary = ", ".join(f"{entry['source']}='{entry['value']}'" for entry in bucket["sources"])
        conflicts.append({
            "claim": claim_key,
            "values": sorted(bucket["values"]),
            "sources": bucket["sources"],
            "status": "unresolved",
            "explanation": f"Conflicting '{bucket['label']}' claims across sources ({source_summary}).",
        })
    return conflicts


def _detect_missing_info(payload: dict, evidence: list[dict]) -> tuple[list[str], list[dict]]:
    """Identify missing critical signals without treating unknown history as negative evidence."""
    missing: list[str] = []
    details: list[dict] = []

    if payload["payment_history"] == "unknown":
        missing.append("payment_history")
        details.append({
            "item": "payment_history",
            "explanation": "Payment history is marked unknown, preventing automated credit-behavior verification.",
        })

    has_identity = any(item["claim"].strip().lower() in {"identity", "identity verified"} for item in evidence)
    if not has_identity:
        missing.append("identity_verification")
        details.append({
            "item": "identity_verification",
            "explanation": "No identity verification claim was registered in the evidence ledger.",
        })

    return missing, details


def _classify_evidence_freshness(evidence: list[dict], max_age_days: int, now: datetime) -> dict:
    """Evaluate verification status and observed_at timestamp age against max_age_days."""
    unverified: list[str] = []
    unverified_details: list[dict] = []
    stale: list[str] = []
    stale_details: list[dict] = []
    effective_verifications: list[str] = []

    for item in evidence:
        verification = item["verification"]
        observed_dt = _parse_observed_at(item.get("observed_at"))
        age_days = (now - observed_dt).days if observed_dt is not None else None
        expired_by_age = age_days is not None and age_days > max_age_days

        if verification == "stale" or expired_by_age:
            effective_verifications.append("stale")
            stale.append(item["claim"])
            reason = (
                f"Observed {age_days} days ago, exceeding the {max_age_days}-day freshness policy."
                if expired_by_age
                else "Evidence record is explicitly marked stale."
            )
            stale_details.append({
                "claim": item["claim"],
                "source": item["source"],
                "observed_at": item.get("observed_at"),
                "age_days": age_days,
                "max_age_days": max_age_days,
                "reason": "expired_timestamp" if expired_by_age else "marked_stale",
                "explanation": reason,
            })
        elif verification == "unverified":
            effective_verifications.append("unverified")
            unverified.append(item["claim"])
            unverified_details.append({
                "claim": item["claim"],
                "source": item["source"],
                "explanation": f"Claim '{item['claim']}' from '{item['source']}' has not been verified.",
            })
        else:
            effective_verifications.append("verified")

    return {
        "unverified": unverified,
        "unverified_details": unverified_details,
        "stale": stale,
        "stale_details": stale_details,
        "effective_verifications": effective_verifications,
    }


def _evaluate_policy_rules(payload: dict, policy: dict, dti: float) -> tuple[list[str], list[str], list[dict]]:
    """Apply configured thresholds and return reason codes, human rule summaries, and structured details."""
    reasons: list[str] = []
    rules: list[str] = []
    triggered: list[dict] = []

    def record(code: str, rule_text: str, actual: object, threshold: object, effect: str, explanation: str) -> None:
        reasons.append(code)
        rules.append(rule_text)
        triggered.append({
            "code": code,
            "rule": rule_text,
            "actual": actual,
            "threshold": threshold,
            "effect": effect,
            "explanation": explanation,
        })

    if payload["monthly_income"] < policy["minimum_income"]:
        record(
            "income_below_policy_minimum",
            "Income is below the configured minimum.",
            round(payload["monthly_income"], 2),
            policy["minimum_income"],
            "REJECT",
            f"Monthly income ${payload['monthly_income']:.0f} is below the minimum ${policy['minimum_income']:.0f}.",
        )

    if dti > policy["maximum_debt_to_income"]:
        record(
            "debt_to_income_above_limit",
            "Debt-to-income ratio exceeds the configured limit.",
            round(dti, 3),
            policy["maximum_debt_to_income"],
            "REJECT",
            f"Debt-to-income ratio {dti:.1%} exceeds the {policy['maximum_debt_to_income']:.0%} policy limit.",
        )

    if payload["employment_months"] < policy["minimum_employment_months"]:
        record(
            "employment_duration_below_minimum",
            "Employment duration is below the configured minimum.",
            payload["employment_months"],
            policy["minimum_employment_months"],
            "REVIEW",
            f"Employment duration ({payload['employment_months']} mo) is below the {policy['minimum_employment_months']}-month minimum.",
        )

    if payload["payment_history"] == "poor":
        if policy["reject_on_poor_payment_history"]:
            record(
                "poor_payment_history",
                "Payment history violates the configured policy.",
                "poor",
                "reject_on_poor_payment_history=true",
                "REJECT",
                "Poor payment history triggers automatic rejection under the active policy.",
            )
        else:
            record(
                "poor_payment_history_review",
                "Poor payment history requires human review under the current policy.",
                "poor",
                "reject_on_poor_payment_history=false",
                "REVIEW",
                "Poor payment history escalates to human review under the active policy.",
            )
    elif payload["payment_history"] == "mixed":
        record(
            "mixed_payment_history_review",
            "Mixed payment history requires human review.",
            "mixed",
            "good",
            "REVIEW",
            "Mixed payment history requires human review before approval.",
        )

    return reasons, rules, triggered


def _compute_heuristic_confidence(
    evidence: list[dict],
    effective_verifications: list[str],
    conflict_count: int,
    missing_count: int,
    unverified_count: int,
    stale_count: int,
) -> float:
    """Compute a transparent rule-based heuristic score (not a calibrated probability)."""
    weights = {"verified": 1.0, "unverified": 0.65, "stale": 0.4}
    quality_sum = sum(
        item["reliability"] * weights.get(eff, 0.4)
        for item, eff in zip(evidence, effective_verifications)
    )
    mean_quality = quality_sum / max(len(evidence), 1)
    raw = (
        0.62
        + mean_quality * 0.28
        - conflict_count * 0.14
        - missing_count * 0.06
        - unverified_count * 0.04
        - stale_count * 0.06
    )
    return round(max(0.35, min(0.95, raw)), 3)


def analyze(payload: dict, policies: dict | None = None, reference_time: datetime | None = None) -> dict:
    """Run deterministic policy, conflict, freshness, and confidence evaluation for an applicant profile."""
    policy = {**DEFAULT_POLICIES, **(policies or {})}
    now = reference_time or datetime.now(timezone.utc)
    max_age_days = int(policy.get("max_evidence_age_days", 90))
    evidence = payload["evidence"]

    conflicts = _detect_conflicts(evidence)
    missing, missing_details = _detect_missing_info(payload, evidence)
    freshness = _classify_evidence_freshness(evidence, max_age_days, now)

    dti = payload["monthly_debt"] / payload["monthly_income"]
    reasons, rules, triggered_rules = _evaluate_policy_rules(payload, policy, dti)

    confidence = _compute_heuristic_confidence(
        evidence,
        freshness["effective_verifications"],
        len(conflicts),
        len(missing),
        len(freshness["unverified"]),
        len(freshness["stale"]),
    )

    reject_rules = [rule for rule in triggered_rules if rule["effect"] == "REJECT"]
    review_rules = [rule for rule in triggered_rules if rule["effect"] == "REVIEW"]

    if reject_rules:
        outcome = "REJECT"
    elif conflicts or missing or freshness["unverified"] or freshness["stale"] or review_rules:
        outcome = "REVIEW"
    else:
        outcome = "APPROVE"

    if outcome == "APPROVE":
        reasons.append("policy_checks_passed")
    elif outcome == "REVIEW":
        reasons.append("manual_review_required")
    if freshness["stale"]:
        reasons.append("stale_evidence_detected")
    if freshness["unverified"]:
        reasons.append("unverified_evidence_detected")
    if conflicts:
        reasons.append("conflicting_evidence_detected")
    if missing:
        reasons.append("missing_critical_information")

    completeness = round(max(0, 1 - len(missing) / 2), 2)
    negative_evidence = (
        [f"payment_history:{payload['payment_history']}"]
        if payload["payment_history"] in {"mixed", "poor"}
        else []
    )

    factors: list[str] = [item["explanation"] for item in conflicts]
    factors.extend(item["explanation"] for item in missing_details)
    factors.extend(item["explanation"] for item in freshness["unverified_details"])
    factors.extend(
        f"Stale '{item['claim']}' evidence ({item['source']}): {item['explanation']}"
        for item in freshness["stale_details"]
    )
    if negative_evidence:
        factors.append(f"Negative payment-history signal ({payload['payment_history']}) is present.")
    if not factors:
        factors.append("No material uncertainty flags were detected.")

    if outcome == "REJECT":
        primary_cause = "; ".join(rule["explanation"] for rule in reject_rules)
        explanation = f"Rejected by policy: {primary_cause}"
    elif outcome == "REVIEW":
        review_drivers: list[str] = []
        if conflicts:
            review_drivers.append(f"{len(conflicts)} evidence conflict(s)")
        if missing:
            review_drivers.append(f"{len(missing)} missing critical item(s)")
        if freshness["unverified"]:
            review_drivers.append(f"{len(freshness['unverified'])} unverified claim(s)")
        if freshness["stale"]:
            review_drivers.append(f"{len(freshness['stale'])} stale record(s)")
        if review_rules:
            review_drivers.append("; ".join(rule["explanation"] for rule in review_rules))
        explanation = f"Human review required due to {', '.join(review_drivers)}."
    else:
        explanation = (
            f"Approved: all policy thresholds met (income ${payload['monthly_income']:.0f} >= "
            f"${policy['minimum_income']:.0f}, DTI {dti:.1%} <= {policy['maximum_debt_to_income']:.0%}) "
            "with verified, fresh, and consistent evidence."
        )

    return {
        "outcome": outcome,
        "confidence": confidence,
        "explanation": explanation,
        "evidence_completeness": completeness,
        "conflicts": conflicts,
        "missing_information": missing,
        "missing_details": missing_details,
        "negative_evidence": negative_evidence,
        "unverified_evidence": freshness["unverified"],
        "unverified_details": freshness["unverified_details"],
        "stale_evidence": freshness["stale"],
        "stale_details": freshness["stale_details"],
        "policy_rules": rules,
        "triggered_rules": triggered_rules,
        "reason_codes": reasons,
        "uncertainty_factors": factors,
        "debt_to_income": round(dti, 3),
        "freshness_policy_days": max_age_days,
    }


def _evidence_key(item: dict) -> tuple[str, str]:
    return (item["claim"].strip().lower(), item["source"].strip().lower())


def compare_decisions(previous_inputs: dict, previous_analysis: dict, next_inputs: dict, next_analysis: dict) -> dict:
    """Compute a structured diff between an earlier decision version and a replayed decision."""
    prev_map: dict[tuple[str, str], list[dict]] = {}
    for item in previous_inputs.get("evidence", []):
        prev_map.setdefault(_evidence_key(item), []).append(item)

    next_map: dict[tuple[str, str], list[dict]] = {}
    for item in next_inputs.get("evidence", []):
        next_map.setdefault(_evidence_key(item), []).append(item)

    added: list[dict] = []
    removed: list[dict] = []
    modified: list[dict] = []

    for key in sorted(set(prev_map.keys()) | set(next_map.keys())):
        old_list = prev_map.get(key, [])
        new_list = next_map.get(key, [])
        paired = min(len(old_list), len(new_list))
        for idx in range(paired):
            old_item = old_list[idx]
            new_item = new_list[idx]
            changed_fields = [
                field for field in ("value", "verification", "reliability", "observed_at")
                if old_item.get(field) != new_item.get(field)
            ]
            if changed_fields:
                modified.append({
                    "claim": new_item["claim"],
                    "source": new_item["source"],
                    "changed_fields": changed_fields,
                    "previous": old_item,
                    "current": new_item,
                })
        added.extend(new_list[paired:])
        removed.extend(old_list[paired:])

    old_conflicts = {c["claim"] for c in previous_analysis.get("conflicts", [])}
    new_conflicts = {c["claim"] for c in next_analysis.get("conflicts", [])}

    resolved_conflicts = sorted(old_conflicts - new_conflicts)
    introduced_conflicts = sorted(new_conflicts - old_conflicts)
    persisting_conflicts = sorted(old_conflicts & new_conflicts)

    old_outcome = previous_analysis["outcome"]
    new_outcome = next_analysis["outcome"]
    outcome_changed = old_outcome != new_outcome
    confidence_delta = round(next_analysis["confidence"] - previous_analysis["confidence"], 3)

    reasons: list[str] = []
    if added:
        reasons.append(
            f"Added {len(added)} new evidence item(s): {', '.join(f'{i['claim']} ({i['source']})' for i in added)}."
        )
    if removed:
        reasons.append(
            f"Removed {len(removed)} evidence item(s): {', '.join(f'{i['claim']} ({i['source']})' for i in removed)}."
        )
    if modified:
        reasons.append(
            f"Updated {len(modified)} existing evidence item(s): {', '.join(f'{m['claim']} ({m['source']})' for m in modified)}."
        )
    if not (added or removed or modified):
        reasons.append("Evidence ledger remained identical to the prior version.")

    if resolved_conflicts:
        reasons.append(f"Resolved conflict(s) on: {', '.join(resolved_conflicts)}.")
    if introduced_conflicts:
        reasons.append(f"New conflict(s) detected on: {', '.join(introduced_conflicts)}.")
    if persisting_conflicts:
        reasons.append(f"Conflict(s) remain unresolved on: {', '.join(persisting_conflicts)}.")

    old_missing = set(previous_analysis.get("missing_information", []))
    new_missing = set(next_analysis.get("missing_information", []))
    if old_missing - new_missing:
        reasons.append(f"Supplied previously missing item(s): {', '.join(sorted(old_missing - new_missing))}.")
    if new_missing - old_missing:
        reasons.append(f"Newly missing item(s): {', '.join(sorted(new_missing - old_missing))}.")

    summary = (
        f"Recommendation changed from {old_outcome} to {new_outcome}. {next_analysis['explanation']}"
        if outcome_changed
        else f"Recommendation stayed {new_outcome}. {next_analysis['explanation']}"
    )

    return {
        "outcome_changed": outcome_changed,
        "old_outcome": old_outcome,
        "new_outcome": new_outcome,
        "old_confidence": previous_analysis["confidence"],
        "new_confidence": next_analysis["confidence"],
        "confidence_delta": confidence_delta,
        "evidence_changes": {
            "added": added,
            "removed": removed,
            "modified": modified,
        },
        "conflicts_delta": {
            "old_count": len(old_conflicts),
            "new_count": len(new_conflicts),
            "resolved": resolved_conflicts,
            "introduced": introduced_conflicts,
            "persisting": persisting_conflicts,
        },
        "change_reasons": reasons,
        "summary": summary,
    }


def create_trace(
    decision_id: str,
    inputs: dict,
    analysis: dict,
    evidence: list[dict],
    policies: dict,
    *,
    version: int = 1,
    parent_decision_id: str | None = None,
    replay_summary: dict | None = None,
) -> tuple[dict, str]:
    """Create a canonical decision trace dictionary and its SHA-256 integrity fingerprint."""
    trace = {
        "trace_version": "1.1",
        "decision_id": decision_id,
        "version": version,
        "parent_decision_id": parent_decision_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "model_version": "trustchain-heuristic-1.1",
        "policy_version": f"configurable-{policies.get('version', 1)}",
        "integrity_note": TRACE_INTEGRITY_NOTE,
        "inputs": inputs,
        "evidence": evidence,
        "analysis": analysis,
        "policies": policies,
        "replay_summary": replay_summary,
    }
    digest = hashlib.sha256(json.dumps(trace, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return trace, digest


def new_id() -> str:
    return str(uuid.uuid4())
