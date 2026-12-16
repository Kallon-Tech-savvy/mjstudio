import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StatusBadge } from "@/components/StatusBadge";
import { StudioShell } from "@/components/StudioShell";
import {
  createStudioInvitation,
  getPhotographerMe,
  type InvitableRole,
  listStudioInvitations,
  listStudioMembers,
  type PhotographerUser,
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
  const [user, setUser] = useState<PhotographerUser | null>(null);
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
      setUser(me.user);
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

  if (loading) {
    return (
      <StudioShell user={user}>
        <LoadingScreen label="Loading your team" />
      </StudioShell>
    );
  }

  return (
    <StudioShell user={user} mainClassName="page-shell studio-library">
      <header className="library-heading">
        <div>
          <p className="eyebrow">Studio</p>
          <h1>Studio team</h1>
          <p className="muted">
            People you invite join the studio only. They see a client gallery
            when the studio gives them that gallery.
          </p>
        </div>
        <Link
          to="/photographer/settings?tab=permissions"
          className="secondary-button"
        >
          View role permissions
        </Link>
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
        <ul className="people-list">
          {members.map((member) => (
            <li key={member.id} className="person-row">
              <div className="person-main">
                <strong>{member.displayName}</strong>
                <span className="muted">{member.email}</span>
              </div>
              <StatusBadge>
                {roleLabels[member.role] ?? member.role}
              </StatusBadge>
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
            <ul className="people-list">
              {invitations.map((invitation) => (
                <li key={invitation.id} className="person-row">
                  <div className="person-main">
                    <strong>{invitation.email}</strong>
                    <span className="muted">
                      {roleLabels[invitation.role]} ·{" "}
                      {statusLabels[invitation.status]}
                      {invitation.status === "pending"
                        ? ` · expires ${date(invitation.expiresAt)}`
                        : ""}
                    </span>
                  </div>
                  {invitation.status === "pending" &&
                  (role === "owner" || invitation.role !== "admin") ? (
                    <>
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
    </StudioShell>
  );
}
