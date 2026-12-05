import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Check, Fingerprint, LoaderCircle, RotateCcw, Settings2, ShieldCheck } from "lucide-react";
import { api, formatDate } from "../api";
import type { Policies, PolicyHistoryEntry } from "../types";
import { PageIntro } from "./SharedUI";

const defaultPolicies: Policies = {
  minimum_income: 1800,
  maximum_debt_to_income: 0.45,
  minimum_employment_months: 6,
  reject_on_poor_payment_history: true,
  max_evidence_age_days: 90,
};

interface PolicyPageProps {
  showMessage: (message: string) => void;
  onUpdated: () => Promise<void>;
}

export function PolicyPage({ showMessage, onUpdated }: PolicyPageProps) {
  const [policies, setPolicies] = useState<Policies | null>(null);
  const [history, setHistory] = useState<PolicyHistoryEntry[]>([]);
  const [version, setVersion] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadPolicies = useCallback(() => {
    setError("");
    void Promise.all([api.policies(), api.policyHistory().catch(() => [])])
      .then(([result, historyRows]) => {
        setPolicies(result.policies);
        setVersion(result.version);
        setHistory(historyRows);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load policies."));
  }, []);

  useEffect(() => {
    loadPolicies();
  }, [loadPolicies]);

  const saveValues = async (nextPolicies: Policies, changeNote: string, successMessage: string) => {
    setLoading(true);
    setError("");
    try {
      const result = await api.updatePolicies(nextPolicies, changeNote);
      setPolicies(result.policies);
      setVersion(result.version);
      setNote("");
      const updatedHistory = await api.policyHistory().catch(() => []);
      setHistory(updatedHistory);
      await onUpdated();
      showMessage(successMessage);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Policy update failed.");
    } finally {
      setLoading(false);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!policies) return;
    if (!Number.isFinite(policies.minimum_income) || policies.minimum_income <= 0) {
      setError("Minimum monthly income must be greater than 0.");
      return;
    }
    if (
      !Number.isFinite(policies.maximum_debt_to_income) ||
      policies.maximum_debt_to_income <= 0 ||
      policies.maximum_debt_to_income > 1
    ) {
      setError("Maximum debt-to-income ratio must be between 0.01 and 1.");
      return;
    }
    if (!Number.isFinite(policies.minimum_employment_months) || policies.minimum_employment_months < 0) {
      setError("Minimum employment duration cannot be negative.");
      return;
    }
    if (!Number.isFinite(policies.max_evidence_age_days) || policies.max_evidence_age_days < 1) {
      setError("Evidence freshness limit must be at least 1 day.");
      return;
    }
    await saveValues(policies, note, "Policy configuration updated for future analyses.");
  };

  const resetDefaults = async () => {
    await saveValues(
      { ...defaultPolicies },
      "Restored demonstration defaults",
      "Policy thresholds restored to demonstration defaults.",
    );
  };

  if (!policies) {
    return (
      <>
        <PageIntro
          eyebrow="CONFIGURATION"
          title="Policy settings"
          description="Review and configure the deterministic decision thresholds applied to future analyses."
        />
        {error ? (
          <div className="error-banner" role="alert">
            {error}
            <button type="button" onClick={loadPolicies}>
              Retry
            </button>
          </div>
        ) : (
          <div className="loading-state">
            <LoaderCircle className="spin" /> Loading policy configuration…
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <PageIntro
        eyebrow="CONFIGURATION"
        title="Policy settings"
        description="Updated thresholds apply to new decision analyses only; historical decisions retain the policy snapshot recorded at creation."
        action={
          <span className="context-badge">
            <ShieldCheck size={14} /> {version}
          </span>
        }
      />
      <div className="policy-layout">
        <form className="panel policy-form" onSubmit={(event) => void save(event)}>
          <div className="panel-heading">
            <div>
              <h2>Decision thresholds</h2>
              <p>Saved values take effect on subsequent analyses and replays.</p>
            </div>
            <Settings2 size={18} className="muted-icon" />
          </div>
          <label>
            Minimum monthly income <span className="field-unit">USD</span>
            <input
              type="number"
              min="1"
              max="1000000"
              required
              value={policies.minimum_income}
              onChange={(event) => setPolicies({ ...policies, minimum_income: Number(event.target.value) })}
            />
            <small>Applicants below this threshold trigger an income policy rejection.</small>
          </label>
          <label>
            Maximum debt-to-income ratio <span className="field-unit">ratio from 0.01 to 1</span>
            <input
              type="number"
              min="0.01"
              max="1"
              step="0.01"
              required
              value={policies.maximum_debt_to_income}
              onChange={(event) => setPolicies({ ...policies, maximum_debt_to_income: Number(event.target.value) })}
            />
            <small>Monthly debt divided by monthly income.</small>
          </label>
          <label>
            Minimum employment duration <span className="field-unit">months</span>
            <input
              type="number"
              min="0"
              max="1200"
              required
              value={policies.minimum_employment_months}
              onChange={(event) => setPolicies({ ...policies, minimum_employment_months: Number(event.target.value) })}
            />
            <small>Below this threshold, human review is required.</small>
          </label>
          <label>
            Evidence freshness limit <span className="field-unit">days</span>
            <input
              type="number"
              min="1"
              max="3650"
              required
              value={policies.max_evidence_age_days}
              onChange={(event) => setPolicies({ ...policies, max_evidence_age_days: Number(event.target.value) })}
            />
            <small>Evidence with an observed_at timestamp older than this is flagged stale.</small>
          </label>
          <label className="checkbox-setting">
            <input
              type="checkbox"
              checked={policies.reject_on_poor_payment_history}
              onChange={(event) =>
                setPolicies({ ...policies, reject_on_poor_payment_history: event.target.checked })
              }
            />
            <span>
              <strong>Reject when payment history is poor</strong>
              <small>When disabled, poor payment history escalates to human review instead of rejecting.</small>
            </span>
          </label>
          <label>
            Change note <span className="optional">Optional</span>
            <input
              type="text"
              maxLength={300}
              placeholder="Reason for threshold change…"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          {error && <div className="inline-error">{error}</div>}
          <div className="form-actions">
            <button disabled={loading} className="button button-primary">
              {loading ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}
              {loading ? "Saving…" : "Save policy settings"}
            </button>
            <button type="button" disabled={loading} className="button button-quiet" onClick={() => void resetDefaults()}>
              <RotateCcw size={14} /> Reset defaults
            </button>
          </div>
        </form>

        <aside className="panel policy-info">
          <ShieldCheck size={21} />
          <h2>Policy scope & immutability</h2>
          <p>
            These thresholds are demonstration rules, not lending advice. Editing them does not retroactively alter
            historical decisions or stored audit traces.
          </p>
          <div>
            <Fingerprint size={15} />
            <span>Each decision trace embeds an immutable snapshot of the policy version active at evaluation time.</span>
          </div>
        </aside>
      </div>

      <section className="panel evidence-table-panel">
        <div className="panel-heading">
          <div>
            <h2>Policy change history</h2>
            <p>Audit log of threshold updates in your workspace</p>
          </div>
        </div>
        {!history.length ? (
          <div className="empty-inline">No policy changes recorded yet; using default thresholds (v1).</div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Min Income</th>
                  <th>Max DTI</th>
                  <th>Min Tenure</th>
                  <th>Max Age</th>
                  <th>Changed By</th>
                  <th>Note</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <strong>v{entry.version}</strong>
                    </td>
                    <td>${entry.policies.minimum_income}</td>
                    <td>{Math.round(entry.policies.maximum_debt_to_income * 100)}%</td>
                    <td>{entry.policies.minimum_employment_months} mo</td>
                    <td>{entry.policies.max_evidence_age_days} d</td>
                    <td className="muted-cell">{entry.changed_by_email}</td>
                    <td>{entry.note || "—"}</td>
                    <td className="muted-cell">{formatDate(entry.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
