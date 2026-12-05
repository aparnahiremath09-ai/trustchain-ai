import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BrainCircuit,
  ChevronDown,
  CircleHelp,
  Check,
  Fingerprint,
  Gauge,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import "@xyflow/react/dist/style.css";
import {
  ApiError,
  api,
  clearStoredAuth,
  readStoredAuth,
  setUnauthorizedListener,
} from "./api";
import { AuditTrailPage } from "./components/AuditTrailPage";
import { EvaluationPage } from "./components/EvaluationPage";
import { EvidenceExplorerPage } from "./components/EvidenceExplorerPage";
import { FeedbackPage } from "./components/FeedbackPage";
import { OverviewPage } from "./components/OverviewPage";
import { PolicyPage } from "./components/PolicyPage";
import { ProfilePage } from "./components/ProfilePage";
import { ReplayPage } from "./components/ReplayPage";
import { OutcomeTag, type Page } from "./components/SharedUI";
import { SignIn } from "./components/SignIn";
import { WorkspacePage } from "./components/WorkspacePage";
import type { AuditEvent, Decision, Evaluation, Scenario, SessionUser } from "./types";

const pageNames: Record<Page, string> = {
  overview: "Overview",
  workspace: "Decision workspace",
  replay: "Decision replay",
  evidence: "Evidence explorer",
  audit: "Audit trail",
  feedback: "Outcome feedback",
  evaluation: "Model evaluation",
  policies: "Policy settings",
  profile: "Profile & account",
};

const navItems = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, group: "Workspace" },
  { id: "workspace", label: "Decision workspace", icon: BrainCircuit, group: "Workspace" },
  { id: "replay", label: "Decision replay", icon: History, group: "Workspace" },
  { id: "evidence", label: "Evidence explorer", icon: Network, group: "Governance" },
  { id: "audit", label: "Audit trail", icon: Fingerprint, group: "Governance" },
  { id: "feedback", label: "Outcome feedback", icon: Activity, group: "Learning" },
  { id: "evaluation", label: "Model evaluation", icon: Gauge, group: "Learning" },
  { id: "policies", label: "Policy settings", icon: Settings2, group: "Administration" },
  { id: "profile", label: "Profile & account", icon: UserCheck, group: "Administration" },
] as const;

function TrustChainApp({
  user,
  onUserUpdated,
  onSignOut,
}: {
  user: SessionUser;
  onUserUpdated: (user: SessionUser) => void;
  onSignOut: (notice?: string) => void;
}) {
  const [page, setPage] = useState<Page>("overview");
  const [mobileNav, setMobileNav] = useState(false);
  const [health, setHealth] = useState<"checking" | "online" | "offline">("checking");
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [focusDecision, setFocusDecision] = useState("");
  const [quickScenarioId, setQuickScenarioId] = useState("");
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const [healthResult, stats, recent, audit, availableScenarios] = await Promise.all([
        api.health(),
        api.evaluation(),
        api.decisions(),
        api.events(),
        api.scenarios(),
      ]);
      setHealth(healthResult.status === "ok" ? "online" : "offline");
      setEvaluation(stats);
      setDecisions(recent);
      setEvents(audit);
      setScenarios(availableScenarios);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        return;
      }
      setHealth("offline");
      setError(reason instanceof Error ? reason.message : "Unable to load application data.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      } else if (event.key === "Escape") {
        setSearchFocused(false);
        setWorkspaceMenuOpen(false);
        setHelpOpen(false);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const showMessage = (text: string) => {
    setMessage(text);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setMessage("");
      toastTimerRef.current = null;
    }, 3800);
  };

  const onDecisionCreated = async (item: Decision) => {
    setFocusDecision(item.id);
    await refresh();
    showMessage(`Decision ${item.id.slice(0, 8)} (v${item.version ?? 1}) recorded.`);
  };

  const matchingDecisions = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];
    return decisions
      .filter(
        (decision) =>
          decision.id.toLowerCase().includes(normalized) ||
          decision.outcome.toLowerCase().includes(normalized) ||
          (decision.inputs.scenario ?? "").toLowerCase().includes(normalized),
      )
      .slice(0, 5);
  }, [decisions, query]);

  const openMatchingDecision = (id: string) => {
    setFocusDecision(id);
    setPage("audit");
    setQuery("");
    setSearchFocused(false);
  };

  const launchScenario = (scenarioId: string) => {
    setQuickScenarioId(scenarioId);
    setPage("workspace");
  };

  return (
    <div className="app-shell min-h-screen">
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <ShieldCheck size={19} strokeWidth={2.2} />
          </div>
          <div>
            <strong>
              TrustChain <span>AI</span>
            </strong>
            <small>Decision auditing workspace</small>
          </div>
          <button
            type="button"
            className="icon-button mobile-close"
            onClick={() => setMobileNav(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <div className="workspace-switch-wrap">
          <button
            type="button"
            className="workspace-switch"
            onClick={() => setWorkspaceMenuOpen((open) => !open)}
            aria-expanded={workspaceMenuOpen}
          >
            <div className="workspace-icon">{user.initials}</div>
            <div>
              <strong>{user.name}</strong>
              <small>Private workspace</small>
            </div>
            <ChevronDown size={15} className={workspaceMenuOpen ? "rotated" : ""} />
          </button>
          {workspaceMenuOpen && (
            <div className="workspace-popover">
              <div className="workspace-popover-meta">
                <span>Signed in as</span>
                <strong>{user.email}</strong>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPage("profile");
                  setWorkspaceMenuOpen(false);
                  setMobileNav(false);
                }}
              >
                <UserCheck size={14} /> Profile & account
              </button>
              <button
                type="button"
                onClick={() => {
                  setPage("policies");
                  setWorkspaceMenuOpen(false);
                  setMobileNav(false);
                }}
              >
                <Settings2 size={14} /> Policy settings
              </button>
            </div>
          )}
        </div>

        <nav className="side-nav" aria-label="Main navigation">
          {(["Workspace", "Governance", "Learning", "Administration"] as const).map((group) => (
            <section key={group} className="nav-group">
              <p>{group}</p>
              {navItems
                .filter((item) => item.group === group)
                .map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    data-nav={id}
                    onClick={() => {
                      setPage(id);
                      setMobileNav(false);
                    }}
                    className={`nav-link ${page === id ? "active" : ""}`}
                    aria-current={page === id ? "page" : undefined}
                  >
                    <Icon size={17} strokeWidth={1.85} />
                    <span>{label}</span>
                    {id === "feedback" && evaluation && evaluation.awaiting_feedback > 0 && (
                      <span className="nav-count">{evaluation.awaiting_feedback}</span>
                    )}
                  </button>
                ))}
            </section>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button type="button" className="sidebar-help" onClick={() => setHelpOpen(true)}>
            <CircleHelp size={16} />
            <span>Decision support guide</span>
            <span className="info-dot">i</span>
          </button>
          <div className="profile-block">
            <button
              type="button"
              className="profile-trigger"
              onClick={() => {
                setPage("profile");
                setMobileNav(false);
              }}
              title="Open profile & security"
            >
              <div className="avatar">{user.initials}</div>
              <div>
                <strong>{user.name}</strong>
                <small>{user.role}</small>
              </div>
            </button>
            <button
              type="button"
              className="icon-button signout-icon-btn"
              onClick={() => onSignOut()}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>
      {mobileNav && (
        <button
          type="button"
          className="nav-backdrop"
          onClick={() => setMobileNav(false)}
          aria-label="Close navigation overlay"
        />
      )}

      <main className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu"
              onClick={() => setMobileNav(true)}
              aria-label="Open navigation"
            >
              <Menu size={19} />
            </button>
            <div className="breadcrumbs">
              <span>TrustChain AI</span>
              <span className="crumb-slash">/</span>
              <strong>{pageNames[page]}</strong>
            </div>
            <div className="topbar-quick-links" aria-label="Quick navigation">
              <button
                type="button"
                className={`quick-tab ${page === "overview" ? "active" : ""}`}
                onClick={() => setPage("overview")}
              >
                Overview
              </button>
              <button
                type="button"
                className={`quick-tab ${page === "workspace" ? "active" : ""}`}
                onClick={() => setPage("workspace")}
              >
                Workspace
              </button>
              <button
                type="button"
                className={`quick-tab ${page === "replay" ? "active" : ""}`}
                onClick={() => setPage("replay")}
              >
                Replay
              </button>
              <button
                type="button"
                className={`quick-tab ${page === "audit" ? "active" : ""}`}
                onClick={() => setPage("audit")}
              >
                Audit
              </button>
            </div>
          </div>

          <div className="topbar-actions">
            <div className="search-wrap">
              <form
                className="search-box"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (matchingDecisions[0]) openMatchingDecision(matchingDecisions[0].id);
                }}
              >
                <Search size={15} />
                <input
                  ref={searchInput}
                  value={query}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSearchFocused(true);
                  }}
                  placeholder="Search ID, outcome, scenario…"
                  aria-label="Search decisions by ID"
                />
                {query && matchingDecisions[0] && (
                  <button type="submit" className="search-result" title="Open matching decision">
                    Open <ArrowUpRight size={13} />
                  </button>
                )}
                <kbd>Ctrl K</kbd>
              </form>
              {searchFocused && query.trim() && (
                <div className="search-dropdown">
                  {matchingDecisions.length ? (
                    matchingDecisions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="search-dropdown-item"
                        onMouseDown={() => openMatchingDecision(item.id)}
                      >
                        <span>
                          #{item.id.slice(0, 8)} · v{item.version ?? 1}
                        </span>
                        <OutcomeTag outcome={item.outcome} />
                      </button>
                    ))
                  ) : (
                    <div className="search-dropdown-empty">No matching decisions found.</div>
                  )}
                </div>
              )}
            </div>

            <div className={`connection ${health}`}>
              <i />
              {health === "checking" ? "Checking API" : health === "online" ? "API connected" : "API unavailable"}
            </div>
            <button
              type="button"
              className="icon-button refresh-button"
              onClick={() => void refresh()}
              disabled={refreshing}
              aria-label="Refresh data"
              title="Refresh data"
            >
              <RefreshCw size={16} className={refreshing ? "spin" : ""} />
            </button>
            <button
              type="button"
              className={`topbar-profile-pill ${page === "profile" ? "active" : ""}`}
              onClick={() => setPage("profile")}
              aria-label="Open profile page"
              title={`${user.name} · Profile & account`}
            >
              <span className="avatar-sm">{user.initials}</span>
              <span className="profile-pill-name">{user.name.split(" ")[0]}</span>
            </button>
          </div>
        </header>

        <div className="content-area">
          {error && (
            <div className="error-banner" role="alert">
              <AlertTriangle size={18} />
              <span>{error}</span>
              <button type="button" onClick={() => void refresh()}>
                Retry
              </button>
            </div>
          )}
          {health === "offline" && (
            <div className="offline-note">
              <ShieldAlert size={16} /> Backend is unavailable. Metrics and records are not replaced with sample data.
            </div>
          )}

          {page === "overview" && (
            <OverviewPage
              evaluation={evaluation}
              decisions={decisions}
              events={events}
              scenarios={scenarios}
              setPage={setPage}
              setFocusDecision={setFocusDecision}
              onLaunchScenario={launchScenario}
            />
          )}
          {page === "workspace" && (
            <WorkspacePage
              scenarios={scenarios}
              initialScenarioId={quickScenarioId}
              onScenarioConsumed={() => setQuickScenarioId("")}
              onCreated={onDecisionCreated}
              showMessage={showMessage}
              setPage={setPage}
              setFocusDecision={setFocusDecision}
            />
          )}
          {page === "replay" && (
            <ReplayPage
              decisions={decisions}
              focusDecision={focusDecision}
              onReplayed={onDecisionCreated}
              onInspectTrace={(id) => {
                setFocusDecision(id);
                setPage("audit");
              }}
            />
          )}
          {page === "evidence" && <EvidenceExplorerPage decisions={decisions} focusDecision={focusDecision} />}
          {page === "audit" && (
            <AuditTrailPage
              events={events}
              decisions={decisions}
              focusDecision={focusDecision}
              onReplay={(id) => {
                setFocusDecision(id);
                setPage("replay");
              }}
            />
          )}
          {page === "feedback" && (
            <FeedbackPage
              decisions={decisions}
              focusDecision={focusDecision}
              onUpdated={refresh}
              showMessage={showMessage}
            />
          )}
          {page === "evaluation" && (
            <EvaluationPage evaluation={evaluation} onUpdated={refresh} showMessage={showMessage} />
          )}
          {page === "policies" && <PolicyPage showMessage={showMessage} onUpdated={refresh} />}
          {page === "profile" && (
            <ProfilePage
              user={user}
              onUserUpdated={onUserUpdated}
              onSignOut={() => onSignOut()}
              showMessage={showMessage}
            />
          )}
        </div>
      </main>

      {helpOpen && (
        <div className="help-modal-backdrop" role="dialog" aria-modal="true" aria-label="Decision support guide">
          <div className="help-modal panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">HOW TRUSTCHAIN WORKS</span>
                <h2>Decision support guide</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close guide"
              >
                <X size={17} />
              </button>
            </div>
            <div className="help-modal-body">
              <div>
                <strong>1. Deterministic Rules & Evidence Freshness</strong>
                <p>
                  Assessments evaluate income, debt-to-income, employment tenure, payment history, source
                  contradictions, and evidence timestamps (`observed_at`).
                </p>
              </div>
              <div>
                <strong>2. Heuristic Confidence (Not a Probability)</strong>
                <p>
                  Confidence summarizes evidence reliability, verification status, conflicts, and completeness. It is
                  not calibrated against real lending outcomes.
                </p>
              </div>
              <div>
                <strong>3. Decision Replay & SHA-256 Traces</strong>
                <p>
                  Replaying a decision creates a revised version (`v2+`) while keeping the original `v1` trace intact.
                  SHA-256 detects accidental changes against a trusted copy; it does not guarantee tamper-proof
                  storage.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {message && (
        <div className="toast" role="status">
          <Check size={17} />
          {message}
        </div>
      )}
    </div>
  );
}

function App() {
  const [user, setUser] = useState<SessionUser | null>(() => readStoredAuth()?.user ?? null);
  const [authNotice, setAuthNotice] = useState("");

  useEffect(() => {
    setUnauthorizedListener((detail) => {
      setUser(null);
      setAuthNotice(detail || "Your session has expired. Please sign in again.");
    });
    return () => setUnauthorizedListener(null);
  }, []);

  const signOut = (notice = "") => {
    const stored = readStoredAuth();
    if (stored?.token) {
      void api.logout().catch(() => {});
    }
    clearStoredAuth();
    setAuthNotice(notice);
    setUser(null);
  };

  return user ? (
    <TrustChainApp user={user} onUserUpdated={setUser} onSignOut={signOut} />
  ) : (
    <SignIn
      notice={authNotice}
      onAuthenticated={(authenticatedUser) => {
        setAuthNotice("");
        setUser(authenticatedUser);
      }}
    />
  );
}

export default App;
