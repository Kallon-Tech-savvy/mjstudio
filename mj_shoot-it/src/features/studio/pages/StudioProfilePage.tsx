import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StudioShell } from "@/components/StudioShell";
import {
  getPhotographerMe,
  type PhotographerUser,
  photographerLogout,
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
