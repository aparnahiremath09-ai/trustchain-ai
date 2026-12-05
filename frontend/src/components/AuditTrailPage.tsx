import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, Clipboard, FileJson2, Fingerprint, History, Search } from "lucide-react";
import { api, formatDate } from "../api";
import type { AuditEvent, Decision, Outcome } from "../types";
import { downloadJsonFile, EventGlyph, OutcomeTag, PageIntro, shortRecordLabel } from "./SharedUI";

interface AuditTrailPageProps {
  events: AuditEvent[];
  decisions: Decision[];
  focusDecision: string;
  onReplay: (decisionId: string) => void;
}

export function AuditTrailPage({ events, decisions, focusDecision, onReplay }: AuditTrailPageProps) {
  const [selectedId, setSelectedId] = useState(focusDecision);
  const [searchTerm, setSearchTerm] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<"ALL" | Outcome>("ALL");
  const [dateFilter, setDateFilter] = useState<"all" | "today" | "7d">("all");
  const [eventFilter, setEventFilter] = useState("all");
  const [trace, setTrace] = useState<{ trace: Record<string, unknown>; trace_hash: string } | null>(null);
  const [traceError, setTraceError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (focusDecision) setSelectedId(focusDecision);
  }, [focusDecision]);

  useEffect(() => {
    setTrace(null);
    setTraceError("");
    if (selectedId) {
      void api
        .trace(selectedId)
        .then(setTrace)
        .catch((reason: unknown) => setTraceError(reason instanceof Error ? reason.message : "Trace unavailable."));
    }
  }, [selectedId]);

  const filteredDecisions = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const now = Date.now();
    return decisions.filter((item) => {
      if (outcomeFilter !== "ALL" && item.outcome !== outcomeFilter) return false;
      if (dateFilter !== "all") {
        const ageMs = now - new Date(item.created_at).getTime();
        if (dateFilter === "today" && ageMs > 24 * 60 * 60 * 1000) return false;
        if (dateFilter === "7d" && ageMs > 7 * 24 * 60 * 60 * 1000) return false;
      }
      if (query) {
        const hay = `${item.id} ${item.outcome} ${item.explanation} ${item.inputs.scenario ?? ""}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [decisions, outcomeFilter, dateFilter, searchTerm]);

  const selectedDecision = decisions.find((item) => item.id === selectedId) ?? null;

  const timeline = useMemo(() => {
    const byDecision = selectedId ? events.filter((item) => item.decision_id === selectedId) : events;
    if (eventFilter === "all") return byDecision;
    return byDecision.filter((item) => item.event_type.includes(eventFilter));
  }, [events, selectedId, eventFilter]);

  const download = () => {
    if (!trace) return;
    downloadJsonFile(trace.trace, `trustchain-trace-${selectedId.slice(0, 8)}.json`);
  };

  const copy = async () => {
    if (!trace) return;
    setTraceError("");
    try {
      await navigator.clipboard.writeText(JSON.stringify(trace.trace, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (reason) {
      setTraceError(reason instanceof Error ? reason.message : "Trace could not be copied.");
    }
  };

  return (
    <>
      <PageIntro
        eyebrow="AUDITABILITY & TRACEABILITY"
        title="Audit trail"
        description="Search persisted decision records, inspect chronological audit events, verify SHA-256 fingerprints, and download JSON traces."
      />

      <div className="audit-toolbar panel">
        <div className="audit-filters">
          <label>
            Search decisions
            <div className="inline-search-input">
              <Search size={14} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ID, outcome, scenario…"
              />
            </div>
          </label>
          <label>
            Outcome
            <select value={outcomeFilter} onChange={(e) => setOutcomeFilter(e.target.value as "ALL" | Outcome)}>
              <option value="ALL">All outcomes</option>
              <option value="APPROVE">APPROVE</option>
              <option value="REVIEW">REVIEW</option>
              <option value="REJECT">REJECT</option>
            </select>
          </label>
          <label>
            Date range
            <select value={dateFilter} onChange={(e) => setDateFilter(e.target.value as "all" | "today" | "7d")}>
              <option value="all">All dates</option>
              <option value="today">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
            </select>
          </label>
          <label>
            Decision record
            <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
              <option value="">All decision events ({filteredDecisions.length})</option>
              {filteredDecisions.map((decision) => (
                <option key={decision.id} value={decision.id}>
                  #{decision.id.slice(0, 8)} · v{decision.version ?? 1} · {decision.outcome} ·{" "}
                  {formatDate(decision.created_at)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Event type
            <select value={eventFilter} onChange={(event) => setEventFilter(event.target.value)}>
              <option value="all">All event types</option>
              <option value="decision">Decisions & replays</option>
              <option value="conflict">Conflicts</option>
              <option value="stale">Stale evidence</option>
              <option value="policy">Policies</option>
              <option value="outcome">Outcomes</option>
              <option value="calibration">Calibration</option>
            </select>
          </label>
        </div>

        {trace && (
          <div className="audit-actions">
            <button type="button" className="button button-secondary" onClick={() => onReplay(selectedId)}>
              <History size={14} /> Replay decision
            </button>
            <button type="button" className="button button-secondary" onClick={() => void copy()}>
              <Clipboard size={14} /> {copied ? "Copied" : "Copy JSON"}
            </button>
            <button type="button" className="button button-primary" onClick={download}>
              <ArrowDownToLine size={14} /> Download trace
            </button>
          </div>
        )}
      </div>

      <div className="audit-layout">
        <section className="panel timeline-panel">
          <div className="panel-heading">
            <div>
              <h2>Audit event timeline</h2>
              <p>
                {timeline.length} recorded event{timeline.length === 1 ? "" : "s"} (distinct from decision records)
              </p>
            </div>
          </div>
          {!timeline.length ? (
            <div className="empty-inline">No matching audit events. Run an analysis to record audit events.</div>
          ) : (
            <div className="timeline">
              {[...timeline]
                .sort((a, b) => a.created_at.localeCompare(b.created_at))
                .map((item) => (
                  <article className="timeline-item" key={item.id}>
                    <div className="timeline-rail">
                      <EventGlyph type={item.event_type} />
                      <i />
                    </div>
                    <div className="timeline-body">
                      <div className="timeline-meta">
                        <span>{item.event_type.replaceAll("_", " ")}</span>
                        <time>{formatDate(item.created_at)}</time>
                      </div>
                      <strong>{item.description}</strong>
                      {item.decision_id ? (
                        <button
                          type="button"
                          className="id-button"
                          onClick={() => {
                            if (item.decision_id) setSelectedId(item.decision_id);
                          }}
                        >
                          Decision #{item.decision_id.slice(0, 8)}
                        </button>
                      ) : (
                        <span className="id-button">{shortRecordLabel(item.record_id)}</span>
                      )}
                    </div>
                  </article>
                ))}
            </div>
          )}
        </section>

        <section className="panel trace-panel">
          <div className="panel-heading">
            <div>
              <h2>Decision record & JSON trace</h2>
              <p>Preserved across replays and outcome feedback</p>
            </div>
            <FileJson2 size={18} className="muted-icon" />
          </div>

          {traceError && <div className="inline-error">{traceError}</div>}

          {trace && selectedDecision ? (
            <>
              <div className="trace-record-header">
                <OutcomeTag outcome={selectedDecision.outcome} />
                <span>Decision #{selectedDecision.id.slice(0, 8)}</span>
                <span>{formatDate(selectedDecision.created_at)}</span>
              </div>
              <div className="hash-block">
                <Fingerprint size={15} />
                <div>
                  <span>SHA-256 trace fingerprint</span>
                  <code>{trace.trace_hash}</code>
                </div>
              </div>
              <div className="trace-meta">
                <span>
                  VERSION <strong>v{String(trace.trace.version ?? 1)}</strong>
                </span>
                <span>
                  ENGINE <strong>{String(trace.trace.model_version)}</strong>
                </span>
                <span>
                  POLICY <strong>{String(trace.trace.policy_version)}</strong>
                </span>
              </div>
              <details open>
                <summary>Inputs, triggered rules & reason codes</summary>
                <pre>{JSON.stringify({ inputs: trace.trace.inputs, analysis: trace.trace.analysis }, null, 2)}</pre>
              </details>
              <details>
                <summary>Evidence provenance</summary>
                <pre>{JSON.stringify(trace.trace.evidence, null, 2)}</pre>
              </details>
              <details>
                <summary>Applied policy snapshot</summary>
                <pre>{JSON.stringify(trace.trace.policies, null, 2)}</pre>
              </details>
              {Boolean(trace.trace.replay_summary) && (
                <details>
                  <summary>Replay comparison summary</summary>
                  <pre>{JSON.stringify(trace.trace.replay_summary, null, 2)}</pre>
                </details>
              )}
              <p className="hash-disclaimer">
                The SHA-256 fingerprint supports integrity comparison against a trusted copy; it does not, by itself,
                guarantee tamper-proof storage.
              </p>
            </>
          ) : (
            !traceError && (
              <div className="empty-chart compact-empty">
                <div className="empty-chart-icon">
                  <FileJson2 size={18} />
                </div>
                <strong>Select a decision record to inspect</strong>
                <p>Choose a decision from the selector or timeline to view its full trace and SHA-256 fingerprint.</p>
              </div>
            )
          )}
        </section>
      </div>
    </>
  );
}
