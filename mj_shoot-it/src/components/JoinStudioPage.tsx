import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { accountAction, type InvitationContext } from "@/lib/api";
import { errorMessage, Failure } from "./AccountPages";
import { ActionButton } from "./ActionButton";
import { AuthLayout } from "./AuthLayout";
import { PasswordField } from "./PasswordField";

const roleSummary: Record<string, string> = {
  admin: "Admins manage projects and invitations for the studio.",
  photographer: "Photographers work on the galleries they are given.",
  assistant: "Assistants help on the galleries they are given.",
};

export function JoinStudioPage() {
  // Capture and remove the secret before any API request; never persist it.
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "",
  );
  const [context, setContext] = useState<InvitationContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [mismatch, setMismatch] = useState("");
  const confirmRef = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
    const controller = new AbortController();
    if (!token) {
      setError(
        "Use the full link from your invitation email, or ask the studio to send a new one.",
      );
      setLoading(false);
    } else
      accountAction<InvitationContext>(
        "invitation/inspect",
        { token },
        controller.signal,
      )
        .then((value) => {
          if (active.current) setContext(value);
        })
        .catch((failure) => {
          if (active.current && !controller.signal.aborted)
            setError(errorMessage(failure));
        })
        .finally(() => {
          if (active.current && !controller.signal.aborted) setLoading(false);
        });
    return () => {
      active.current = false;
      controller.abort();
    };
  }, [token]);

  const needsAccount = context?.state === "new_account";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    if (needsAccount && password !== confirmation) {
      setMismatch("Passwords do not match.");
      confirmRef.current?.focus();
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    setMismatch("");
    try {
      const result = await accountAction<{ studioName: string }>(
        "invitation/accept",
        needsAccount ? { token, displayName: name, password } : { token },
      );
      if (active.current) {
        setPassword("");
        setConfirmation("");
        setJoined(result.studioName);
      }
    } catch (failure) {
      if (active.current) setError(errorMessage(failure));
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }

  return (
    <AuthLayout
      pageTitle="Join a studio"
      title={
        joined
          ? `You have joined ${joined}`
          : context
            ? `Join ${context.studioName}`
            : "Join a studio"
      }
      description="This invitation is private, expires and can be used once."
    >
      {loading ? (
        <output>Checking your invitation…</output>
      ) : joined ? (
        <div aria-live="polite">
          <p>Sign in to open the studio.</p>
          <p>
            Joining does not give you access to any client gallery. The studio
            shares galleries with you separately.
          </p>
        </div>
      ) : context ? (
        <form className="form-stack" onSubmit={submit}>
          <p>
            Email: <strong>{context.email}</strong>
          </p>
          <p>
            You will join as{" "}
            <strong>
              {context.role === "admin"
                ? "an admin"
                : `a${context.role === "assistant" ? "n" : ""} ${context.role}`}
            </strong>
            . {roleSummary[context.role]}
          </p>
          <p className="field-help">
            Joining does not give you access to any client gallery.
          </p>
          {needsAccount ? (
            <>
              <label className="field" htmlFor="join-name">
                Your name
                <input
                  id="join-name"
                  autoComplete="name"
                  required
                  maxLength={100}
                  value={name}
                  disabled={busy}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <PasswordField
                id="join-password"
                label="Choose a password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                value={password}
                onChange={setPassword}
                disabled={busy}
                help="Use 12–128 characters. A long, unique passphrase works well."
              />
              <PasswordField
                id="join-confirmation"
                label="Confirm password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                value={confirmation}
                onChange={(value) => {
                  setConfirmation(value);
                  setMismatch("");
                }}
                disabled={busy}
                error={mismatch}
                inputRef={confirmRef}
              />
            </>
          ) : (
            <p className="field-help">
              This email already has an account. Your password and other studios
              stay as they are.
            </p>
          )}
          <Failure message={error} />
          <ActionButton className="primary-button" type="submit" busy={busy}>
            {busy ? "Joining…" : "Join studio"}
          </ActionButton>
        </form>
      ) : (
        <Failure message={error} />
      )}
      <div className="inline-actions">
        <Link to="/photographer/login">Sign in</Link>
      </div>
    </AuthLayout>
  );
}
