import { useCallback, useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  CircleHelp,
  Clipboard,
  FileUp,
  Fingerprint,
  History,
  LoaderCircle,
  Network,
  Play,
  Plus,
  Shield,
  ShieldCheck,
  X,
} from "lucide-react";
import { api, formatPercent } from "../api";
import type { Decision, DecisionInputs, EvidenceInput, Policies, Scenario } from "../types";
import { parseUploadedEvidenceJson, validateEvidenceItem } from "../utils/evidence";
import { OutcomeTag, PageIntro } from "./SharedUI";
import type { Page } from "./SharedUI";

const emptyInputs: DecisionInputs = {
  monthly_income: 5200,
  monthly_debt: 650,
  requested_loan: 18000,
  employment_months: 30,
  payment_history: "good",
  evidence: [],
};

interface WorkspacePageProps {
  scenarios: Scenario[];
  initialScenarioId: string;
  onScenarioConsumed: () => void;
  onCreated: (decision: Decision) => Promise<void>;
  showMessage: (message: string) => void;
  setPage: (page: Page) => void;
  setFocusDecision: (id: string) => void;
}

export function WorkspacePage({
  scenarios,
  initialScenarioId,
  onScenarioConsumed,
  onCreated,
  showMessage,
  setPage,
  setFocusDecision,
}: WorkspacePageProps) {
  const [form, setForm] = useState<DecisionInputs>(emptyInputs);
  const [selectedScenario, setSelectedScenario] = useState("");
  const [activePolicies, setActivePolicies] = useState<Policies | null>(null);
  const [result, setResult] = useState<Decision | null>(null);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState("");
  const [evidenceDraft, setEvidenceDraft] = useState<EvidenceInput>({
    claim: "",
    value: "",
    source: "",
    verification: "verified",
    reliability: 0.9,
    observed_at: "",
  });

  useEffect(() => {
    void api
      .policies()
      .then((res) => setActivePolicies(res.policies))
      .catch(() => {
        // Non-fatal if offline; backend still validates on submit.
      });
  }, []);

  const update = <K extends keyof DecisionInputs>(key: K, value: DecisionInputs[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const loadScenario = useCallback(
    (id: string) => {
      setSelectedScenario(id);
      setLocalError("");
      if (!id) {
        setForm(emptyInputs);
        setResult(null);
        return;
      }
      const scenario = scenarios.find((item) => item.id === id);
      if (!scenario) return;
      setForm({
        ...emptyInputs,
        scenario: scenario.id,
        payment_history: scenario.payment_history,
        monthly_debt: scenario.id === "policy-violation" ? 2800 : emptyInputs.monthly_debt,
        evidence: scenario.evidence.map((item) => ({ ...item })),
      });
      setResult(null);
    },
    [scenarios],
  );

  useEffect(() => {
    if (initialScenarioId && scenarios.length) {
      loadScenario(initialScenarioId);
      onScenarioConsumed();
    }
  }, [initialScenarioId, scenarios, loadScenario, onScenarioConsumed]);

  const addEvidence = () => {
    const validated = validateEvidenceItem(evidenceDraft);
    if (!validated.valid) {
      setLocalError(validated.error);
      return;
    }
    update("evidence", [...form.evidence, validated.item]);
    setEvidenceDraft({
      claim: "",
      value: "",
      source: "",
      verification: "verified",
      reliability: 0.9,
      observed_at: "",
    });
    setLocalError("");
  };

  const handleUploadEvidence = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const text = await file.text();
    const parsed = parseUploadedEvidenceJson(text);
    if (!parsed.valid) {
      setLocalError(parsed.error);
      return;
    }
    update("evidence", [...form.evidence, ...parsed.items].slice(0, 30));
    setLocalError("");
    showMessage(`Imported ${parsed.items.length} validated evidence item(s).`);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError("");
    if (!Number.isFinite(form.monthly_income) || form.monthly_income <= 0) {
      setLocalError("Monthly income must be greater than 0.");
      return;
    }
    if (!Number.isFinite(form.monthly_debt) || form.monthly_debt < 0) {
      setLocalError("Monthly debt cannot be negative.");
      return;
    }
    if (!Number.isFinite(form.requested_loan) || form.requested_loan <= 0) {
      setLocalError("Requested loan must be greater than 0.");
      return;
    }
    if (!Number.isFinite(form.employment_months) || form.employment_months < 0) {
      setLocalError("Employment duration cannot be negative.");
      return;
    }
    if (form.monthly_debt > form.monthly_income * 5) {
      setLocalError("Monthly debt cannot exceed five times monthly income.");
      return;
    }

    setLoading(true);
    try {
      const created = await api.createDecision(form);
      setResult(created);
      await onCreated(created);
    } catch (reason) {
      setLocalError(reason instanceof Error ? reason.message : "Decision analysis failed.");
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    if (form.evidence.length || result) {
      const confirmed = window.confirm("Reset this decision form and clear the current result?");
      if (!confirmed) return;
    }
    setForm(emptyInputs);
    setResult(null);
    setSelectedScenario("");
    setLocalError("");
    showMessage("Form reset. Previously saved decisions remain in the audit trail.");
  };

  const currentDti = form.monthly_income > 0 ? form.monthly_debt / form.monthly_income : 0;

  return (
    <>
      <PageIntro
        eyebrow="DECISION WORKSPACE"
        title="Decision workspace"
        description="Enter a synthetic applicant profile, register supporting evidence, review active policy thresholds, and inspect the resulting decision trace."
        action={
          <span className="context-badge">
            <Shield size={14} /> Synthetic loan-risk demonstration
          </span>
        }
      />

      <div className="workspace-grid">
        <form className="panel input-panel" onSubmit={(event) => void submit(event)}>
          <div className="panel-heading">
            <div>
              <h2>Applicant inputs & evidence</h2>
              <p>All inputs are evaluated deterministically on your local FastAPI backend.</p>
            </div>
            <span className="step-count">STEP 1–2</span>
          </div>

          <div className="field-section">
            <div className="section-title">
              <span>01</span>
              <div>
                <strong>Applicant financial inputs</strong>
                <small>Monthly income, debt obligations, loan principal, and history</small>
              </div>
            </div>
            <div className="form-grid">
              <label>
                Monthly income <span className="field-unit">USD / month</span>
                <input
                  type="number"
                  min="1"
                  max="1000000"
                  required
                  value={form.monthly_income}
                  onChange={(e) => update("monthly_income", Number(e.target.value))}
                />
                <small>Gross monthly income reported for this case.</small>
              </label>
              <label>
                Existing monthly debt <span className="field-unit">USD / month</span>
                <input
                  type="number"
                  min="0"
                  max="1000000"
                  required
                  value={form.monthly_debt}
                  onChange={(e) => update("monthly_debt", Number(e.target.value))}
                />
                <small>Computed debt-to-income ratio: {(currentDti * 100).toFixed(1)}%.</small>
              </label>
              <label>
                Requested loan <span className="field-unit">USD</span>
                <input
                  type="number"
                  min="1"
                  max="10000000"
                  required
                  value={form.requested_loan}
                  onChange={(e) => update("requested_loan", Number(e.target.value))}
                />
                <small>Requested principal amount.</small>
              </label>
              <label>
                Employment duration <span className="field-unit">months</span>
                <input
                  type="number"
                  min="0"
                  max="1200"
                  required
                  value={form.employment_months}
                  onChange={(e) => update("employment_months", Number(e.target.value))}
                />
                <small>Duration with current employer.</small>
              </label>
              <label className="wide-field">
                Payment history
                <select
                  value={form.payment_history}
                  onChange={(e) => update("payment_history", e.target.value as DecisionInputs["payment_history"])}
                >
                  <option value="good">Good — no reported concerns</option>
                  <option value="mixed">Mixed — some late payments</option>
                  <option value="poor">Poor — material concerns</option>
                  <option value="unknown">Unknown — not provided</option>
                </select>
                <small>Unknown payment history is treated as missing information, not as negative evidence.</small>
              </label>
            </div>
          </div>

          <div className="field-section evidence-section">
            <div className="replay-upload-row">
              <div className="section-title" style={{ marginBottom: 0 }}>
                <span>02</span>
                <div>
                  <strong>Evidence registry</strong>
                  <small>
                    {form.evidence.length} item{form.evidence.length === 1 ? "" : "s"} · source, verification &
                    freshness
                  </small>
                </div>
              </div>
              <label className="button button-secondary compact-button upload-label">
                <FileUp size={14} /> Import JSON
                <input type="file" accept=".json,application/json" hidden onChange={(e) => void handleUploadEvidence(e)} />
              </label>
            </div>

            <label className="scenario-select">
              Load synthetic scenario
              <select value={selectedScenario} onChange={(e) => loadScenario(e.target.value)}>
                <option value="">Choose a scenario…</option>
                {scenarios.map((scenario) => (
                  <option value={scenario.id} key={scenario.id}>
                    {scenario.name}
                  </option>
                ))}
              </select>
            </label>
            {selectedScenario && (
              <p className="scenario-description">
                {scenarios.find((scenario) => scenario.id === selectedScenario)?.description}
              </p>
            )}

            <div className="evidence-draft">
              <input
                aria-label="Evidence claim"
                placeholder="Claim (e.g. identity)"
                value={evidenceDraft.claim}
                onChange={(e) => setEvidenceDraft({ ...evidenceDraft, claim: e.target.value })}
              />
              <input
                aria-label="Evidence value"
                placeholder="Value (e.g. verified)"
                value={evidenceDraft.value}
                onChange={(e) => setEvidenceDraft({ ...evidenceDraft, value: e.target.value })}
              />
              <input
                aria-label="Evidence source"
                placeholder="Source (e.g. Registry)"
                value={evidenceDraft.source}
                onChange={(e) => setEvidenceDraft({ ...evidenceDraft, source: e.target.value })}
              />
              <input
                aria-label="Observed date"
                type="date"
                value={evidenceDraft.observed_at ?? ""}
                onChange={(e) => setEvidenceDraft({ ...evidenceDraft, observed_at: e.target.value })}
              />
              <div className="evidence-draft-bottom">
                <select
                  aria-label="Verification status"
                  value={evidenceDraft.verification}
                  onChange={(e) =>
                    setEvidenceDraft({ ...evidenceDraft, verification: e.target.value as EvidenceInput["verification"] })
                  }
                >
                  <option value="verified">Verified</option>
                  <option value="unverified">Unverified</option>
                  <option value="stale">Stale</option>
                </select>
                <label className="reliability-field">
                  Reliability
                  <input
                    aria-label="Reliability"
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    value={evidenceDraft.reliability}
                    onChange={(e) => setEvidenceDraft({ ...evidenceDraft, reliability: Number(e.target.value) })}
                  />
                </label>
                <button type="button" className="button button-secondary compact-button" onClick={addEvidence}>
                  <Plus size={14} /> Add evidence
                </button>
              </div>
            </div>

            {form.evidence.length > 0 && (
              <div className="evidence-list">
                {form.evidence.map((item, index) => (
                  <div key={`${item.claim}-${index}`}>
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
                    <span className={`verification-chip ${item.verification}`}>{item.verification}</span>
                    <button
                      type="button"
                      className="icon-button remove-evidence"
                      aria-label={`Remove ${item.claim} evidence`}
                      onClick={() =>
                        update(
                          "evidence",
                          form.evidence.filter((_, position) => position !== index),
                        )
                      }
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {localError && (
            <div className="inline-error" role="alert">
              <AlertTriangle size={15} />
              {localError}
            </div>
          )}

          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={loading || form.monthly_income <= 0 || form.requested_loan <= 0}
            >
              {loading ? <LoaderCircle className="spin" size={16} /> : <Play size={15} />}
              {loading ? "Running analysis…" : "Run analysis"}
            </button>
            <button type="button" className="button button-quiet" onClick={reset}>
              Reset form
            </button>
            <span className="form-note">Persisted with SHA-256 trace fingerprint.</span>
          </div>
        </form>

        <div className="result-column">
          {activePolicies && (
            <section className="panel policy-summary-card">
              <div className="panel-heading">
                <div>
                  <h2>Active policy thresholds</h2>
                  <p>Applied during this assessment</p>
                </div>
                <button type="button" className="text-button" onClick={() => setPage("policies")}>
                  Edit policies
                </button>
              </div>
              <div className="policy-pill-grid">
                <div>
                  <span>Min income</span>
                  <strong>${activePolicies.minimum_income}</strong>
                </div>
                <div>
                  <span>Max DTI</span>
                  <strong>{Math.round(activePolicies.maximum_debt_to_income * 100)}%</strong>
                </div>
                <div>
                  <span>Min tenure</span>
                  <strong>{activePolicies.minimum_employment_months} mo</strong>
                </div>
                <div>
                  <span>Freshness</span>
                  <strong>{activePolicies.max_evidence_age_days} days</strong>
                </div>
              </div>
            </section>
          )}

          {result ? (
            <DecisionSummary
              decision={result}
              onNavigate={(nextPage) => {
                setFocusDecision(result.id);
                setPage(nextPage);
              }}
            />
          ) : (
            <div className="panel result-placeholder">
              <div className="placeholder-art">
                <ShieldCheck size={26} />
              </div>
              <div className="eyebrow">ANALYSIS OUTPUT</div>
              <h2>Decision summary appears here</h2>
              <p>
                Run an analysis to inspect the recommended outcome, triggered policy rules, evidence conflicts, and
                trace fingerprint.
              </p>
              <div className="placeholder-checks">
                <span>
                  <Check size={14} /> Evidence provenance & timestamps
                </span>
                <span>
                  <Check size={14} /> Explicit policy rule causation
                </span>
                <span>
                  <Check size={14} /> Immutable JSON audit trace
                </span>
              </div>
            </div>
          )}

          <div className="method-note">
            <CircleHelp size={15} />
            <p>
              <strong>Heuristic indicator, not a calibrated probability.</strong> Confidence summarizes input
              completeness and evidence quality using a documented deterministic rule; it has not been calibrated against
              real lending outcomes.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

function DecisionSummary({ decision, onNavigate }: { decision: Decision; onNavigate: (page: Page) => void }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");

  const copyTrace = async () => {
    setCopyError("");
    try {
      const result = await api.trace(decision.id);
      await navigator.clipboard.writeText(JSON.stringify(result.trace, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (reason) {
      setCopyError(reason instanceof Error ? reason.message : "Trace could not be copied.");
    }
  };

  return (
    <section className={`panel decision-result ${decision.outcome.toLowerCase()}`}>
      <div className="result-kicker">
        <span>ANALYSIS COMPLETE — REVIEW EVIDENCE & CHECKS · v{decision.version ?? 1}</span>
        <button type="button" onClick={() => void copyTrace()} className="text-button">
          <Clipboard size={14} />
          {copied ? "Copied" : "Copy trace"}
        </button>
      </div>

      {copyError && (
        <div className="inline-error" role="alert">
          {copyError}
        </div>
      )}

      <div className={`result-status ${decision.outcome.toLowerCase()}`}>
        <OutcomeTag outcome={decision.outcome} />
        <span>Decision #{decision.id.slice(0, 8)}</span>
      </div>

      <h2>{decision.explanation}</h2>

      <div className="confidence-block">
        <div>
          <span>Heuristic confidence indicator</span>
          <strong>{formatPercent(decision.confidence)}</strong>
        </div>
        <div className="confidence-track">
          <i style={{ width: `${decision.confidence * 100}%` }} />
        </div>
        <small>Rule-based completeness & consistency indicator · not a calibrated probability</small>
      </div>

      <div className="result-stat-grid">
        <div>
          <span>Evidence completeness</span>
          <strong>{formatPercent(decision.analysis.evidence_completeness)}</strong>
        </div>
        <div>
          <span>Detected conflicts</span>
          <strong className={decision.analysis.conflicts.length ? "text-critical" : ""}>
            {decision.analysis.conflicts.length}
          </strong>
        </div>
        <div>
          <span>Missing / stale</span>
          <strong>
            {decision.analysis.missing_information.length} / {decision.analysis.stale_evidence.length}
          </strong>
        </div>
      </div>

      {decision.analysis.conflicts.length > 0 && (
        <div className="result-section">
          <h3>
            <AlertTriangle size={15} /> Evidence conflicts
          </h3>
          {decision.analysis.conflicts.map((item) => (
            <p className="conflict-line" key={item.claim}>
              <strong>{item.claim}:</strong> {item.explanation ?? item.values.join(" ↔ ")}
            </p>
          ))}
        </div>
      )}

      <div className="result-section">
        <h3>
          <ShieldCheck size={15} /> Policy checks
        </h3>
        {decision.analysis.triggered_rules?.length ? (
          <ul>
            {decision.analysis.triggered_rules.map((rule) => (
              <li key={rule.code}>
                <strong>[{rule.effect}]</strong> {rule.explanation}
              </li>
            ))}
          </ul>
        ) : decision.analysis.policy_rules.length ? (
          <ul>
            {decision.analysis.policy_rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        ) : (
          <p>All configured checks passed; inspect the evidence before proceeding.</p>
        )}
      </div>

      <div className="result-section">
        <h3>
          <CircleHelp size={15} /> Uncertainty & evidence flags
        </h3>
        <ul>
          {decision.analysis.uncertainty_factors.map((factor) => (
            <li key={factor}>{factor}</li>
          ))}
        </ul>
      </div>

      <div className="reason-codes">
        <span>REASON CODES</span>
        {decision.analysis.reason_codes.map((code) => (
          <code key={code}>{code}</code>
        ))}
      </div>

      <div className="trace-fingerprint">
        <Fingerprint size={15} />
        <span>SHA-256 fingerprint</span>
        <code>{decision.trace_hash.slice(0, 20)}…</code>
      </div>

      <div className="result-next-actions">
        <button type="button" className="button button-secondary" onClick={() => onNavigate("audit")}>
          <Fingerprint size={14} /> Open audit trace
        </button>
        <button type="button" className="button button-secondary" onClick={() => onNavigate("replay")}>
          <History size={14} /> Replay decision
        </button>
        <button type="button" className="button button-secondary" onClick={() => onNavigate("evidence")}>
          <Network size={14} /> Evidence graph
        </button>
      </div>
    </section>
  );
}
