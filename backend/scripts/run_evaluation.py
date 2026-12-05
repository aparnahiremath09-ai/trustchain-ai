"""Repeatable evaluation runner for the TrustChain AI synthetic benchmark dataset."""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from trustchain.evaluation import evaluate_dataset


def main() -> None:
    report = evaluate_dataset()
    print("TrustChain AI — Synthetic Benchmark Evaluation")
    print("=" * 50)
    print(f"Dataset version : {report['dataset_version']} ({report['total_cases']} cases)")
    print(f"Accuracy        : {report['accuracy']:.2%} ({report['correct_predictions']}/{report['total_cases']})")
    print(f"Macro F1        : {report['macro_f1']:.4f}")
    print("\nPer-class metrics:")
    for cls, stats in report["per_class"].items():
        print(
            f"  {cls:<7} support={stats['support']:<2} TP={stats['tp']:<2} FP={stats['fp']:<2} FN={stats['fn']:<2} "
            f"P={stats['precision']:.2f} R={stats['recall']:.2f} F1={stats['f1']:.2f}"
        )
    cd = report["conflict_detection"]
    print(
        f"\nConflict detection: TP={cd['tp']} FP={cd['fp']} FN={cd['fn']} TN={cd['tn']} "
        f"P={cd['precision']:.2f} R={cd['recall']:.2f} F1={cd['f1']:.2f}"
    )
    print("\nConfidence vs empirical match (heuristic score, NOT calibrated probability):")
    for band in report["confidence_comparison"]["by_band"]:
        print(
            f"  {band['range']:<8} n={band['count']:<2} "
            f"mean_heuristic={band['mean_heuristic_confidence']} empirical_match={band['empirical_match_rate']}"
        )

    out_path = Path(__file__).resolve().parents[1] / "evaluation_report.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nReport written to {out_path}")


if __name__ == "__main__":
    main()
