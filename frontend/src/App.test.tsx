import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { BenchmarkReport, Decision, Evaluation, Scenario } from "./types";

const mocks = vi.hoisted(() => ({
  health: vi.fn(),
  authConfig: vi.fn(),
  evaluation: vi.fn(),
  decisions: vi.fn(),
  events: vi.fn(),
  scenarios: vi.fn(),
  createDecision: vi.fn(),
  replayDecision: vi.fn(),
  replays: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  me: vi.fn(),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  sessions: vi.fn(),
  revokeSession: vi.fn(),
  logout: vi.fn(),
  graph: vi.fn(),
  evidence: vi.fn(),
  feedback: vi.fn(),
  submitFeedback: vi.fn(),
  policies: vi.fn(),
  updatePolicies: vi.fn(),
  policyHistory: vi.fn(),
  calibrations: vi.fn(),
  calibrate: vi.fn(),
  benchmark: vi.fn(),
  evaluationReport: vi.fn(),
  syntheticDataset: vi.fn(),
  trace: vi.fn(),
}));
vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      health: mocks.health,
      authConfig: mocks.authConfig,
      evaluation: mocks.evaluation,
      decisions: mocks.decisions,
      events: mocks.events,
      scenarios: mocks.scenarios,
      createDecision: mocks.createDecision,
      replayDecision: mocks.replayDecision,
      replays: mocks.replays,
      login: mocks.login,
      register: mocks.register,
      me: mocks.me,
      updateProfile: mocks.updateProfile,
      changePassword: mocks.changePassword,
      sessions: mocks.sessions,
      revokeSession: mocks.revokeSession,
      logout: mocks.logout,
      graph: mocks.graph,
      evidence: mocks.evidence,
      feedback: mocks.feedback,
      submitFeedback: mocks.submitFeedback,
      policies: mocks.policies,
      updatePolicies: mocks.updatePolicies,
      policyHistory: mocks.policyHistory,
      calibrations: mocks.calibrations,
      calibrate: mocks.calibrate,
      benchmark: mocks.benchmark,
      evaluationReport: mocks.evaluationReport,
      syntheticDataset: mocks.syntheticDataset,
      trace: mocks.trace,
    },
  };
});

const emptyEvaluation: Evaluation = {
  total_decisions: 0,
  decision_counts: { APPROVE: 0, REVIEW: 0, REJECT: 0 },
  average_confidence: null,
  unresolved_conflicts: 0,
  awaiting_feedback: 0,
  evaluated_records: 0,
  accuracy: null,
  confidence_distribution: [],
};
const conflictingScenario: Scenario = {
  id: "conflicting",
  name: "Conflicting evidence",
  description: "Two sources disagree about employment status.",
  payment_history: "good",
  evidence: [
    { claim: "identity", value: "verified", source: "Synthetic registry", verification: "verified", reliability: 0.9 },
    { claim: "employment", value: "active", source: "Employer record", verification: "verified", reliability: 0.9 },
    { claim: "employment", value: "inactive", source: "Payroll record", verification: "verified", reliability: 0.8 },
  ],
};
const reviewDecision: Decision = {
  id: "decision-review-1",
  version: 1,
  created_at: "2026-01-01T00:00:00Z",
  outcome: "REVIEW",
  confidence: 0.72,
  explanation: "Human review required due to 1 evidence conflict(s).",
  inputs: {
    monthly_income: 5200,
    monthly_debt: 650,
    requested_loan: 18000,
    employment_months: 30,
    payment_history: "good",
    evidence: conflictingScenario.evidence,
    scenario: "conflicting",
  },
  analysis: {
    outcome: "REVIEW",
    confidence: 0.72,
    explanation: "Human review required due to 1 evidence conflict(s).",
    evidence_completeness: 1,
    conflicts: [{ claim: "employment", values: ["active", "inactive"], status: "unresolved" }],
    missing_information: [],
    negative_evidence: [],
    unverified_evidence: [],
    stale_evidence: [],
    policy_rules: [],
    reason_codes: ["manual_review_required"],
    uncertainty_factors: ["Conflicting 'employment' claims across sources."],
    debt_to_income: 0.125,
  },
  trace_hash: "a".repeat(64),
  has_feedback: false,
};

const replayedApproveDecision: Decision = {
  ...reviewDecision,
  id: "decision-approve-2",
  parent_decision_id: "decision-review-1",
  root_decision_id: "decision-review-1",
  version: 2,
  outcome: "APPROVE",
  confidence: 0.88,
  explanation: "Approved: all policy thresholds met with verified, fresh, and consistent evidence.",
  replay_summary: {
    outcome_changed: true,
    old_outcome: "REVIEW",
    new_outcome: "APPROVE",
    old_confidence: 0.72,
    new_confidence: 0.88,
    confidence_delta: 0.16,
    parent_version: 1,
    new_version: 2,
    evidence_changes: {
      added: [],
      removed: [],
      modified: [
        {
          claim: "employment",
          source: "Payroll record",
          changed_fields: ["value"],
          previous: conflictingScenario.evidence[2],
          current: { ...conflictingScenario.evidence[2], value: "active" },
        },
      ],
    },
    conflicts_delta: {
      old_count: 1,
      new_count: 0,
      resolved: ["employment"],
      introduced: [],
      persisting: [],
    },
    change_reasons: ["Updated 1 existing evidence item(s): employment (Payroll record).", "Resolved conflict(s) on: employment."],
    summary: "Recommendation changed from REVIEW to APPROVE.",
  },
};

const sampleBenchmark: BenchmarkReport = {
  dataset_version: "1.0",
  reference_time: "2026-12-01T00:00:00Z",
  total_cases: 24,
  correct_predictions: 24,
  accuracy: 1,
  macro_f1: 1,
  per_class: {
    APPROVE: { support: 6, tp: 6, fp: 0, fn: 0, precision: 1, recall: 1, f1: 1 },
    REVIEW: { support: 12, tp: 12, fp: 0, fn: 0, precision: 1, recall: 1, f1: 1 },
    REJECT: { support: 6, tp: 6, fp: 0, fn: 0, precision: 1, recall: 1, f1: 1 },
  },
  confusion_matrix: {
    APPROVE: { APPROVE: 6, REVIEW: 0, REJECT: 0 },
    REVIEW: { APPROVE: 0, REVIEW: 12, REJECT: 0 },
    REJECT: { APPROVE: 0, REVIEW: 0, REJECT: 6 },
  },
  conflict_detection: { tp: 5, fp: 0, fn: 0, tn: 19, precision: 1, recall: 1, f1: 1 },
  confidence_comparison: {
    not_calibrated_probability: true,
    note: "Heuristic confidence scores reflect evidence completeness and consistency only; they are not calibrated probabilities.",
    mean_confidence_matched: 0.82,
    mean_confidence_mismatched: null,
    by_band: [{ range: "70–84%", count: 10, mean_heuristic_confidence: 0.78, empirical_match_rate: 1 }],
  },
  cases: [],
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("trustchain-auth", JSON.stringify({
    token: "test-token",
    user: {
      name: "Demo Analyst",
      email: "analyst@trustchain.ai",
      initials: "DA",
      role: "Decision auditor",
    },
  }));
  mocks.health.mockResolvedValue({ status: "ok" });
  mocks.authConfig.mockResolvedValue({ demo_enabled: true, demo_email: "analyst@trustchain.ai", environment: "development" });
  mocks.evaluation.mockResolvedValue(emptyEvaluation);
  mocks.decisions.mockResolvedValue([]);
  mocks.events.mockResolvedValue([]);
  mocks.scenarios.mockResolvedValue([conflictingScenario]);
  mocks.graph.mockResolvedValue({ nodes: [], edges: [] });
  mocks.evidence.mockResolvedValue([]);
  mocks.feedback.mockResolvedValue([]);
  mocks.calibrations.mockResolvedValue([]);
  mocks.benchmark.mockResolvedValue(sampleBenchmark);
  mocks.policyHistory.mockResolvedValue([]);
  mocks.replays.mockResolvedValue([reviewDecision]);
  mocks.policies.mockResolvedValue({
    version: "configurable-1",
    policies: {
      minimum_income: 1800,
      maximum_debt_to_income: 0.45,
      minimum_employment_months: 6,
      reject_on_poor_payment_history: true,
      max_evidence_age_days: 90,
    },
  });
  mocks.logout.mockResolvedValue({ authenticated: false });
  mocks.me.mockResolvedValue({
    authenticated: true,
    user: {
      name: "Demo Analyst",
      email: "analyst@trustchain.ai",
      initials: "DA",
      role: "Decision auditor",
    },
    stats: { total_decisions: 0, total_replays: 0, total_feedback: 0, active_sessions: 1 },
  });
  mocks.sessions.mockResolvedValue([]);
  mocks.createDecision.mockReset();
  mocks.replayDecision.mockReset();
  mocks.login.mockReset();
  mocks.register.mockReset();
  mocks.submitFeedback.mockReset();
});

describe("TrustChain application shell", () => {
  it("requires sign-in and signs in with the demo account", async () => {
    localStorage.clear();
    mocks.login.mockResolvedValue({
      authenticated: true,
      token: "demo-token",
      user: { name: "Demo Analyst", email: "analyst@trustchain.ai", initials: "DA", role: "Decision auditor" },
    });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "TrustChain123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Decision auditing workspace")).toBeInTheDocument();
    expect(localStorage.getItem("trustchain-auth")).toContain("demo-token");
  });

  it("supports creating a new auditor account", async () => {
    localStorage.clear();
    mocks.register.mockResolvedValue({
      authenticated: true,
      token: "new-user-token",
      user: { name: "Alex Rivera", email: "alex@trustchain.ai", initials: "AR", role: "Decision auditor" },
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("tab", { name: "Create account" }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Alex Rivera" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "alex@trustchain.ai" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "StrongPass123!" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "StrongPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect((await screen.findAllByText("Alex Rivera")).length).toBeGreaterThan(0);
    expect(mocks.register).toHaveBeenCalledWith("Alex Rivera", "alex@trustchain.ai", "StrongPass123!", true);
  });

  it("shows a real-data empty state when no decisions exist", async () => {
    render(<App />);
    expect(await screen.findByText("No decisions recorded yet")).toBeInTheDocument();
    expect(screen.getByText("Decision auditing workspace")).toBeInTheDocument();
  });

  it("submits a selected conflict scenario and presents it as REVIEW", async () => {
    mocks.createDecision.mockResolvedValue(reviewDecision);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Decision workspace" }));
    fireEvent.change(screen.getByLabelText("Load synthetic scenario"), { target: { value: "conflicting" } });
    fireEvent.click(screen.getByRole("button", { name: "Run analysis" }));
    expect(await screen.findByText(/Human review required/i)).toBeInTheDocument();
    expect(screen.getAllByText("REVIEW").length).toBeGreaterThan(0);
    expect(mocks.createDecision).toHaveBeenCalledWith(expect.objectContaining({ scenario: "conflicting" }));
  });

  it("replays a decision and renders comparison diff", async () => {
    mocks.decisions.mockResolvedValueOnce([reviewDecision]).mockResolvedValueOnce([replayedApproveDecision, reviewDecision]);
    mocks.replayDecision.mockResolvedValue(replayedApproveDecision);
    mocks.replays.mockResolvedValue([reviewDecision, replayedApproveDecision]);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Decision replay" }));
    expect(await screen.findByRole("button", { name: "Run replay analysis" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run replay analysis" }));
    expect(await screen.findByText(/Recommendation changed from REVIEW to APPROVE/i)).toBeInTheDocument();
    expect(screen.getByText(/Resolved conflict\(s\) on: employment/i)).toBeInTheDocument();
  });

  it("advances pending selection cleanly after submitting outcome feedback", async () => {
    mocks.decisions.mockResolvedValueOnce([reviewDecision]).mockResolvedValueOnce([{ ...reviewDecision, has_feedback: true }]);
    mocks.submitFeedback.mockResolvedValue({ matches_prediction: true, possible_factors: ["inconclusive_attribution"] });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /Outcome feedback/i }));
    expect(await screen.findByRole("button", { name: "Save outcome feedback" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save outcome feedback" }));
    await waitFor(() => {
      expect(screen.getByText(/No decisions awaiting feedback/i)).toBeInTheDocument();
    });
  });

  it("displays synthetic benchmark metrics on Model evaluation", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Model evaluation" }));
    expect(await screen.findByText("Synthetic rule-coverage benchmark")).toBeInTheDocument();
    expect(screen.getByText(/24\/24 labelled cases/)).toBeInTheDocument();
  });

  it("loads and resets policy settings", async () => {
    mocks.updatePolicies.mockResolvedValue({
      version: "configurable-2",
      policies: {
        minimum_income: 1800,
        maximum_debt_to_income: 0.45,
        minimum_employment_months: 6,
        reject_on_poor_payment_history: true,
        max_evidence_age_days: 90,
      },
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Policy settings" }));
    expect(await screen.findByRole("button", { name: "Save policy settings" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset defaults" }));
    await waitFor(() => {
      expect(mocks.updatePolicies).toHaveBeenCalled();
    });
  });

  it("opens Profile & account page and updates user profile", async () => {
    mocks.updateProfile.mockResolvedValue({
      authenticated: true,
      user: {
        name: "Senior Analyst",
        email: "analyst@trustchain.ai",
        initials: "SA",
        role: "Lead auditor",
      },
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Profile & account" }));
    expect(await screen.findByRole("heading", { name: "Profile & security" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Senior Analyst" } });
    fireEvent.change(screen.getByLabelText("Role / title"), { target: { value: "Lead auditor" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => {
      expect(mocks.updateProfile).toHaveBeenCalledWith("Senior Analyst", "Lead auditor");
    });
  });
});
