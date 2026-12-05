import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  BriefcaseBusiness,
  Check,
  Eye,
  EyeOff,
  History,
  KeyRound,
  LoaderCircle,
  LogOut,
  Mail,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";
import { api, formatDate, updateStoredUser } from "../api";
import type { ActiveSession, ProfileStats, SessionUser } from "../types";

interface ProfilePageProps {
  user: SessionUser;
  onUserUpdated: (user: SessionUser) => void;
  onSignOut: () => void;
  showMessage: (message: string) => void;
}

export function ProfilePage({ user, onUserUpdated, onSignOut, showMessage }: ProfilePageProps) {
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState(user.role);
  const [stats, setStats] = useState<ProfileStats | null>(null);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  const loadAccount = useCallback(async () => {
    try {
      const [meRes, sessionRows] = await Promise.all([api.me(), api.sessions()]);
      if (meRes.stats) setStats(meRes.stats);
      setSessions(sessionRows);
      updateStoredUser(meRes.user);
      setName((current) => (current === user.name ? meRes.user.name : current));
      setRole((current) => (current === user.role ? meRes.user.role : current));
      if (
        meRes.user.name !== user.name ||
        meRes.user.role !== user.role ||
        meRes.user.initials !== user.initials ||
        meRes.user.created_at !== user.created_at
      ) {
        onUserUpdated(meRes.user);
      }
    } catch {
      // Non-fatal in offline/mocked scenarios; keep local user data.
    }
  }, [onUserUpdated, user.name, user.role, user.initials, user.created_at]);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setProfileError("");
    if (name.trim().length < 2 || role.trim().length < 2) {
      setProfileError("Name and role must each be at least 2 characters.");
      return;
    }
    setProfileSaving(true);
    try {
      const result = await api.updateProfile(name.trim(), role.trim());
      updateStoredUser(result.user);
      onUserUpdated(result.user);
      showMessage("Profile details updated.");
    } catch (reason) {
      setProfileError(reason instanceof Error ? reason.message : "Could not update profile.");
    } finally {
      setProfileSaving(false);
    }
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError("");
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }
    setPasswordSaving(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showMessage("Password updated and other sessions revoked.");
      void loadAccount();
    } catch (reason) {
      setPasswordError(reason instanceof Error ? reason.message : "Could not change password.");
    } finally {
      setPasswordSaving(false);
    }
  };

  const revoke = async (sessionId: string) => {
    if (!window.confirm("Revoke this active session?")) return;
    try {
      await api.revokeSession(sessionId);
      setSessions((current) => current.filter((item) => item.id !== sessionId));
      showMessage("Session revoked.");
    } catch (reason) {
      setProfileError(reason instanceof Error ? reason.message : "Could not revoke session.");
    }
  };

  return (
    <>
      <div className="page-intro">
        <div>
          <div className="eyebrow">AUDITOR ACCOUNT</div>
          <h1>Profile & security</h1>
          <p>Manage your workspace identity, credentials, active sessions, and personal audit activity.</p>
        </div>
        <button type="button" className="button button-secondary" onClick={onSignOut}>
          <LogOut size={15} /> Sign out
        </button>
      </div>

      <section className="panel profile-hero-card">
        <div className="profile-hero-left">
          <div className="profile-avatar-lg">{user.initials}</div>
          <div>
            <div className="profile-hero-name">
              <h2>{user.name}</h2>
              <span className="role-pill">
                <ShieldCheck size={13} /> {user.role}
              </span>
            </div>
            <p className="profile-hero-email">
              <Mail size={13} /> {user.email}
              {user.created_at ? ` · Member since ${formatDate(user.created_at)}` : ""}
            </p>
          </div>
        </div>
        <div className="profile-hero-stats">
          <div>
            <BriefcaseBusiness size={15} />
            <span>Decisions</span>
            <strong>{stats?.total_decisions ?? "—"}</strong>
          </div>
          <div>
            <History size={15} />
            <span>Replays</span>
            <strong>{stats?.total_replays ?? "—"}</strong>
          </div>
          <div>
            <Activity size={15} />
            <span>Feedback</span>
            <strong>{stats?.total_feedback ?? "—"}</strong>
          </div>
          <div>
            <BadgeCheck size={15} />
            <span>Sessions</span>
            <strong>{stats?.active_sessions ?? (sessions.length || 1)}</strong>
          </div>
        </div>
      </section>

      <div className="profile-grid">
        <form className="panel policy-form" onSubmit={(event) => void saveProfile(event)}>
          <div className="panel-heading">
            <div>
              <h2>Account identity</h2>
              <p>Update your display name and auditor role shown in this workspace.</p>
            </div>
            <User size={18} className="muted-icon" />
          </div>

          <label>
            Full name
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            Role / title
            <input
              type="text"
              required
              minLength={2}
              maxLength={64}
              value={role}
              onChange={(event) => setRole(event.target.value)}
            />
          </label>
          <label>
            Email address
            <input type="email" value={user.email} disabled />
            <small>Email uniquely identifies your isolated audit workspace.</small>
          </label>

          {profileError && (
            <div className="inline-error" role="alert">
              <AlertTriangle size={15} />
              {profileError}
            </div>
          )}

          <div className="form-actions">
            <button className="button button-primary" disabled={profileSaving}>
              {profileSaving ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}
              {profileSaving ? "Saving…" : "Save profile"}
            </button>
          </div>
        </form>

        <form className="panel policy-form" onSubmit={(event) => void savePassword(event)}>
          <div className="panel-heading">
            <div>
              <h2>Change password</h2>
              <p>Updating your password revokes all other active sessions.</p>
            </div>
            <KeyRound size={18} className="muted-icon" />
          </div>

          <label>
            Current password
            <div className="signin-input">
              <input
                type={showPasswords ? "text" : "password"}
                required
                minLength={8}
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                placeholder="Enter current password"
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPasswords((v) => !v)}
                aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
              >
                {showPasswords ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </label>
          <label>
            New password
            <input
              type={showPasswords ? "text" : "password"}
              required
              minLength={8}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="At least 8 characters"
            />
          </label>
          <label>
            Confirm new password
            <input
              type={showPasswords ? "text" : "password"}
              required
              minLength={8}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter new password"
            />
          </label>

          {passwordError && (
            <div className="inline-error" role="alert">
              <AlertTriangle size={15} />
              {passwordError}
            </div>
          )}

          <div className="form-actions">
            <button className="button button-secondary" disabled={passwordSaving}>
              {passwordSaving ? <LoaderCircle size={15} className="spin" /> : <KeyRound size={15} />}
              {passwordSaving ? "Updating…" : "Update password"}
            </button>
          </div>
        </form>
      </div>

      <section className="panel evidence-table-panel">
        <div className="panel-heading">
          <div>
            <h2>Active sessions</h2>
            <p>Bearer sessions currently authorized for your account</p>
          </div>
        </div>
        {!sessions.length ? (
          <div className="empty-inline">Current browser session is active.</div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Expires</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sessions.map((item) => (
                  <tr key={item.id}>
                    <td className="muted-cell">#{item.id.slice(0, 8)}</td>
                    <td>
                      <span className={`verification-chip ${item.is_current ? "verified" : "unverified"}`}>
                        {item.is_current ? "Current session" : "Active"}
                      </span>
                    </td>
                    <td className="muted-cell">{formatDate(item.created_at)}</td>
                    <td className="muted-cell">{formatDate(item.expires_at)}</td>
                    <td>
                      {!item.is_current && (
                        <button
                          type="button"
                          className="button button-quiet compact-button"
                          onClick={() => void revoke(item.id)}
                        >
                          <Trash2 size={13} /> Revoke
                        </button>
                      )}
                    </td>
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
