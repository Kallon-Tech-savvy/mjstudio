import { useCallback, useEffect, useState } from "react";
import { ActionButton } from "@/components/ActionButton";
import {
  ApiError,
  changeGalleryMemberRole,
  type GalleryMemberRecord,
  listGalleryMembers,
  listStudioMembers,
  type ShareableRole,
  type StudioMemberRecord,
  shareGallery,
  unshareGallery,
} from "@/lib/api";

const roleLabels: Record<string, string> = {
  owner: "Owner",
  collaborator: "Editor",
  uploader: "Assistant",
};
const roleHelp: Record<ShareableRole, string> = {
  collaborator:
    "Editors can edit the gallery, add photographs and review client choices.",
  uploader: "Assistants can view the gallery and add photographs.",
};

/**
 * Lets the gallery owner share this gallery with people already in the studio.
 * The server decides who may manage sharing; anyone else sees nothing here.
 */
export function GalleryTeamAccess({ galleryId }: { galleryId?: string }) {
  const [members, setMembers] = useState<GalleryMemberRecord[] | null>(null);
  const [candidates, setCandidates] = useState<StudioMemberRecord[]>([]);
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<ShareableRole>("uploader");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!galleryId) return;
    try {
      const [shared, roster] = await Promise.all([
        listGalleryMembers(galleryId),
        listStudioMembers(),
      ]);
      // Anything but a list is not a sharing roster; show nothing rather than guess.
      if (!Array.isArray(shared) || !Array.isArray(roster)) {
        setMembers(null);
        return;
      }
      setMembers(shared);
      setCandidates(roster);
    } catch (caught) {
      // Not the gallery owner (or no access): the section is simply absent.
      if (caught instanceof ApiError && [403, 404].includes(caught.status)) {
        setMembers(null);
        return;
      }
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to load gallery team access.",
      );
      setMembers([]);
    }
  }, [galleryId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!galleryId || members === null) return null;

  const sharedIds = new Set(members.map((member) => member.userId));
  const available = candidates.filter(
    (person) => !sharedIds.has(person.userId),
  );

  async function run(action: () => Promise<unknown>, success: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "That change could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="team-access"
      className="panel"
      aria-labelledby="team-access-heading"
    >
      <div className="panel-header compact-header">
        <div>
          <p className="eyebrow">Team access</p>
          <h2 id="team-access-heading">Who can work on this gallery</h2>
          <p className="field-help">
            Studio members only see a gallery after you add them here. This is
            separate from the private link you give your client.
          </p>
        </div>
      </div>
      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? <output className="success-box">{notice}</output> : null}

      <ul className="plain-list">
        {members.map((member) => (
          <li key={member.userId}>
            <strong>{member.displayName}</strong> · {member.email} ·{" "}
            {member.role === "owner" ? (
              roleLabels.owner
            ) : (
              <>
                <label
                  className="visually-hidden"
                  htmlFor={`role-${member.userId}`}
                >
                  Role for {member.displayName}
                </label>
                <select
                  id={`role-${member.userId}`}
                  value={member.role}
                  disabled={busy}
                  onChange={(event) =>
                    void run(
                      () =>
                        changeGalleryMemberRole(
                          galleryId,
                          member.userId,
                          event.target.value as ShareableRole,
                        ),
                      `${member.displayName} is now ${roleLabels[event.target.value].toLowerCase()}.`,
                    )
                  }
                >
                  <option value="collaborator">Editor</option>
                  <option value="uploader">Assistant</option>
                </select>{" "}
                <button
                  type="button"
                  className="button-ghost"
                  disabled={busy}
                  aria-label={`Remove ${member.displayName} from this gallery`}
                  onClick={() =>
                    void run(
                      () => unshareGallery(galleryId, member.userId),
                      `${member.displayName} can no longer open this gallery.`,
                    )
                  }
                >
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      {available.length > 0 ? (
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (!userId) return;
            const person = available.find((item) => item.userId === userId);
            void run(
              async () => {
                await shareGallery(galleryId, { userId, role });
                setUserId("");
              },
              `${person?.displayName ?? "Member"} can now open this gallery.`,
            );
          }}
        >
          <label className="field" htmlFor="team-access-person">
            Studio member
            <select
              id="team-access-person"
              value={userId}
              required
              disabled={busy}
              onChange={(event) => setUserId(event.target.value)}
            >
              <option value="">Choose a person</option>
              {available.map((person) => (
                <option key={person.userId} value={person.userId}>
                  {person.displayName} ({person.email})
                </option>
              ))}
            </select>
          </label>
          <label className="field" htmlFor="team-access-role">
            Role
            <select
              id="team-access-role"
              value={role}
              disabled={busy}
              onChange={(event) => setRole(event.target.value as ShareableRole)}
            >
              <option value="uploader">Assistant</option>
              <option value="collaborator">Editor</option>
            </select>
          </label>
          <p className="field-help">{roleHelp[role]}</p>
          <ActionButton className="primary-button" type="submit" busy={busy}>
            {busy ? "Saving…" : "Add to gallery"}
          </ActionButton>
        </form>
      ) : (
        <p className="field-help">
          Everyone in your studio already has access. Invite more people from{" "}
          <a href="/photographer/team">Studio team</a>.
        </p>
      )}
    </section>
  );
}
