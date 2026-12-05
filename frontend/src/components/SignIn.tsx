import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertTriangle,
  BookOpenCheck,
  Eye,
  EyeOff,
  Fingerprint,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
} from "lucide-react";
import { api, saveStoredAuth } from "../api";
import type { AuthConfig, SessionUser } from "../types";

interface SignInProps {
  notice?: string;
  onAuthenticated: (user: SessionUser) => void;
}

export function SignIn({ notice = "", onAuthenticated }: SignInProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(import.meta.env.DEV ? "analyst@trustchain.ai" : "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [remember, setRemember] = useState(true);
  const [authConfig, setAuthConfig] = useState<AuthConfig>({
    demo_enabled: import.meta.env.DEV,
    demo_email: import.meta.env.DEV ? "analyst@trustchain.ai" : null,
    environment: import.meta.env.DEV ? "development" : "production",
  });

  useEffect(() => {
    let active = true;
    void api
      .authConfig()
      .then((config) => {
        if (!active) return;
        setAuthConfig(config);
        if (config.demo_enabled && config.demo_email) {
          setEmail((current) => current || config.demo_email || "");
        }
      })
      .catch(() => {
        // Keep safe defaults when backend is unreachable.
      });
    return () => {
      active = false;
    };
  }, []);

  const switchMode = (nextMode: "login" | "register") => {
    setMode(nextMode);
    setError("");
    setPassword("");
    setConfirmPassword("");
    if (nextMode === "register" && authConfig.demo_email && email === authConfig.demo_email) {
      setEmail("");
    } else if (nextMode === "login" && !email.trim() && authConfig.demo_enabled && authConfig.demo_email) {
      setEmail(authConfig.demo_email);
    }
  };

  const useDemoEmail = () => {
    setMode("login");
    if (authConfig.demo_email) {
      setEmail(authConfig.demo_email);
    }
    setError("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }

    if (mode === "register") {
      if (name.trim().length < 2) {
        setError("Enter your full name (at least 2 characters).");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

    setLoading(true);
    try {
      const result =
        mode === "login"
          ? await api.login(trimmedEmail, password, remember)
          : await api.register(name.trim(), trimmedEmail, password, remember);
      saveStoredAuth({ token: result.token, user: result.user }, remember);
      onAuthenticated(result.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="signin-page">
      <section className="signin-product">
        <div className="signin-brand">
          <div className="brand-mark">
            <ShieldCheck size={20} />
          </div>
          <strong>
            TrustChain <span>AI</span>
          </strong>
        </div>
        <div className="signin-product-copy">
          <div className="eyebrow">DECISION GOVERNANCE</div>
          <h1>
            Every decision.
            <br />
            Every signal.
            <br />
            <span>Every reason.</span>
          </h1>
          <p>Audit evidence, conflicts, policy checks, confidence, and outcome history in one traceable workspace.</p>
        </div>
        <div className="signin-assurance">
          <span>
            <ShieldCheck size={15} /> Stored audit trace
          </span>
          <span>
            <Fingerprint size={15} /> Evidence provenance
          </span>
          <span>
            <BookOpenCheck size={15} /> Recorded feedback
          </span>
        </div>
      </section>
      <section className="signin-panel">
        <form className="signin-form" onSubmit={(event) => void submit(event)}>
          <div className="signin-form-heading">
            <div className="signin-lock">
              {mode === "login" ? <LockKeyhole size={18} /> : <UserPlus size={18} />}
            </div>
            <div>
              <h2>{mode === "login" ? "Sign in" : "Create account"}</h2>
              <p>
                {mode === "login"
                  ? "Access the TrustChain AI auditing workspace."
                  : "Register a private auditor workspace account."}
              </p>
            </div>
          </div>

          <div className="signin-tabs" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={`signin-tab ${mode === "login" ? "active" : ""}`}
              onClick={() => switchMode("login")}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={`signin-tab ${mode === "register" ? "active" : ""}`}
              onClick={() => switchMode("register")}
            >
              Create account
            </button>
          </div>

          {notice && !error && (
            <div className="signin-notice" role="status">
              <AlertTriangle size={15} />
              {notice}
            </div>
          )}

          {mode === "register" && (
            <label>
              Full name
              <div className="signin-input">
                <User size={15} />
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="name"
                  placeholder="Alex Rivera"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
            </label>
          )}

          <label>
            Email address
            <div className="signin-input">
              <Mail size={15} />
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="name@trustchain.ai"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
          </label>

          <label>
            Password
            <div className="signin-input">
              <LockKeyhole size={15} />
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder="At least 8 characters"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </label>

          {mode === "register" && (
            <label>
              Confirm password
              <div className="signin-input">
                <LockKeyhole size={15} />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
              </div>
            </label>
          )}

          <div className="signin-options">
            <label className="remember-option">
              <input
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
              />
              <span>Remember this workspace</span>
            </label>
            <span className="demo-only">
              {authConfig.environment === "production" ? "Private workspace" : "Demo environment"}
            </span>
          </div>

          {error && (
            <div className="signin-error" role="alert">
              <AlertTriangle size={15} />
              {error}
            </div>
          )}

          <button className="signin-submit" disabled={loading}>
            {loading ? <LoaderCircle size={16} className="spin" /> : null}
            {loading
              ? mode === "login"
                ? "Signing in…"
                : "Creating account…"
              : mode === "login"
                ? "Sign in"
                : "Create account"}
          </button>

          {mode === "login" && authConfig.demo_enabled && authConfig.demo_email && (
            <div className="demo-credentials">
              <div>
                <span>
                  <strong>Local demo account</strong>
                </span>
                <button type="button" className="text-button" onClick={useDemoEmail}>
                  Use demo email
                </button>
              </div>
              <code>{authConfig.demo_email}</code>
              <code>Configured via TRUSTCHAIN_DEMO_PASSWORD (see README)</code>
            </div>
          )}

          <p className="signin-disclaimer">
            Synthetic decision-support demonstration. Each account has isolated private records. This workspace does not
            provide lending decisions or real credit advice.
          </p>
        </form>
      </section>
    </main>
  );
}
