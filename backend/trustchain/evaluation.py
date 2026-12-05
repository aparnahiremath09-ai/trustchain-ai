from datetime import datetime, timezone
import json
from pathlib import Path

from .engine import DEFAULT_POLICIES, analyze

DATASET_PATH = Path(__file__).resolve().parent / "datasets" / "synthetic_eval.json"
OUTCOMES = ("APPROVE", "REVIEW", "REJECT")


def load_synthetic_dataset() -> dict:
    return json.loads(DATASET_PATH.read_text(encoding="utf-8"))


def _safe_div(num: float, den: float) -> float:
    return round(num / den, 4) if den > 0 else 0.0


def evaluate_dataset(dataset: dict | None = None, policies: dict | None = None) -> dict:
    payload = dataset or load_synthetic_dataset()
    policy = {**DEFAULT_POLICIES, **(policies or {})}
    ref_raw = payload.get("reference_time")
    reference_time = (
        datetime.fromisoformat(ref_raw.replace("Z", "+00:00"))
        if isinstance(ref_raw, str) and ref_raw
        else datetime.now(timezone.utc)
    )

    cases = payload["cases"]
    confusion = {expected: {predicted: 0 for predicted in OUTCOMES} for expected in OUTCOMES}
    conflict_tp = conflict_fp = conflict_fn = conflict_tn = 0
    results: list[dict] = []

    band_defs = [
        ("0–49%", 0.0, 0.5),
        ("50–69%", 0.5, 0.7),
        ("70–84%", 0.7, 0.85),
        ("85–100%", 0.85, 1.01),
    ]
    band_buckets = {name: [] for name, _, _ in band_defs}

    for case in cases:
        analysis = analyze(case["input"], policy, reference_time=reference_time)
        expected_outcome = case["expected_outcome"]
        predicted_outcome = analysis["outcome"]
        expected_conflict = bool(case["expected_has_conflict"])
        predicted_conflict = len(analysis["conflicts"]) > 0

        confusion[expected_outcome][predicted_outcome] += 1

        if expected_conflict and predicted_conflict:
            conflict_tp += 1
        elif not expected_conflict and predicted_conflict:
            conflict_fp += 1
        elif expected_conflict and not predicted_conflict:
            conflict_fn += 1
        else:
            conflict_tn += 1

        matched = expected_outcome == predicted_outcome
        conf = analysis["confidence"]
        for name, low, high in band_defs:
            if low <= conf < high:
                band_buckets[name].append((conf, matched))
                break

        results.append({
            "id": case["id"],
            "label": case["label"],
            "expected_outcome": expected_outcome,
            "predicted_outcome": predicted_outcome,
            "matched": matched,
            "expected_has_conflict": expected_conflict,
            "predicted_has_conflict": predicted_conflict,
            "confidence": conf,
            "reason_codes": analysis["reason_codes"],
        })

    total = len(cases)
    correct = sum(1 for row in results if row["matched"])
    accuracy = _safe_div(correct, total)

    per_class = {}
    f1_scores = []
    for cls in OUTCOMES:
        tp = confusion[cls][cls]
        fp = sum(confusion[other][cls] for other in OUTCOMES if other != cls)
        fn = sum(confusion[cls][other] for other in OUTCOMES if other != cls)
        precision = _safe_div(tp, tp + fp)
        recall = _safe_div(tp, tp + fn)
        f1 = _safe_div(2 * precision * recall, precision + recall) if (precision + recall) > 0 else 0.0
        f1_scores.append(f1)
        per_class[cls] = {
            "support": tp + fn,
            "tp": tp,
            "fp": fp,
            "fn": fn,
            "precision": precision,
            "recall": recall,
            "f1": f1,
        }

    conflict_precision = _safe_div(conflict_tp, conflict_tp + conflict_fp)
    conflict_recall = _safe_div(conflict_tp, conflict_tp + conflict_fn)
    conflict_f1 = (
        _safe_div(2 * conflict_precision * conflict_recall, conflict_precision + conflict_recall)
        if (conflict_precision + conflict_recall) > 0
        else 0.0
    )

    matched_confs = [row["confidence"] for row in results if row["matched"]]
    mismatched_confs = [row["confidence"] for row in results if not row["matched"]]

    confidence_vs_outcome = []
    for name, _, _ in band_defs:
        items = band_buckets[name]
        confidence_vs_outcome.append({
            "range": name,
            "count": len(items),
            "mean_heuristic_confidence": round(sum(c for c, _ in items) / len(items), 3) if items else None,
            "empirical_match_rate": round(sum(1 for _, m in items if m) / len(items), 3) if items else None,
        })

    return {
        "dataset_version": payload.get("dataset_version", "1.1"),
        "is_synthetic": True,
        "synthetic_disclaimer": "Synthetic benchmark cases designed to verify deterministic rule coverage and edge cases; does not establish real-world lending performance.",
        "reference_time": reference_time.isoformat(),
        "total_cases": total,
        "correct_predictions": correct,
        "accuracy": accuracy,
        "macro_f1": round(sum(f1_scores) / len(f1_scores), 4),
        "per_class": per_class,
        "confusion_matrix": confusion,
        "conflict_detection": {
            "tp": conflict_tp,
            "fp": conflict_fp,
            "fn": conflict_fn,
            "tn": conflict_tn,
            "precision": conflict_precision,
            "recall": conflict_recall,
            "f1": conflict_f1,
        },
        "confidence_comparison": {
            "not_calibrated_probability": True,
            "note": "Heuristic confidence scores reflect evidence completeness and consistency only; they are not calibrated probabilities.",
            "mean_confidence_matched": round(sum(matched_confs) / len(matched_confs), 3) if matched_confs else None,
            "mean_confidence_mismatched": round(sum(mismatched_confs) / len(mismatched_confs), 3) if mismatched_confs else None,
            "by_band": confidence_vs_outcome,
        },
        "cases": results,
    }


def evaluate_feedback_records(decisions: list) -> dict:
    """Compute precision/recall/F1, conflict counts, and confidence comparison from user feedback records."""
    evaluated = [row for row in decisions if row.feedback is not None]
    confusion = {expected: {predicted: 0 for predicted in OUTCOMES} for expected in OUTCOMES}
    for row in evaluated:
        expected = row.feedback.actual_outcome
        predicted = row.outcome
        if expected in confusion and predicted in confusion[expected]:
            confusion[expected][predicted] += 1

    per_class = {}
    for cls in OUTCOMES:
        tp = confusion[cls][cls]
        fp = sum(confusion[other][cls] for other in OUTCOMES if other != cls)
        fn = sum(confusion[cls][other] for other in OUTCOMES if other != cls)
        precision = _safe_div(tp, tp + fp)
        recall = _safe_div(tp, tp + fn)
        f1 = _safe_div(2 * precision * recall, precision + recall) if (precision + recall) > 0 else 0.0
        per_class[cls] = {"support": tp + fn, "tp": tp, "fp": fp, "fn": fn, "precision": precision, "recall": recall, "f1": f1}

    matched_confs = [row.confidence for row in evaluated if row.feedback.matches_prediction]
    mismatched_confs = [row.confidence for row in evaluated if not row.feedback.matches_prediction]

    return {
        "evaluated_records": len(evaluated),
        "accuracy": round(sum(row.feedback.matches_prediction for row in evaluated) / len(evaluated), 3) if evaluated else None,
        "per_class": per_class,
        "confusion_matrix": confusion,
        "mean_confidence_matched": round(sum(matched_confs) / len(matched_confs), 3) if matched_confs else None,
        "mean_confidence_mismatched": round(sum(mismatched_confs) / len(mismatched_confs), 3) if mismatched_confs else None,
    }
