import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StudioShell } from "@/components/StudioShell";
import {
  type AdminStudio,
  ApiError,
  decideSignupApplication,
  getPhotographerMe,
  inviteStudio,
  listAdminStudios,
  listSignupApplications,
  retrySignupApplicationAlert,
  type SignupApplication,
  setStudioStatus,
} from "@/lib/api";

const tabs = ["pending", "approved", "denied"] as const;
const date = (value: string | null) =>
  value
    ? new Date(value).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";

/** Platform operators only: admit new studios and suspend existing ones. */
export default function AdminApplicationsPage() {
  const navigate = useNavigate();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<(typeof tabs)[number]>("pending");
  const [applications, setApplications] = useState<SignupApplication[]>([]);
  const [studios, setStudios] = useState<AdminStudio[]>([]);
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [invite, setInvite] = useState({
    email: "",
    studioName: "",
    displayName: "",
  });
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async (status: (typeof tabs)[number]) => {
    const [apps, list] = await Promise.all([
      listSignupApplications(status),
      listAdminStudios(),
    ]);
    setApplications(apps.applications);
    setStudios(list.studios);
  }, []);

  useEffect(() => {
    let active = true;
    void getPhotographerMe()
      .then(async (me) => {
        if (!active) return;
        if (!me.authenticated) {
          navigate("/photographer/login", { replace: true });
          return;
        }
        setAllowed(Boolean(me.isPlatformAdmin));
        if (me.isPlatformAdmin) await load("pending");
      })
      .catch((caught) => {
        if (!active) return;
        setAllowed(false);
        setError(caught instanceof Error ? caught.message : "Unable to load.");
      });
    return () => {
      active = false;
    };
  }, [load, navigate]);

  async function run(id: string, work: () => Promise<string>) {
    setBusyId(id);
    setError("");
    setMessage("");
    try {
      setMessage(await work());
      await load(tab);
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "That did not work. Try again.",
      );
    } finally {
      setBusyId("");
    }
  }

  async function submitInvite(event: FormEvent) {
    event.preventDefault();
    setInviting(true);
    await run("invite", async () => {
      const result = await inviteStudio(invite);
      setInvite({ email: "", studioName: "", displayName: "" });
      return result.emailSent
        ? "Invitation sent."
        : "Saved, but the email could not be sent. Use Resend.";
    });
    setInviting(false);
  }

  if (allowed === null)
    return (
      <StudioShell>
        <LoadingScreen label="Loading applications" />
      </StudioShell>
    );
  if (!allowed)
    return (
      <StudioShell>
        <section className="panel">
          <h1>Platform operators only</h1>
          <p>This page is for the people who run MJ Studio.</p>
          {error ? <p role="alert">{error}</p> : null}
          <Link to="/photographer/dashboard">Back to dashboard</Link>
        </section>
      </StudioShell>
    );

  return (
    <StudioShell mainClassName="page-shell studio-library">
      <header className="library-heading">
        <h1>Studio applications</h1>
      </header>
      {message ? (
        <output className="action-feedback" aria-live="polite">
          {message}
        </output>
      ) : null}
      {error ? (
        <p className="error-box" role="alert">
          {error}
        </p>
      ) : null}

      <nav className="gallery-section-nav" aria-label="Application status">
        {tabs.map((name) => (
          <button
            key={name}
            type="button"
            className="secondary-button"
            aria-pressed={tab === name}
            onClick={() => {
              setTab(name);
              void load(name);
            }}
          >
            {name === "pending"
              ? "Waiting"
              : name === "approved"
                ? "Approved"
                : "Declined"}
          </button>
        ))}
      </nav>

      <section className="panel" aria-label="Applications">
        {applications.length === 0 ? (
          <p>Nothing here.</p>
        ) : (
          <ul className="plain-list">
            {applications.map((item) => (
              <li key={item.id} className="application-row">
                <div>
                  <strong>{item.studioName || "(no studio name)"}</strong>{" "}
                  <span className="muted">
                    {item.displayName} · {item.email} ·{" "}
                    {item.source === "invitation" ? "invited" : "applied"}{" "}
                    {date(item.createdAt)}
                  </span>
                  {item.about ? <p>{item.about}</p> : null}
                  {item.source === "application" ? (
                    <p className="muted" aria-live="polite">
                      Operator notification:{" "}
                      {item.notificationStatus === "sent"
                        ? "Sent"
                        : item.notificationStatus === "failed"
                          ? `Failed after ${item.notificationAttempts ?? 0} attempt(s)`
                          : item.notificationStatus === "pending"
                            ? "Pending"
                            : "Not configured"}
                      {item.notificationLastAttemptAt
                        ? ` · Last attempt ${new Date(item.notificationLastAttemptAt).toLocaleString()}`
                        : ""}
                    </p>
                  ) : null}
                  {item.decidedBy ? (
                    <p className="muted">
                      Decided by {item.decidedBy} on {date(item.decidedAt)}
                    </p>
                  ) : null}
                </div>
                <div className="inline-actions">
                  {item.source === "application" &&
                  item.notificationStatus === "failed" ? (
                    <ActionButton
                      type="button"
                      className="secondary-button"
                      busy={busyId === `${item.id}-alert`}
                      disabled={Boolean(busyId)}
                      onClick={() =>
                        void run(`${item.id}-alert`, async () => {
                          const result = await retrySignupApplicationAlert(
                              item.id,
                            );
                          return result.failed > 0
                            ? `Notification retry: ${result.sent} sent, ${result.failed} still failed.`
                            : `Notification sent to ${result.sent} administrator(s).`;
                        })
                      }
                    >
                      Retry notification
                    </ActionButton>
                  ) : null}
                  {item.status !== "approved" ? (
                    <ActionButton
                      type="button"
                      className="primary-button"
                      busy={busyId === item.id}
                      disabled={Boolean(busyId)}
                      onClick={() =>
                        void run(item.id, async () =>
                          (await decideSignupApplication(item.id, "approve"))
                            .emailSent
                            ? "Approved. Link sent."
                            : "Approved, but the email could not be sent. Use Resend.",
                        )
                      }
                    >
                      Approve
                    </ActionButton>
                  ) : (
                    <ActionButton
                      type="button"
                      className="secondary-button"
                      busy={busyId === item.id}
                      disabled={Boolean(busyId)}
                      onClick={() =>
                        void run(item.id, async () =>
                          (await decideSignupApplication(item.id, "resend"))
                            .emailSent
                            ? "Link sent again."
                            : "The email could not be sent.",
                        )
                      }
                    >
                      Resend link
                    </ActionButton>
                  )}
                  {item.status !== "denied" ? (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={Boolean(busyId)}
                      onClick={() =>
                        void run(item.id, async () => {
                          await decideSignupApplication(item.id, "deny");
                          return "Declined.";
                        })
                      }
                    >
                      Decline
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-label="Invite a studio">
        <h2>Invite a studio directly</h2>
        <form className="form-stack" onSubmit={submitInvite}>
          <label className="field" htmlFor="invite-email">
            Email address
            <input
              id="invite-email"
              type="email"
              required
              maxLength={254}
              value={invite.email}
              onChange={(event) =>
                setInvite({ ...invite, email: event.target.value })
              }
            />
          </label>
          <label className="field" htmlFor="invite-studio">
            Studio name (optional)
            <input
              id="invite-studio"
              maxLength={200}
              value={invite.studioName}
              onChange={(event) =>
                setInvite({ ...invite, studioName: event.target.value })
              }
            />
          </label>
          <ActionButton
            type="submit"
            className="primary-button"
            busy={inviting}
            disabled={inviting}
          >
            Send invitation
          </ActionButton>
        </form>
      </section>

      <section className="panel" aria-label="Studios">
        <h2>Studios</h2>
        <ul className="plain-list">
          {studios.map((studio) => (
            <li key={studio.id} className="application-row">
              <div>
                <strong>{studio.name}</strong>{" "}
                <span className="muted">
                  {studio.members} {studio.members === 1 ? "member" : "members"}{" "}
                  · {studio.status === "active" ? "Active" : "Suspended"}
                </span>
              </div>
              <button
                type="button"
                className="secondary-button"
                disabled={Boolean(busyId)}
                onClick={() =>
                  void run(studio.id, async () => {
                    await setStudioStatus(
                      studio.id,
                      studio.status === "active" ? "suspend" : "reactivate",
                    );
                    return studio.status === "active"
                      ? "Studio suspended."
                      : "Studio reactivated.";
                  })
                }
              >
                {studio.status === "active" ? "Suspend" : "Reactivate"}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </StudioShell>
  );
}
