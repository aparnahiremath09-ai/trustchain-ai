import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  FileUp,
  Fingerprint,
  GitBranch,
  History,
  LoaderCircle,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { api, formatDate, formatPercent } from "../api";
import type { Decision, EvidenceInput, ReplaySummary } from "../types";
import { parseUploadedEvidenceJson, validateEvidenceItem } from "../utils/evidence";

interface ReplayPageProps {
  decisions: Decision[];
  focusDecision: string;
  onReplayed: (decision: Decision) => Promise<void>;
  onInspectTrace: (decisionId: string) => void;
}

export function ReplayPage({ decisions, focusDecision, onReplayed, onInspectTrace }: ReplayPageProps) {
  const [selectedId, setSelectedId] = useState(focusDecision || decisions[0]?.id || "");
  const [lineage, setLineage] = useState<Decision[]>([]);
  const [evidence, setEvidence] = useState<EvidenceInput[]>([]);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<EvidenceInput>({
    claim: "",
    value: "",
    source: "",
    verification: "verified",
    reliability: 0.9,
    observed_at: "",
  });
  const [replayedResult, setReplayedResult] = useState<Decision | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (focusDecision && decisions.some((item) => item.id === focusDecision)) {
      setSelectedId(focusDecision);
    } else if (!selectedId && decisions.length) {
      setSelectedId(decisions[0].id);
    }
  }, [focusDecision, decisions, selectedId]);

  const baseDecision = decisions.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    if (!baseDecision) {
      setLineage([]);
      setEvidence([]);
      setReplayedResult(null);
      return;
    }
    setEvidence(baseDecision.inputs.evidence.map((item) => ({ ...item })));
    setReplayedResult(baseDecision.replay_summary ? baseDecision : null);
    setError("");
    void api
      .replays(baseDecision.id)
      .then(setLineage)
      .catch(() => setLineage([baseDecision]));
  }, [baseDecision]);

  const addDraftEvidence = () => {
    const validated = validateEvidenceItem(draft);
    if (!validated.valid) {
      setError(validated.error);
      return;
    }
    setEvidence((current) => [...current, validated.item]);
    setDraft({ claim: "", value: "", source: "", verification: "verified", reliability: 0.9, observed_at: "" });
    setError("");
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const text = await file.text();
    const parsed = parseUploadedEvidenceJson(text);
    if (!parsed.valid) {
      setError(parsed.error);
      return;
    }
    setEvidence((current) => [...current, ...parsed.items].slice(0, 30));
    setError("");
  };

  const runReplay = async (event: FormEvent) => {
    event.preventDefault();
    if (!baseDecision) return;
    setLoading(true);
    setError("");
    try {
      const created = await api.replayDecision(baseDecision.id, evidence, note);
      setReplayedResult(created);
      setNote("");
      await onReplayed(created);
      setSelectedId(created.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Decision replay failed.");
    } finally {
      setLoading(false);
    }
  };

  const summary: ReplaySummary | null = replayedResult?.replay_summary ?? null;
  const parentVersion = lineage.find((item) => item.id === replayedResult?.parent_decision_id) ?? baseDecision;

  return (
    <>
      <div className="page-intro">
        <div>
          <div className="eyebrow">SIMULATED / REVISED ANALYSIS</div>
          <h1>Decision replay</h1>
          <p>
            Test how additional or corrected evidence changes a prior decision. Replays are recorded as revised analyses
            (v2+) while preserving the original decision and SHA-256 trace untouched.
          </p>
        </div>
        <span className="context-badge">
          <History size={14} /> Original record preserved
        </span>
      </div>

      {!decisions.length ? (
        <div className="panel empty-chart">
          <div className="empty-chart-icon">
            <GitBranch size={20} />
          </div>
          <strong>No decisions available to replay</strong>
          <p>Create an initial decision in the Decision workspace before running an evidence replay.</p>
        </div>
      ) : (
        <>
          <div className="audit-toolbar panel">
            <label>
              Select audited decision
              <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
                {decisions.map((item) => (
                  <option key={item.id} value={item.id}>
                    #{item.id.slice(0, 8)} · v{item.version ?? 1} · {item.outcome} · {formatDate(item.created_at)}
                  </option>
                ))}
              </select>
            </label>
            {lineage.length > 0 && (
              <div className="lineage-pills" aria-label="Decision version history">
                {lineage.map((ver) => (
                  <button
                    key={ver.id}
                    type="button"
                    className={`lineage-pill ${ver.id === selectedId ? "active" : ""}`}
                    onClick={() => setSelectedId(ver.id)}
                  >
                    v{ver.version ?? 1} · {ver.outcome}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="workspace-grid">
            <form className="panel input-panel" onSubmit={(event) => void runReplay(event)}>
              <div className="panel-heading">
                <div>
                  <h2>Modify or add evidence for replay</h2>
                  <p>
                    Financial inputs remain locked to the original case (Income ${baseDecision?.inputs.monthly_income},
                    Debt ${baseDecision?.inputs.monthly_debt}).
                  </p>
                </div>
                <span className="step-count">v{(baseDecision?.version ?? 1) + 1} DRAFT</span>
              </div>

              <div className="field-section">
                <div className="replay-upload-row">
                  <span className="step-count">{evidence.length} EVIDENCE ITEM{evidence.length === 1 ? "" : "S"}</span>
                  <label className="button button-secondary compact-button upload-label">
                    <FileUp size={14} /> Import evidence JSON
                    <input type="file" accept=".json,application/json" hidden onChange={(e) => void handleUpload(e)} />
                  </label>
                </div>

                <div className="evidence-draft">
                  <input
                    aria-label="Replay evidence claim"
                    placeholder="Claim (e.g. employment)"
                    value={draft.claim}
                    onChange={(e) => setDraft({ ...draft, claim: e.target.value })}
                  />
                  <input
                    aria-label="Replay evidence value"
                    placeholder="Value"
                    value={draft.value}
                    onChange={(e) => setDraft({ ...draft, value: e.target.value })}
                  />
                  <input
                    aria-label="Replay evidence source"
                    placeholder="Source"
                    value={draft.source}
                    onChange={(e) => setDraft({ ...draft, source: e.target.value })}
                  />
                  <input
                    aria-label="Replay observed date"
                    type="date"
                    value={draft.observed_at ?? ""}
                    onChange={(e) => setDraft({ ...draft, observed_at: e.target.value })}
                  />
                  <div className="evidence-draft-bottom">
                    <select
                      aria-label="Replay verification status"
                      value={draft.verification}
                      onChange={(e) =>
                        setDraft({ ...draft, verification: e.target.value as EvidenceInput["verification"] })
                      }
                    >
                      <option value="verified">Verified</option>
                      <option value="unverified">Unverified</option>
                      <option value="stale">Stale</option>
                    </select>
                    <label className="reliability-field">
                      Reliability
                      <input
                        aria-label="Replay reliability"
                        type="number"
                        min="0"
                        max="1"
                        step="0.05"
                        value={draft.reliability}
                        onChange={(e) => setDraft({ ...draft, reliability: Number(e.target.value) })}
                      />
                    </label>
                    <button type="button" className="button button-secondary compact-button" onClick={addDraftEvidence}>
                      <Plus size={14} /> Add evidence
                    </button>
                  </div>
                </div>

                {evidence.length > 0 && (
                  <div className="evidence-list">
                    {evidence.map((item, index) => (
                      <div key={`${item.claim}-${item.source}-${index}`}>
                        <div className="evidence-status">
                          <i className={`status-dot ${item.verification}`} />
                        </div>
                        <div className="evidence-summary">
                          <strong>
                            {item.claim}: {item.value}
                          </strong>
                          <small>
                            {item.source} · reliability {formatPercent(item.reliability)}
                            {item.observed_at ? ` · observed ${item.observed_at}` : ""}
                          </small>
                        </div>
                        <select
                          aria-label={`Verification for ${item.claim}`}
                          className="inline-verify-select"
                          value={item.verification}
                          onChange={(e) =>
                            setEvidence((current) =>
                              current.map((entry, idx) =>
                                idx === index
                                  ? { ...entry, verification: e.target.value as EvidenceInput["verification"] }
                                  : entry,
                              ),
                            )
                          }
                        >
                          <option value="verified">verified</option>
                          <option value="unverified">unverified</option>
                          <option value="stale">stale</option>
                        </select>
                        <button
                          type="button"
                          className="icon-button remove-evidence"
                          aria-label={`Remove ${item.claim} from replay`}
                          onClick={() => setEvidence((current) => current.filter((_, idx) => idx !== index))}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <label className="replay-note-field">
                  Replay note <span className="optional">Optional</span>
                  <input
                    type="text"
                    maxLength={500}
                    placeholder="e.g. Resolved payroll conflict with verified tax transcript"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
              </div>

              {error && (
                <div className="inline-error" role="alert">
                  <AlertTriangle size={15} />
                  {error}
                </div>
              )}

              <div className="form-actions">
                <button className="button button-primary" disabled={loading}>
                  {loading ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={15} />}
                  {loading ? "Replaying…" : "Run replay analysis"}
                </button>
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => {
                    if (baseDecision) {
                      setEvidence(baseDecision.inputs.evidence.map((item) => ({ ...item })));
                      setError("");
                    }
                  }}
                >
                  Reset evidence
                </button>
              </div>
            </form>

            <div className="result-column">
              {replayedResult && summary ? (
                <section className={`panel decision-result ${replayedResult.outcome.toLowerCase()}`}>
                  <div className="result-kicker">
                    <span>
                      REPLAY COMPARISON · v{summary.parent_version ?? 1} → v{summary.new_version ?? replayedResult.version}
                    </span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => onInspectTrace(replayedResult.id)}
                    >
                      <Fingerprint size={14} /> View trace
                    </button>
                  </div>

                  <div className="replay-compare-banner">
                    <div>
                      <span>PREVIOUS (v{summary.parent_version ?? 1})</span>
                      <strong>{summary.old_outcome}</strong>
                      <small>{formatPercent(summary.old_confidence)} heuristic</small>
                    </div>
                    <ArrowRight size={18} />
                    <div>
                      <span>REPLAYED (v{summary.new_version ?? replayedResult.version})</span>
                      <strong>{summary.new_outcome}</strong>
                      <small>
                        {formatPercent(summary.new_confidence)} heuristic (
                        {summary.confidence_delta >= 0 ? "+" : ""}
                        {Math.round(summary.confidence_delta * 100)}%)
                      </small>
                    </div>
                  </div>

                  <h2>{summary.summary}</h2>

                  <div className="result-stat-grid">
                    <div>
                      <span>Outcome status</span>
                      <strong>{summary.outcome_changed ? "Changed" : "Unchanged"}</strong>
                    </div>
                    <div>
                      <span>Confidence delta</span>
                      <strong>
                        {summary.confidence_delta >= 0 ? "+" : ""}
                        {Math.round(summary.confidence_delta * 100)}%
                      </strong>
                    </div>
                    <div>
                      <span>Conflicts</span>
                      <strong>
                        {summary.conflicts_delta.old_count} → {summary.conflicts_delta.new_count}
                      </strong>
                    </div>
                  </div>

                  <div className="result-section">
                    <h3>
                      <Sparkles size={15} /> Why the recommendation {summary.outcome_changed ? "changed" : "stayed the same"}
                    </h3>
                    <ul>
                      {summary.change_reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="result-section">
                    <h3>
                      <Shield size={15} /> Evidence diff
                    </h3>
                    {summary.evidence_changes.added.length === 0 &&
                    summary.evidence_changes.removed.length === 0 &&
                    summary.evidence_changes.modified.length === 0 ? (
                      <p>No evidence changes compared to the previous version.</p>
                    ) : (
                      <ul>
                        {summary.evidence_changes.added.map((item, idx) => (
                          <li key={`add-${idx}`} className="diff-added">
                            <strong>Added:</strong> {item.claim} = {item.value} ({item.source}, {item.verification})
                          </li>
                        ))}
                        {summary.evidence_changes.modified.map((item, idx) => (
                          <li key={`mod-${idx}`} className="diff-modified">
                            <strong>Modified ({item.changed_fields.join(", ")}):</strong> {item.claim} ({item.source})
                          </li>
                        ))}
                        {summary.evidence_changes.removed.map((item, idx) => (
                          <li key={`rem-${idx}`} className="diff-removed">
                            <strong>Removed:</strong> {item.claim} = {item.value} ({item.source})
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {(summary.conflicts_delta.resolved.length > 0 ||
                    summary.conflicts_delta.introduced.length > 0 ||
                    summary.conflicts_delta.persisting.length > 0) && (
                    <div className="result-section">
                      <h3>
                        <AlertTriangle size={15} /> Conflict changes
                      </h3>
                      <ul>
                        {summary.conflicts_delta.resolved.map((c) => (
                          <li key={`res-${c}`}>Resolved conflict on {c}</li>
                        ))}
                        {summary.conflicts_delta.introduced.map((c) => (
                          <li key={`int-${c}`}>New conflict introduced on {c}</li>
                        ))}
                        {summary.conflicts_delta.persisting.map((c) => (
                          <li key={`per-${c}`}>Unresolved conflict persists on {c}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {parentVersion && (
                    <div className="trace-fingerprint">
                      <Check size={15} />
                      <span>Original v{parentVersion.version ?? 1} trace preserved</span>
                      <code>{parentVersion.trace_hash.slice(0, 16)}…</code>
                    </div>
                  )}
                </section>
              ) : (
                <div className="panel result-placeholder">
                  <div className="placeholder-art">
                    <div>
                      <History size={28} />
                    </div>
                    <span className="placeholder-line line-one" />
                    <span className="placeholder-line line-two" />
                  </div>
                  <div className="eyebrow">REPLAY COMPARISON</div>
                  <h2>Compare original vs replayed trace</h2>
                  <p>
                    Adjust evidence on the left and run replay analysis. The original decision and SHA-256 trace remain
                    untouched in the audit trail.
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
