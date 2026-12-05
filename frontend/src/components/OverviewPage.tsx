import {
  AlertTriangle,
  ArrowUpRight,
  BriefcaseBusiness,
  Clock3,
  FileSearch,
  History,
  Plus,
  Shield,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDate, formatPercent } from "../api";
import type { AuditEvent, Decision, Evaluation, Scenario } from "../types";
import { EmptyChart, EmptyInline, EventGlyph, Metric, OutcomeTag, PageIntro, shortRecordLabel } from "./SharedUI";
import type { Page } from "./SharedUI";

const OUTCOME_COLORS: Record<string, string> = {
  Approve: "#167D78",
  Review: "#B7791F",
  Reject: "#C24141",
};

interface OverviewPageProps {
  evaluation: Evaluation | null;
  decisions: Decision[];
  events: AuditEvent[];
  scenarios: Scenario[];
  setPage: (page: Page) => void;
  setFocusDecision: (id: string) => void;
  onLaunchScenario: (scenarioId: string) => void;
}

export function OverviewPage({
  evaluation,
  decisions,
  events,
  scenarios,
  setPage,
  setFocusDecision,
  onLaunchScenario,
}: OverviewPageProps) {
  const openDecision = (id: string) => {
    setFocusDecision(id);
    setPage("audit");
  };

  const distribution = evaluation
    ? [
        { name: "Approve", value: evaluation.decision_counts.APPROVE },
        { name: "Review", value: evaluation.decision_counts.REVIEW },
        { name: "Reject", value: evaluation.decision_counts.REJECT },
      ].filter((item) => item.value > 0)
    : [];

  return (
    <>
      <PageIntro
        eyebrow="DECISION SUPPORT OVERVIEW"
        title="Decision overview"
        description="Monitor recorded assessments, cases awaiting human review, unresolved evidence conflicts, and pending outcome feedback."
        action={
          <div className="audit-actions">
            <button type="button" className="button button-secondary" onClick={() => setPage("audit")}>
              <FileSearch size={15} /> Audit trail
            </button>
            <button type="button" className="button button-primary" onClick={() => setPage("workspace")}>
              <Plus size={16} /> New decision
            </button>
          </div>
        }
      />

      <div className="demo-banner">
        <Shield size={16} />
        <span>
          <strong>Synthetic loan-risk demonstration.</strong> All assessments use explicit deterministic rules on local
          SQLite records and are designed to assist—not replace—human judgment.
        </span>
      </div>

      <div className="metric-grid">
        <Metric
          label="Total decisions recorded"
          value={evaluation?.total_decisions ?? "—"}
          icon={<BriefcaseBusiness size={18} />}
          detail="Persisted assessments in workspace"
          tone="teal"
        />
        <Metric
          label="Awaiting human review"
          value={evaluation?.decision_counts.REVIEW ?? "—"}
          icon={<History size={18} />}
          detail="Flagged for conflicts, missing, or stale data"
          tone="amber"
        />
        <Metric
          label="Unresolved conflicts"
          value={evaluation?.unresolved_conflicts ?? "—"}
          icon={<AlertTriangle size={18} />}
          detail="Disagreeing source claims"
          tone="critical"
        />
        <Metric
          label="Awaiting outcome feedback"
          value={evaluation?.awaiting_feedback ?? "—"}
          icon={<Clock3 size={18} />}
          detail="Decisions without observed outcome"
          tone="neutral"
        />
      </div>

      {decisions.length === 0 && (
        <section className="panel first-run-card">
          <div className="first-run-copy">
            <strong>First-run workspace</strong>
            <p>
              No decisions are stored in SQLite yet. Open the Decision workspace to evaluate an applicant profile, or
              start directly with one of the synthetic audit scenarios below.
            </p>
          </div>
          <div className="quick-scenario-chips">
            {scenarios.slice(0, 4).map((scenario) => (
              <button
                key={scenario.id}
                type="button"
                className="scenario-chip"
                onClick={() => onLaunchScenario(scenario.id)}
              >
                {scenario.name} <ArrowUpRight size={13} />
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="overview-charts">
        <section className="panel distribution-panel">
          <div className="panel-heading">
            <div>
              <h2>Decision outcome distribution</h2>
              <p>Breakdown of stored APPROVE, REVIEW, and REJECT outcomes</p>
            </div>
            <button type="button" className="text-button" onClick={() => setPage("evaluation")}>
              Evaluation <ArrowUpRight size={14} />
            </button>
          </div>
          {distribution.length ? (
            <div className="distribution-content">
              <div className="donut-wrap">
                <ResponsiveContainer width="100%" height={190}>
                  <PieChart>
                    <Pie
                      data={distribution}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={58}
                      outerRadius={80}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {distribution.map((entry) => (
                        <Cell key={entry.name} fill={OUTCOME_COLORS[entry.name]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: "#FFFFFF",
                        border: "1px solid #E2E8E5",
                        borderRadius: 8,
                        color: "#172B3A",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="donut-center">
                  <strong>{evaluation?.total_decisions}</strong>
                  <span>decisions</span>
                </div>
              </div>
              <div className="chart-legend">
                {distribution.map((item) => (
                  <div key={item.name}>
                    <i style={{ backgroundColor: OUTCOME_COLORS[item.name] }} />
                    <span>{item.name}</span>
                    <strong>{item.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <EmptyChart
              title="No decisions recorded yet"
              description="Run an assessment in the Decision workspace to populate outcome distribution."
              onAction={() => setPage("workspace")}
            />
          )}
        </section>

        <section className="panel confidence-panel">
          <div className="panel-heading">
            <div>
              <h2>Heuristic confidence bands</h2>
              <p>Rule-based completeness & consistency score · not a calibrated probability</p>
            </div>
            <span className="chart-note">HEURISTIC</span>
          </div>
          {evaluation && evaluation.total_decisions > 0 ? (
            <ResponsiveContainer width="100%" height={205}>
              <AreaChart data={evaluation.confidence_distribution} margin={{ top: 20, right: 12, bottom: 0, left: -20 }}>
                <defs>
                  <linearGradient id="confidenceFill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#167D78" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#167D78" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#E2E8E5" vertical={false} />
                <XAxis dataKey="range" tick={{ fill: "#64748B", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: "#64748B", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    background: "#FFFFFF",
                    border: "1px solid #E2E8E5",
                    borderRadius: 8,
                    color: "#172B3A",
                  }}
                />
                <Area dataKey="count" type="monotone" stroke="#167D78" strokeWidth={2} fill="url(#confidenceFill)" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart
              title="Confidence distribution appears here"
              description="Score bands are computed once at least one decision is saved."
              onAction={() => setPage("workspace")}
            />
          )}
        </section>
      </div>

      <div className="overview-bottom">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Recent decisions</h2>
              <p>Click any row to inspect its audit trace</p>
            </div>
            <button type="button" className="text-button" onClick={() => setPage("audit")}>
              View audit trail <ArrowUpRight size={14} />
            </button>
          </div>
          {decisions.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Decision</th>
                    <th>Ver</th>
                    <th>Outcome</th>
                    <th>Confidence</th>
                    <th>Created</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {decisions.slice(0, 5).map((item) => (
                    <tr key={item.id} className="clickable-row" onClick={() => openDecision(item.id)}>
                      <td>
                        <button
                          type="button"
                          className="id-button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openDecision(item.id);
                          }}
                        >
                          #{item.id.slice(0, 8)}
                        </button>
                      </td>
                      <td className="muted-cell">v{item.version ?? 1}</td>
                      <td>
                        <OutcomeTag outcome={item.outcome} />
                      </td>
                      <td>{formatPercent(item.confidence)}</td>
                      <td className="muted-cell">{formatDate(item.created_at)}</td>
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Inspect decision ${item.id.slice(0, 8)}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openDecision(item.id);
                          }}
                        >
                          <ArrowUpRight size={14} className="muted-icon" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyInline
              text="No decisions recorded yet. Start with a synthetic scenario in the Decision workspace."
              action={() => setPage("workspace")}
            />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Recent audit activity</h2>
              <p>Lifecycle events recorded in SQLite</p>
            </div>
            <button type="button" className="text-button" onClick={() => setPage("audit")}>
              All events <ArrowUpRight size={14} />
            </button>
          </div>
          {events.length ? (
            <div className="table-scroll">
              <table className="compact-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Record</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {events.slice(0, 5).map((event) => (
                    <tr key={event.id}>
                      <td>
                        <span className="audit-table-event">
                          <EventGlyph type={event.event_type} />
                          <span>{event.description}</span>
                        </span>
                      </td>
                      <td className="muted-cell" title={event.record_id}>
                        {event.decision_id ? (
                          <button type="button" className="id-button" onClick={() => openDecision(event.decision_id!)}>
                            {shortRecordLabel(event.record_id)}
                          </button>
                        ) : (
                          shortRecordLabel(event.record_id)
                        )}
                      </td>
                      <td className="muted-cell">{formatDate(event.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyInline
              text="Audit events are generated automatically alongside each decision."
              action={() => setPage("workspace")}
            />
          )}
        </section>
      </div>
    </>
  );
}
