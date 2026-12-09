import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { LoadingScreen } from "@/components/LoadingScreen";
import {
  createStudioInvitation,
  getPhotographerMe,
  type InvitableRole,
  listStudioInvitations,
  listStudioMembers,
  revokeStudioInvitation,
  type StudioInvitationRecord,
  type StudioMemberRecord,
} from "@/lib/api";

const roleLabels: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  photographer: "Photographer",
  assistant: "Assistant",
};
const statusLabels: Record<StudioInvitationRecord["status"], string> = {
  pending: "Waiting for reply",
  accepted: "Joined",
  revoked: "Withdrawn",
  expired: "Expired",
};
const date = (value: string) =>
  new Date(value).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export default function StudioTeamPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<string | null>(null);
  const [members, setMembers] = useState<StudioMemberRecord[]>([]);
  const [invitations, setInvitations] = useState<StudioInvitationRecord[]>([]);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InvitableRole>("assistant");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const me = await getPhotographerMe();
      if (!me.authenticated || !me.user) {
        navigate("/photographer/login", { replace: true });
        return;
      }
      if (me.selectionRequired || !me.user.studioId) {
        navigate("/photographer/select-studio", { replace: true });
        return;
      }
      setRole(me.user.role);
      const manager = me.user.role === "owner" || me.user.role === "admin";
      const [roster, sent] = await Promise.all([
        listStudioMembers(),
        manager ? listStudioInvitations() : Promise.resolve([]),
      ]);
      setMembers(roster);
      setInvitations(sent);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to load the team.",
      );
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  const manager = role === "owner" || role === "admin";

  async function invite(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const sent = await createStudioInvitation({ email, role: inviteRole });
      setNotice(`Invitation sent to ${sent.email}. It expires in 7 days.`);
      setEmail("");
      setInvitations(await listStudioInvitations());
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to send the invitation.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(invitation: StudioInvitationRecord) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await revokeStudioInvitation(invitation.id);
      setNotice(`Invitation for ${invitation.email} withdrawn.`);
      setInvitations(await listStudioInvitations());
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to withdraw the invitation.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingScreen label="Loading your team" />;

  return (
    <main className="page-shell studio-library">
      <nav className="studio-masthead" aria-label="Studio navigation">
        <Link to="/photographer/dashboard" className="studio-wordmark">
          mj<span>studio / workspace</span>
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <Link to="/photographer/projects" className="tiny-link">
            Projects
          </Link>
          <Link to="/photographer/galleries" className="tiny-link">
            Galleries
          </Link>
          <Link to="/photographer/dashboard" className="tiny-link">
            ← Dashboard
          </Link>
        </div>
      </nav>

      <header className="library-heading">
        <div>
          <p className="eyebrow">Studio</p>
          <h1>Studio team</h1>
          <p className="muted">
            People you invite join the studio only. They see a client gallery
            when the studio gives them that gallery.
          </p>
        </div>
      </header>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? <output className="success-box">{notice}</output> : null}

      {manager ? (
        <section className="panel" aria-labelledby="invite-heading">
          <h2 id="invite-heading">Invite someone</h2>
          <form className="form-stack" onSubmit={invite}>
            <label className="field" htmlFor="invite-email">
              Email address
              <input
                id="invite-email"
                type="email"
                autoComplete="off"
                maxLength={254}
                required
                value={email}
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="field" htmlFor="invite-role">
              Role
              <select
                id="invite-role"
                value={inviteRole}
                disabled={busy}
                onChange={(event) =>
                  setInviteRole(event.target.value as InvitableRole)
                }
              >
                <option value="assistant">Assistant</option>
                <option value="photographer">Photographer</option>
                {role === "owner" ? <option value="admin">Admin</option> : null}
              </select>
            </label>
            <ActionButton className="primary-button" type="submit" busy={busy}>
              {busy ? "Sending…" : "Send invitation"}
            </ActionButton>
          </form>
        </section>
      ) : (
        <p className="field-help">
          Only studio owners and admins can invite people.
        </p>
      )}

      <section className="panel" aria-labelledby="members-heading">
        <h2 id="members-heading">Members</h2>
        <ul className="plain-list">
          {members.map((member) => (
            <li key={member.id}>
              <strong>{member.displayName}</strong> · {member.email} ·{" "}
              {roleLabels[member.role] ?? member.role}
            </li>
          ))}
        </ul>
      </section>

      {manager ? (
        <section className="panel" aria-labelledby="invitations-heading">
          <h2 id="invitations-heading">Invitations</h2>
          {invitations.length === 0 ? (
            <p className="muted">No invitations yet.</p>
          ) : (
            <ul className="plain-list">
              {invitations.map((invitation) => (
                <li key={invitation.id}>
                  <strong>{invitation.email}</strong> ·{" "}
                  {roleLabels[invitation.role]} ·{" "}
                  {statusLabels[invitation.status]}
                  {invitation.status === "pending"
                    ? ` · expires ${date(invitation.expiresAt)}`
                    : ""}
                  {invitation.status === "pending" &&
                  (role === "owner" || invitation.role !== "admin") ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="button-ghost"
                        disabled={busy}
                        aria-label={`Withdraw invitation for ${invitation.email}`}
                        onClick={() => void withdraw(invitation)}
                      >
                        Withdraw
                      </button>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </main>
  );
}
