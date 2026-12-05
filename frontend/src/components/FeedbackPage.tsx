import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Activity, AlertTriangle, ArrowUpRight, Check, CircleHelp, LoaderCircle } from "lucide-react";
import { api, formatDate } from "../api";
import type { Decision, FeedbackRecord, Outcome } from "../types";
import { OutcomeTag, PageIntro } from "./SharedUI";

interface FeedbackPageProps {
  decisions: Decision[];
  focusDecision: string;
  onUpdated: () => Promise<void>;
  showMessage: (message: string) => void;
}

export function FeedbackPage({ decisions, focusDecision, onUpdated, showMessage }: FeedbackPageProps) {
  const [records, setRecords] = useState<FeedbackRecord[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [actual, setActual] = useState<Outcome>("APPROVE");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const pending = useMemo(() => decisions.filter((item) => !item.has_feedback), [decisions]);
  const selected = pending.find((item) => item.id === selectedId);

  const refreshRecords = useCallback(
    () =>
      api
        .feedback()
        .then(setRecords)
        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Unable to load feedback.")),
    [],
  );

  useEffect(() => {
    void refreshRecords();
  }, [refreshRecords]);

  useEffect(() => {
    if (focusDecision) {
      const focused = pending.find((item) => item.id === focusDecision);
      if (focused) {
        setSelectedId(focused.id);
        setActual(focused.outcome);
        return;
      }
    }
    if ((!selectedId || !pending.some((item) => item.id === selectedId)) && pending.length) {
      setSelectedId(pending[0].id);
      setActual(pending[0].outcome);
    } else if (!pending.length && selectedId) {
      setSelectedId("");
    }
  }, [pending, selectedId, focusDecision]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedId) return;
    setLoading(true);
    setError("");
    try {
      const response = await api.submitFeedback(selectedId, actual, note);
      setNote("");
      setSelectedId("");
      await Promise.all([refreshRecords(), onUpdated()]);
      showMessage(
        response.matches_prediction
          ? "Feedback recorded for evaluation — observed outcome matched the original prediction."
          : "Feedback recorded for evaluation — mismatch logged with possible contributing factors.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save feedback.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <PageIntro
        eyebrow="HUMAN FEEDBACK"
        title="Outcome feedback"
        description="Record an observed outcome alongside a stored prediction. Feedback is logged for evaluation and never alters the original audit trace."
      />
      <div className="feedback-layout">
        <section className="panel feedback-form-panel">
          <div className="panel-heading">
            <div>
              <h2>Record observed outcome</h2>
              <p>One feedback submission is permitted per decision.</p>
            </div>
            <Activity size={18} className="muted-icon" />
          </div>
          {pending.length ? (
            <form onSubmit={(event) => void submit(event)}>
              <label>
                Decision awaiting feedback
                <select
                  required
                  value={selectedId}
                  onChange={(event) => {
                    setSelectedId(event.target.value);
                    const item = pending.find((decision) => decision.id === event.target.value);
                    if (item) setActual(item.outcome);
                  }}
                >
                  <option value="">Choose a decision…</option>
                  {pending.map((item) => (
                    <option key={item.id} value={item.id}>
                      #{item.id.slice(0, 8)} · v{item.version ?? 1} · {item.outcome}
                    </option>
                  ))}
                </select>
              </label>

              {selected && (
                <>
                  <div className="feedback-original-summary">
                    <span>Original explanation</span>
                    <p>{selected.explanation}</p>
                  </div>
                  <div className="prediction-comparison">
                    <div>
                      <span>ORIGINAL PREDICTION</span>
                      <OutcomeTag outcome={selected.outcome} />
                    </div>
                    <ArrowUpRight size={16} />
                    <div>
                      <span>OBSERVED OUTCOME</span>
                      <select
                        aria-label="Observed outcome"
                        value={actual}
                        onChange={(event) => setActual(event.target.value as Outcome)}
                      >
                        <option value="APPROVE">APPROVE</option>
                        <option value="REVIEW">REVIEW</option>
                        <option value="REJECT">REJECT</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              <label>
                Observation note <span className="optional">Optional</span>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Add context about the observed outcome…"
                />
                <small>{note.length}/1000 characters</small>
              </label>

              <div className="feedback-caveat">
                <CircleHelp size={15} />
                <span>
                  Attribution lists possible contributing factors from trace evidence; it does not establish proven
                  causation.
                </span>
              </div>

              {error && <div className="inline-error">{error}</div>}
              <button disabled={loading || !selectedId} className="button button-primary">
                {loading ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
                {loading ? "Saving outcome…" : "Save outcome feedback"}
              </button>
            </form>
          ) : (
            <div className="empty-chart compact-empty">
              <div className="empty-chart-icon">
                <Check size={19} />
              </div>
              <strong>No decisions awaiting feedback</strong>
              <p>Run a decision analysis first, then record its observed outcome here.</p>
            </div>
          )}
        </section>

        <section className="panel feedback-history">
          <div className="panel-heading">
            <div>
              <h2>Recorded outcomes</h2>
              <p>
                {records.length} evaluated record{records.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
          {!records.length ? (
            <div className="empty-inline">Feedback history appears here once an observed outcome is saved.</div>
          ) : (
            records.map((item) => (
              <article className="feedback-record" key={item.id}>
                <div className={`feedback-match ${item.matches_prediction ? "match" : "mismatch"}`}>
                  {item.matches_prediction ? <Check size={15} /> : <AlertTriangle size={15} />}
                </div>
                <div className="feedback-record-content">
                  <div>
                    <strong>Decision #{item.decision_id.slice(0, 8)}</strong>
                    <span>{formatDate(item.created_at)}</span>
                  </div>
                  <p>
                    Predicted <OutcomeTag outcome={item.predicted_outcome} /> <ArrowUpRight size={12} /> observed{" "}
                    <OutcomeTag outcome={item.actual_outcome} />
                  </p>
                  {item.note && <p className="feedback-note">{item.note}</p>}
                  {item.factors.length > 0 && (
                    <small>
                      Possible contributing factors: {item.factors.join(", ").replaceAll("_", " ")}. Not proven
                      causation.
                    </small>
                  )}
                </div>
              </article>
            ))
          )}
        </section>
      </div>
    </>
  );
}
