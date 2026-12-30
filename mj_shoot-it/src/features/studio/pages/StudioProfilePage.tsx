import { Check, Minus } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StudioShell } from "@/components/StudioShell";
import { Icon } from "@/design-system/Icon";
import {
  getPhotographerMe,
  type PhotographerUser,
  photographerLogout,
  requestEmailChange,
  updateMyDisplayName,
} from "@/lib/api";
import { initialsFor } from "@/lib/initials";
import {
  getStudioRoleMeta,
  STUDIO_PERMISSION_MATRIX,
  type StudioRole,
} from "@/lib/studio-roles";

/** Read-only: who you are in this studio and what your role allows. */
export default function StudioProfilePage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<PhotographerUser | null>(null);
  const [studioName, setStudioName] = useState("");
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getPhotographerMe()
      .then((session) => {
        if (!active) return;
        if (!session.authenticated || !session.user) {
          navigate("/photographer/login", { replace: true });
          return;
        }
        setUser(session.user);
        setName(session.user.displayName ?? "");
        setStudioName(
          session.studios?.find((s) => s.studioId === session.user?.studioId)
            ?.name ?? "",
        );
      })
      .catch(() => navigate("/photographer/login", { replace: true }))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [navigate]);

  if (loading) {
    return (
      <StudioShell user={user}>
        <LoadingScreen label="Loading your profile" />
      </StudioShell>
    );
  }

  const meta = getStudioRoleMeta(user?.role);
  const role = (meta.role === "member" ? null : meta.role) as StudioRole | null;

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (saving || !user || !name.trim() || name.trim() === user.displayName)
      return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await updateMyDisplayName(name.trim());
      setUser({ ...user, displayName: saved.displayName });
      setName(saved.displayName);
      setNotice("Name updated.");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to update your name.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function changeEmail(event: FormEvent) {
    event.preventDefault();
    if (emailBusy || !newEmail.trim() || !emailPassword) return;
    setEmailBusy(true);
    setError("");
    setNotice("");
    try {
      await requestEmailChange(newEmail.trim(), emailPassword);
      setNotice(
        `If ${newEmail.trim()} can be used, we sent a confirmation link there. Your email changes after you open it.`,
      );
      setNewEmail("");
      setEmailPassword("");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to start the email change.",
      );
    } finally {
      setEmailBusy(false);
    }
  }

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await photographerLogout();
    } finally {
      navigate("/photographer/login", { replace: true });
    }
  }

  return (
    <StudioShell
      user={user}
      studioName={studioName}
      mainClassName="page-shell studio-library"
    >
      <header className="profile-hero">
        <span className="profile-avatar" aria-hidden="true">
          {initialsFor(user?.displayName)}
        </span>
        <div>
          <p className="eyebrow">Your profile</p>
          <h1>{user?.displayName ?? "Studio account"}</h1>
          <p className="muted">{user?.email}</p>
          <span className={`role-badge role-badge-${meta.tone}`}>
            {meta.label}
          </span>
        </div>
      </header>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? <output className="success-box">{notice}</output> : null}

      <section className="panel" aria-labelledby="profile-name-heading">
        <h2 id="profile-name-heading">Your details</h2>
        <form className="form-stack" onSubmit={saveName}>
          <label className="field" htmlFor="profile-name">
            Display name
            <input
              id="profile-name"
              value={name}
              maxLength={100}
              required
              disabled={saving}
              onChange={(event) => setName(event.target.value)}
            />
            <small>Shown to your team and on galleries you share.</small>
          </label>
          <button
            type="submit"
            className="primary-button"
            disabled={
              saving || !name.trim() || name.trim() === user?.displayName
            }
          >
            {saving ? "Saving…" : "Save name"}
          </button>
        </form>
      </section>

      <section className="panel" aria-labelledby="profile-email-heading">
        <h2 id="profile-email-heading">Sign-in email</h2>
        <p className="muted">
          Currently <strong>{user?.email}</strong>. We send a link to the new
          address, and the change happens only when you open it.
        </p>
        <form className="form-stack" onSubmit={changeEmail}>
          <label className="field" htmlFor="profile-new-email">
            New email address
            <input
              id="profile-new-email"
              type="email"
              autoComplete="email"
              value={newEmail}
              disabled={emailBusy}
              onChange={(event) => setNewEmail(event.target.value)}
            />
          </label>
          <label className="field" htmlFor="profile-email-password">
            Current password
            <input
              id="profile-email-password"
              type="password"
              autoComplete="current-password"
              value={emailPassword}
              disabled={emailBusy}
              onChange={(event) => setEmailPassword(event.target.value)}
            />
            <small>Needed to confirm it is you.</small>
          </label>
          <button
            type="submit"
            className="secondary-button"
            disabled={emailBusy || !newEmail.trim() || !emailPassword}
          >
            {emailBusy ? "Sending…" : "Send confirmation link"}
          </button>
        </form>
      </section>

      <section className="panel" aria-labelledby="profile-role-heading">
        <h2 id="profile-role-heading">What you can do</h2>
        <p className="muted">{meta.summary}</p>
        {role ? (
          <ul className="permission-list">
            {STUDIO_PERMISSION_MATRIX.map((row) => {
              const value = row[role];
              return (
                <li key={row.capability} data-allowed={Boolean(value)}>
                  <span aria-hidden="true">
                    {value ? (
                      <Icon icon={Check} size="sm" />
                    ) : (
                      <Icon icon={Minus} size="sm" />
                    )}
                  </span>
                  <span>
                    {row.capability}
                    <span className="muted">
                      {" "}
                      {value === true
                        ? ""
                        : value
                          ? `(${value})`
                          : "(not for your role)"}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
        <p>
          <Link to="/photographer/settings?tab=permissions">
            Compare all roles
          </Link>
        </p>
      </section>

      <section className="panel" aria-labelledby="profile-studio-heading">
        <h2 id="profile-studio-heading">Studio and account</h2>
        {studioName ? (
          <p>
            Workspace: <strong>{studioName}</strong>
          </p>
        ) : null}
        <div className="profile-actions">
          <Link className="secondary-button" to="/photographer/select-studio">
            Switch studio
          </Link>
          <Link className="secondary-button" to="/photographer/recover">
            Reset password
          </Link>
          <button
            type="button"
            className="button-ghost"
            disabled={loggingOut}
            onClick={() => void logout()}
          >
            {loggingOut ? "Logging out…" : "Log out"}
          </button>
        </div>
      </section>
    </StudioShell>
  );
}
