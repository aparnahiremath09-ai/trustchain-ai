export type Outcome = "APPROVE" | "REVIEW" | "REJECT";
export type Verification = "verified" | "unverified" | "stale";

export interface EvidenceInput {
  claim: string;
  value: string;
  source: string;
  verification: Verification;
  reliability: number;
  observed_at?: string | null;
}

export interface TriggeredRule {
  code: string;
  rule: string;
  actual: string | number;
  threshold: string | number;
  effect: "APPROVE" | "REVIEW" | "REJECT";
  explanation: string;
}

export interface ConflictDetail {
  claim: string;
  values: string[];
  status: string;
  sources?: { source: string; value: string; verification: Verification }[];
  explanation?: string;
}

export interface StaleDetail {
  claim: string;
  source: string;
  observed_at?: string | null;
  age_days?: number | null;
  max_age_days: number;
  reason: string;
  explanation: string;
}

export interface DecisionAnalysis {
  outcome: Outcome;
  confidence: number;
  explanation: string;
  evidence_completeness: number;
  conflicts: ConflictDetail[];
  missing_information: string[];
  missing_details?: { item: string; explanation: string }[];
  negative_evidence: string[];
  unverified_evidence: string[];
  unverified_details?: { claim: string; source: string; explanation: string }[];
  stale_evidence: string[];
  stale_details?: StaleDetail[];
  policy_rules: string[];
  triggered_rules?: TriggeredRule[];
  reason_codes: string[];
  uncertainty_factors: string[];
  debt_to_income: number;
  freshness_policy_days?: number;
}

export interface ReplaySummary {
  outcome_changed: boolean;
  old_outcome: Outcome;
  new_outcome: Outcome;
  old_confidence: number;
  new_confidence: number;
  confidence_delta: number;
  parent_version?: number;
  new_version?: number;
  note?: string;
  evidence_changes: {
    added: EvidenceInput[];
    removed: EvidenceInput[];
    modified: {
      claim: string;
      source: string;
      changed_fields: string[];
      previous: EvidenceInput;
      current: EvidenceInput;
    }[];
  };
  conflicts_delta: {
    old_count: number;
    new_count: number;
    resolved: string[];
    introduced: string[];
    persisting: string[];
  };
  change_reasons: string[];
  summary: string;
}

export interface Decision {
  id: string;
  parent_decision_id?: string | null;
  root_decision_id?: string;
  version?: number;
  created_at: string;
  outcome: Outcome;
  confidence: number;
  explanation: string;
  inputs: DecisionInputs;
  analysis: DecisionAnalysis;
  trace_hash: string;
  replay_summary?: ReplaySummary | null;
  has_feedback: boolean;
}

export interface DecisionInputs {
  monthly_income: number;
  monthly_debt: number;
  requested_loan: number;
  employment_months: number;
  payment_history: "good" | "mixed" | "poor" | "unknown";
  evidence: EvidenceInput[];
  scenario?: string;
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  payment_history: DecisionInputs["payment_history"];
  evidence: EvidenceInput[];
}

export interface ClassMetrics {
  support: number;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface Evaluation {
  total_decisions: number;
  decision_counts: Record<Outcome, number>;
  average_confidence: number | null;
  unresolved_conflicts: number;
  awaiting_feedback: number;
  evaluated_records: number;
  accuracy: number | null;
  confidence_distribution: { range: string; count: number }[];
}

export interface BenchmarkReport {
  dataset_version: string;
  reference_time: string;
  total_cases: number;
  correct_predictions: number;
  accuracy: number;
  macro_f1: number;
  per_class: Record<Outcome, ClassMetrics>;
  confusion_matrix: Record<Outcome, Record<Outcome, number>>;
  conflict_detection: {
    tp: number;
    fp: number;
    fn: number;
    tn: number;
    precision: number;
    recall: number;
    f1: number;
  };
  confidence_comparison: {
    not_calibrated_probability: boolean;
    note: string;
    mean_confidence_matched: number | null;
    mean_confidence_mismatched: number | null;
    by_band: {
      range: string;
      count: number;
      mean_heuristic_confidence: number | null;
      empirical_match_rate: number | null;
    }[];
  };
  cases: {
    id: string;
    label: string;
    expected_outcome: Outcome;
    predicted_outcome: Outcome;
    matched: boolean;
    expected_has_conflict: boolean;
    predicted_has_conflict: boolean;
    confidence: number;
    reason_codes: string[];
  }[];
}

export interface AuditEvent {
  id: number;
  decision_id: string | null;
  record_id: string;
  event_type: string;
  description: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface EvidenceRecord extends EvidenceInput {
  id: string;
  decision_id: string;
}

export interface GraphNode {
  id: string;
  type: "decision" | "source" | "claim" | "conflict" | "policy";
  label: string;
  data: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
}

export interface FeedbackRecord {
  id: string;
  decision_id: string;
  actual_outcome: Outcome;
  predicted_outcome: Outcome;
  matches_prediction: boolean;
  factors: string[];
  note: string;
  created_at: string;
}

export interface Calibration {
  id: number;
  evaluated_records: number;
  accuracy: number | null;
  mean_confidence: number | null;
  created_at: string;
}

export interface Policies {
  minimum_income: number;
  maximum_debt_to_income: number;
  minimum_employment_months: number;
  reject_on_poor_payment_history: boolean;
  max_evidence_age_days: number;
}

export interface PolicyHistoryEntry {
  id: number;
  version: number;
  policies: Policies;
  changed_by_email: string;
  note: string;
  created_at: string;
}

export interface SessionUser {
  id?: string;
  name: string;
  email: string;
  initials: string;
  role: string;
  created_at?: string | null;
}

export interface ProfileStats {
  total_decisions: number;
  total_replays: number;
  total_feedback: number;
  active_sessions: number;
}

export interface ActiveSession {
  id: string;
  created_at: string;
  expires_at: string;
  is_current: boolean;
}

export interface AuthResponse {
  authenticated: boolean;
  token: string;
  user: SessionUser;
}

export interface AuthConfig {
  demo_enabled: boolean;
  demo_email: string | null;
  environment: string;
}
