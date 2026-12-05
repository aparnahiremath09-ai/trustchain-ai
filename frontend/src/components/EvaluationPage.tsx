import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  BadgeCheck,
  BookOpenCheck,
  BriefcaseBusiness,
  CircleHelp,
  Clock3,
  RefreshCw,
} from "lucide-react";
import { api, formatDate, formatPercent } from "../api";
import type { BenchmarkReport, Calibration, Evaluation } from "../types";
import { downloadJsonFile, Metric, OutcomeTag, PageIntro } from "./SharedUI";

interface EvaluationPageProps {
  evaluation: Evaluation | null;
  onUpdated: () => Promise<void>;
  showMessage: (message: string) => void;
}

export function EvaluationPage({ evaluation, onUpdated, showMessage }: EvaluationPageProps) {
  const [calibrations, setCalibrations] = useState<Calibration[]>([]);
  const [benchmark, setBenchmark] = useState<BenchmarkReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [calibrationRows, benchmarkReport] = await Promise.all([api.calibrations(), api.benchmark()]);
      setCalibrations(calibrationRows);
      setBenchmark(benchmarkReport);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load evaluation data.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const calibrate = async () => {
    setBusy(true);
    setError("");
    try {
      await api.calibrate();
      await Promise.all([load(), onUpdated()]);
      showMessage("Calibration snapshot recorded from stored workspace feedback.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Calibration run failed.");
    } finally {
      setBusy(false);
    }
  };

  const downloadReport = async () => {
    try {
      const report = await api.evaluationReport();
      downloadJsonFile(report, "trustchain-evaluation-report.json");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not download report.");
    }
  };

  const downloadDataset = async () => {
    try {
      const dataset = await api.syntheticDataset();
      downloadJsonFile(dataset, "trustchain-synthetic-dataset.json");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not download dataset.");
    }
  };

  return (
    <>
      <PageIntro
        eyebrow="EVALUATION & LIMITATIONS"
        title="Model evaluation"
        description="Review stored feedback agreement, calibration snapshots, and deterministic rule coverage on the synthetic test suite."
        action={
          <div className="audit-actions">
            <button type="button" className="button button-secondary" onClick={() => void downloadDataset()}>
              <ArrowDownToLine size={14} /> Sample dataset
            </button>
            <button type="button" className="button button-secondary" onClick={() => void downloadReport()}>
              <ArrowDownToLine size={14} /> Evaluation report
            </button>
            <button type="button" className="button button-primary" onClick={() => void calibrate()} disabled={busy}>
              <RefreshCw size={15} className={busy ? "spin" : ""} /> Record snapshot
            </button>
          </div>
        }
      />

      {error && (
        <div className="error-banner" role="alert">
          <AlertTriangle size={16} />
          {error}
        </div>
      )}

      <div className="demo-banner">
        <CircleHelp size={16} />
        <span>
          <strong>Synthetic & small-sample notice.</strong> This is a deterministic rule engine, not a trained ML
          model. Small or synthetic feedback datasets cannot establish real-world lending accuracy or calibrated
          probabilities.
        </span>
      </div>

      <div className="metric-grid evaluation-metrics">
        <Metric
          label="Total recorded decisions"
          value={evaluation?.total_decisions ?? "—"}
          icon={<BriefcaseBusiness size={18} />}
          detail="Persisted in your workspace"
          tone="teal"
        />
        <Metric
          label="Feedback records"
          value={evaluation?.evaluated_records ?? "—"}
          icon={<BookOpenCheck size={18} />}
          detail="Observed outcomes submitted"
          tone="neutral"
        />
        <Metric
          label="Prediction agreement"
          value={formatPercent(evaluation?.accuracy ?? null)}
          icon={<BadgeCheck size={18} />}
          detail="Match rate on submitted feedback"
          tone="teal"
        />
        <Metric
          label="Awaiting feedback"
          value={evaluation?.awaiting_feedback ?? "—"}
          icon={<Clock3 size={18} />}
          detail="Decisions without observed outcome"
          tone="amber"
        />
      </div>

      {benchmark && (
        <div className="evaluation-layout">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>Synthetic rule-coverage benchmark</h2>
                <p>
                  {benchmark.correct_predictions}/{benchmark.total_cases} labelled cases · Macro F1{" "}
                  {benchmark.macro_f1.toFixed(2)} · Conflict F1 {benchmark.conflict_detection.f1.toFixed(2)}
                </p>
              </div>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Support</th>
                    <th>TP</th>
                    <th>FP</th>
                    <th>FN</th>
                    <th>Precision</th>
                    <th>Recall</th>
                    <th>F1</th>
                  </tr>
                </thead>
                <tbody>
                  {(["APPROVE", "REVIEW", "REJECT"] as const).map((cls) => {
                    const row = benchmark.per_class[cls];
                    return (
                      <tr key={cls}>
                        <td>
                          <OutcomeTag outcome={cls} />
                        </td>
                        <td>{row.support}</td>
                        <td>{row.tp}</td>
                        <td>{row.fp}</td>
                        <td>{row.fn}</td>
                        <td>{row.precision.toFixed(2)}</td>
                        <td>{row.recall.toFixed(2)}</td>
                        <td>
                          <strong>{row.f1.toFixed(2)}</strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>Heuristic confidence vs match rate</h2>
                <p>{benchmark.confidence_comparison.note}</p>
              </div>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Score band</th>
                    <th>Cases</th>
                    <th>Mean heuristic</th>
                    <th>Match rate</th>
                  </tr>
                </thead>
                <tbody>
                  {benchmark.confidence_comparison.by_band.map((band) => (
                    <tr key={band.range}>
                      <td>{band.range}</td>
                      <td>{band.count}</td>
                      <td>{formatPercent(band.mean_heuristic_confidence)}</td>
                      <td>{formatPercent(band.empirical_match_rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      <div className="evaluation-layout">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Calibration snapshot history</h2>
              <p>Descriptive summaries of submitted workspace feedback</p>
            </div>
          </div>
          {calibrations.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Run</th>
                    <th>Records</th>
                    <th>Agreement</th>
                    <th>Mean heuristic score</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {calibrations.map((item) => (
                    <tr key={item.id}>
                      <td>#{item.id}</td>
                      <td>{item.evaluated_records}</td>
                      <td>{formatPercent(item.accuracy)}</td>
                      <td>{formatPercent(item.mean_confidence)}</td>
                      <td className="muted-cell">{formatDate(item.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-inline">
              No calibration snapshots recorded. Record a snapshot to summarize submitted feedback.
            </div>
          )}
        </section>

        <section className="panel evaluation-notes">
          <div className="panel-heading">
            <div>
              <h2>Interpretation guide</h2>
              <p>Important methodological limits</p>
            </div>
            <CircleHelp size={17} className="muted-icon" />
          </div>
          <div className="guide-item">
            <i />
            <div>
              <strong>Heuristic confidence is not a probability</strong>
              <p>Scores summarize rule-based evidence completeness and consistency only.</p>
            </div>
          </div>
          <div className="guide-item">
            <i />
            <div>
              <strong>Benchmark verifies deterministic rules</strong>
              <p>The 24-case synthetic suite tests rule logic and conflict detection, not real-world credit risk.</p>
            </div>
          </div>
          <div className="guide-item">
            <i />
            <div>
              <strong>Attribution is tentative</strong>
              <p>Mismatch factors highlight possible contributors from trace evidence, not proven root causes.</p>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
