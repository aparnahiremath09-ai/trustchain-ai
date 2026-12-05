import type {
  ActiveSession,
  AuditEvent,
  AuthConfig,
  AuthResponse,
  BenchmarkReport,
  Calibration,
  Decision,
  DecisionInputs,
  Evaluation,
  EvidenceInput,
  EvidenceRecord,
  FeedbackRecord,
  GraphEdge,
  GraphNode,
  Outcome,
  Policies,
  PolicyHistoryEntry,
  ProfileStats,
  Scenario,
  SessionUser,
} from "./types";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000/api";
const AUTH_STORAGE_KEY = "trustchain-auth";
const LEGACY_SESSION_KEY = "trustchain-session";

export interface StoredAuth {
  token: string;
  user: SessionUser;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

let unauthorizedListener: ((message: string) => void) | null = null;

export function setUnauthorizedListener(listener: ((message: string) => void) | null): void {
  unauthorizedListener = listener;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isValidUser(value: unknown): value is SessionUser {
  return (
    isRecord(value) &&
    typeof value.email === "string" &&
    typeof value.name === "string" &&
    typeof value.initials === "string" &&
    typeof value.role === "string"
  );
}

function parseStoredAuth(raw: string | null): StoredAuth | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed) && typeof parsed.token === "string" && isValidUser(parsed.user)) {
      return { token: parsed.token, user: parsed.user };
    }
    if (isValidUser(parsed)) {
      return { token: "", user: parsed };
    }
  } catch {
    return null;
  }
  return null;
}

function getStorage(kind: "local" | "session"): Storage | null {
  try {
    const candidate = kind === "local" ? window.localStorage : window.sessionStorage;
    if (candidate && typeof candidate.getItem === "function" && typeof candidate.setItem === "function") {
      return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

export function readStoredAuth(): StoredAuth | null {
  const local = getStorage("local");
  const fromLocal = parseStoredAuth(local?.getItem(AUTH_STORAGE_KEY) ?? null);
  if (fromLocal) return fromLocal;
  const session = getStorage("session");
  const fromSession =
    parseStoredAuth(session?.getItem(AUTH_STORAGE_KEY) ?? null) ??
    parseStoredAuth(session?.getItem(LEGACY_SESSION_KEY) ?? null);
  return fromSession;
}

export function saveStoredAuth(auth: StoredAuth, remember: boolean): void {
  clearStoredAuth();
  const serialized = JSON.stringify(auth);
  const target = getStorage(remember ? "local" : "session") ?? getStorage("session");
  target?.setItem(AUTH_STORAGE_KEY, serialized);
}

export function updateStoredUser(user: SessionUser): void {
  const local = getStorage("local");
  const session = getStorage("session");
  const inLocal = parseStoredAuth(local?.getItem(AUTH_STORAGE_KEY) ?? null);
  if (inLocal) {
    local?.setItem(AUTH_STORAGE_KEY, JSON.stringify({ ...inLocal, user }));
    return;
  }
  const inSession = parseStoredAuth(session?.getItem(AUTH_STORAGE_KEY) ?? null);
  if (inSession) {
    session?.setItem(AUTH_STORAGE_KEY, JSON.stringify({ ...inSession, user }));
  }
}

export function clearStoredAuth(): void {
  const local = getStorage("local");
  const session = getStorage("session");
  local?.removeItem(AUTH_STORAGE_KEY);
  session?.removeItem(AUTH_STORAGE_KEY);
  session?.removeItem(LEGACY_SESSION_KEY);
  session?.removeItem("trustchain-session-memory");
}

async function request<T>(path: string, init?: RequestInit, options?: { skipAuth?: boolean }): Promise<T> {
  const stored = options?.skipAuth ? null : readStoredAuth();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (stored?.token && !headers.Authorization) {
    headers.Authorization = `Bearer ${stored.token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
    });
  } catch {
    throw new Error("Cannot reach the TrustChain API. Check that the backend is running, then retry.");
  }

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const rawDetail = isRecord(body) ? body.detail : null;
    const detail =
      typeof rawDetail === "string"
        ? rawDetail
        : Array.isArray(rawDetail)
          ? rawDetail
              .map((issue) => {
                if (!isRecord(issue)) return "";
                const location = Array.isArray(issue.loc) ? issue.loc.map(String).join(".") : "";
                const message = typeof issue.msg === "string" ? issue.msg : "Invalid value.";
                return location ? `${location}: ${message}` : message;
              })
              .filter(Boolean)
              .join("; ") || `Request failed (${response.status}).`
          : `Request failed (${response.status}).`;

    if (response.status === 401 && !options?.skipAuth && !path.startsWith("/auth/login") && !path.startsWith("/auth/register")) {
      clearStoredAuth();
      unauthorizedListener?.(detail);
    }
    throw new ApiError(detail, response.status);
  }
  return response.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string }>("/health", undefined, { skipAuth: true }),
  authConfig: () => request<AuthConfig>("/auth/config", undefined, { skipAuth: true }),
  login: (email: string, password: string, remember = true) =>
    request<AuthResponse>(
      "/auth/login",
      { method: "POST", body: JSON.stringify({ email, password, remember }) },
      { skipAuth: true },
    ),
  register: (name: string, email: string, password: string, remember = true) =>
    request<AuthResponse>(
      "/auth/register",
      { method: "POST", body: JSON.stringify({ name, email, password, remember }) },
      { skipAuth: true },
    ),
  me: () => request<{ authenticated: boolean; user: SessionUser; stats?: ProfileStats }>("/auth/me"),
  updateProfile: (name: string, role: string) =>
    request<{ authenticated: boolean; user: SessionUser }>("/auth/profile", {
      method: "PUT",
      body: JSON.stringify({ name, role }),
    }),
  changePassword: (current_password: string, new_password: string) =>
    request<{ updated: boolean }>("/auth/password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),
  sessions: () => request<ActiveSession[]>("/auth/sessions"),
  revokeSession: (sessionId: string) =>
    request<{ revoked: boolean }>(`/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }),
  logout: () => request<{ authenticated: boolean }>("/auth/logout", { method: "POST" }),
  decisions: () => request<Decision[]>("/decisions"),
  decision: (id: string) => request<Decision>(`/decisions/${encodeURIComponent(id)}`),
  createDecision: (input: DecisionInputs) =>
    request<Decision>("/decisions", { method: "POST", body: JSON.stringify(input) }),
  replayDecision: (id: string, evidence: EvidenceInput[], note = "") =>
    request<Decision>(`/decisions/${encodeURIComponent(id)}/replay`, {
      method: "POST",
      body: JSON.stringify({ evidence, note }),
    }),
  replays: (id: string) => request<Decision[]>(`/decisions/${encodeURIComponent(id)}/replays`),
  scenarios: () => request<Scenario[]>("/scenarios"),
  evaluation: () => request<Evaluation>("/evaluation"),
  benchmark: () => request<BenchmarkReport>("/evaluation/benchmark"),
  evaluationReport: () => request<Record<string, unknown>>("/evaluation/report"),
  syntheticDataset: () => request<Record<string, unknown>>("/datasets/synthetic"),
  evidence: (decisionId?: string) =>
    request<EvidenceRecord[]>(decisionId ? `/evidence?decision_id=${encodeURIComponent(decisionId)}` : "/evidence"),
  events: () => request<AuditEvent[]>("/audit-events"),
  feedback: () => request<FeedbackRecord[]>("/feedback"),
  graph: (decisionId?: string) =>
    request<{ nodes: GraphNode[]; edges: GraphEdge[] }>(
      decisionId ? `/graph?decision_id=${encodeURIComponent(decisionId)}` : "/graph",
    ),
  trace: (id: string) =>
    request<{ trace: Record<string, unknown>; trace_hash: string }>(`/decisions/${encodeURIComponent(id)}/trace`),
  submitFeedback: (id: string, actual_outcome: Outcome, note: string) =>
    request<{ matches_prediction: boolean; possible_factors: string[] }>(
      `/decisions/${encodeURIComponent(id)}/feedback`,
      { method: "POST", body: JSON.stringify({ actual_outcome, note }) },
    ),
  policies: () => request<{ version: string; policies: Policies }>("/policies"),
  updatePolicies: (policies: Policies, note = "") =>
    request<{ version: string; policies: Policies }>("/policies", {
      method: "PUT",
      body: JSON.stringify({ ...policies, note }),
    }),
  policyHistory: () => request<PolicyHistoryEntry[]>("/policies/history"),
  calibrate: () => request<Calibration>("/evaluation/calibrate", { method: "POST" }),
  calibrations: () => request<Calibration[]>("/evaluation/calibrations"),
};

export function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}
