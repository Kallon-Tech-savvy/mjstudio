import { type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StudioShell } from "@/components/StudioShell";
import {
  getPhotographerMe,
  type PhotographerUser,
  photographerLogout,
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
          <p className="muted">
            Email: {user?.email}. Your email is your sign-in and can’t be
            changed here. Your role is set by the studio owner.
          </p>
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

      <section className="panel" aria-labelledby="profile-role-heading">
        <h2 id="profile-role-heading">What you can do</h2>
        <p className="muted">{meta.summary}</p>
        {role ? (
          <ul className="permission-list">
            {STUDIO_PERMISSION_MATRIX.map((row) => {
              const value = row[role];
              return (
                <li key={row.capability} data-allowed={Boolean(value)}>
                  <span aria-hidden="true">{value ? "✓" : "–"}</span>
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
