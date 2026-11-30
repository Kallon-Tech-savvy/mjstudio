import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { type AccountContext, accountAction } from "@/lib/api";
import { ActionButton } from "./ActionButton";
import { AuthLayout } from "./AuthLayout";
import { PasswordField } from "./PasswordField";

function Failure({ message }: { message: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) ref.current?.focus();
  }, [message]);
  return message ? (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="error-box auth-error-summary"
    >
      {message}
    </div>
  ) : null;
}
const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "The request could not be completed. Please try again.";

export function AccountRequestPage({
  recovery = false,
}: {
  recovery?: boolean;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await accountAction(recovery ? "password/request" : "account/request", {
        email,
      });
      if (active.current) setSent(true);
    } catch (failure) {
      if (active.current) setError(errorMessage(failure));
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }
  return (
    <AuthLayout
      pageTitle={recovery ? "Recover account" : "Create account"}
      title={
        sent
          ? "Check your email"
          : recovery
            ? "Recover your account"
            : "Create your private studio"
      }
      description={
        sent
          ? "Open the link in your email to continue. Check spam if it does not arrive."
          : recovery
            ? "We will email a one-use link. Your current password cannot be retrieved."
            : "Verify your email first, then choose a password and studio name."
      }
    >
      {sent ? (
        <div aria-live="polite">
          <p>
            A link was requested for <strong>{email}</strong>. It expires in{" "}
            {recovery ? "15" : "30"} minutes. Only the account holder can
            continue.
          </p>
          <p>
            {recovery
              ? "If this address has no account, recovery will explain how to create one after email verification."
              : "Next: open the verification link to choose your password and name your new private studio. No studio is created until you finish."}
          </p>
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setSent(false);
              setError("");
            }}
          >
            Use another email or try again
          </button>
        </div>
      ) : (
        <form className="form-stack" onSubmit={submit}>
          {!recovery ? (
            <p className="field-help">Step 1 of 2 · Verify your email</p>
          ) : null}
          <label className="field" htmlFor="account-email">
            Email address
            <input
              id="account-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              value={email}
              disabled={busy}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <p className="field-help">
            {recovery
              ? "After you reset your password, all previous photographer sign-ins will end."
              : "Your account creates a new private studio."}
          </p>
          <details className="help-details">
            <summary>Need help?</summary>
            <p>
              {recovery ? (
                <>
                  Lost access to your email?{" "}
                  <Link to="/support">Contact support</Link>. A studio name
                  alone cannot prove ownership.
                </>
              ) : (
                "Entering an existing studio name will not give access to it."
              )}
            </p>
          </details>
          {!recovery ? (
            <p className="field-help">
              Read how we handle your account and photographs in our{" "}
              <Link to="/privacy">privacy notice</Link>.
            </p>
          ) : null}
          <Failure message={error} />
          <ActionButton className="primary-button" type="submit" busy={busy}>
            {busy
              ? "Requesting link…"
              : recovery
                ? "Send recovery link"
                : "Send verification link"}
          </ActionButton>
        </form>
      )}
      <div className="inline-actions">
        <Link to="/photographer/login">Back to sign in</Link>
        <Link
          to={
            recovery ? "/photographer/create-account" : "/photographer/recover"
          }
        >
          {recovery ? "Create account" : "Recover account"}
        </Link>
      </div>
    </AuthLayout>
  );
}

export function AccountCompletePage({
  recovery = false,
}: {
  recovery?: boolean;
}) {
  // Capture and remove the secret before any API request; never persist it.
  const [token] = useState(() => {
    const value =
      new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
    return value;
  });
  const [context, setContext] = useState<AccountContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [notificationSent, setNotificationSent] = useState(true);
  const [name, setName] = useState("");
  const [studio, setStudio] = useState("");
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
        "Open the complete link from your email. If it has expired or was used, request a new link.",
      );
      setLoading(false);
    } else
      accountAction<AccountContext>(
        "account/inspect",
        { token, purpose: recovery ? "password_reset" : "signup" },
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
  }, [token, recovery]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    if (password !== confirmation) {
      setMismatch("Passwords do not match.");
      confirmRef.current?.focus();
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    setMismatch("");
    try {
      const result = await accountAction<{ notificationSent?: boolean }>(
        recovery ? "password/reset" : "account/complete",
        recovery
          ? { token, password }
          : { token, password, displayName: name, studioName: studio },
      );
      if (active.current) {
        setNotificationSent(result.notificationSent !== false);
        setPassword("");
        setConfirmation("");
        setDone(true);
      }
    } catch (failure) {
      if (active.current) setError(errorMessage(failure));
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }
  const ready = context?.state === "ready";
  return (
    <AuthLayout
      pageTitle={recovery ? "Reset password" : "Finish account setup"}
      title={
        done
          ? recovery
            ? "Password updated"
            : "Your studio is ready"
          : recovery
            ? !loading && !context && error
              ? "Request a new reset link"
              : "Choose a new password"
            : "Finish your account setup"
      }
      description={
        done
          ? "Sign in with your new password to continue."
          : "This link is private, expires and can be used once."
      }
    >
      {loading ? (
        <output>Checking your link…</output>
      ) : done ? (
        <div aria-live="polite">
          <p>
            {recovery
              ? "All previous photographer sign-ins have ended."
              : "Your email is verified and your separate private studio has been created."}
          </p>
          {!notificationSent ? (
            <p>
              Your password changed successfully, but the confirmation email
              could not be sent.
            </p>
          ) : null}
        </div>
      ) : (
        <>
          {context ? (
            <p>
              Email: <strong>{context.email}</strong>
            </p>
          ) : null}
          {context?.state === "existing_account" ? (
            <p>
              This email already has a studio. Sign in or recover your password
              to access it.
            </p>
          ) : null}
          {context?.state === "no_reset_account" ? (
            <p>
              There was no account for this email when recovery was requested.
              Create an account to start a private studio.
            </p>
          ) : null}
          {ready ? (
            <form className="form-stack" onSubmit={submit}>
              {!recovery ? (
                <p className="field-help">
                  Step 2 of 2 · Create your private studio
                </p>
              ) : null}
              {!recovery ? (
                <>
                  <label className="field" htmlFor="owner-name">
                    Your name
                    <input
                      id="owner-name"
                      autoComplete="name"
                      required
                      maxLength={100}
                      value={name}
                      disabled={busy}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </label>
                  <label className="field" htmlFor="studio-name">
                    Studio name
                    <input
                      id="studio-name"
                      autoComplete="organization"
                      required
                      maxLength={200}
                      value={studio}
                      disabled={busy}
                      onChange={(event) => setStudio(event.target.value)}
                    />
                  </label>
                  <p className="field-help">
                    This creates a new private studio. It does not join an
                    existing studio with the same name.
                  </p>
                </>
              ) : null}
              <PasswordField
                id="new-password"
                label="New password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                value={password}
                onChange={setPassword}
                disabled={busy}
                help="Use 12–128 characters. A long, unique passphrase works well."
              />
              <PasswordField
                id="confirm-password"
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
              {recovery ? (
                <p className="field-help">
                  Saving ends all previous photographer sign-ins. You will then
                  sign in again.
                </p>
              ) : null}
              <Failure message={error} />
              <ActionButton
                className="primary-button"
                type="submit"
                busy={busy}
              >
                {busy
                  ? "Saving…"
                  : recovery
                    ? "Save new password"
                    : "Create private studio"}
              </ActionButton>
            </form>
          ) : (
            <Failure message={error} />
          )}
          {error ? (
            <p>
              If you just submitted successfully but lost the response, try
              signing in with your new password before requesting another link.
            </p>
          ) : null}
        </>
      )}
      <div className="inline-actions">
        <Link to="/photographer/login">Sign in</Link>
        {!done ? (
          <Link
            className={
              recovery && !context && !loading ? "primary-button" : undefined
            }
            to={
              recovery
                ? "/photographer/recover"
                : "/photographer/create-account"
            }
          >
            Request a new link
          </Link>
        ) : null}
        {context?.state === "no_reset_account" ? (
          <Link to="/photographer/create-account">Create account</Link>
        ) : null}
        {context?.state === "existing_account" ? (
          <Link to="/photographer/recover">Recover account</Link>
        ) : null}
      </div>
    </AuthLayout>
  );
}
