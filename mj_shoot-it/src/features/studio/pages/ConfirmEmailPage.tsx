import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, confirmEmailChange } from "@/lib/api";

/**
 * Opened from the email sent to the NEW address. Nothing changes until the
 * person presses the button, so a mail scanner opening the link does no harm.
 */
export default function ConfirmEmailPage() {
  // The secret stays in the address bar until it is used, so signing in and
  // coming back to this page still works.
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNeedsSignIn(false);
    try {
      const result = await confirmEmailChange(token);
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
      setDone(result.email);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setNeedsSignIn(true);
      } else {
        setError(
          caught instanceof Error
            ? caught.message
            : "Unable to confirm the change.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-shell studio-library" id="main-content">
      <header className="library-heading">
        <div>
          <p className="eyebrow">Account</p>
          <h1>Confirm your new email</h1>
        </div>
      </header>
      <section className="panel" aria-live="polite">
        {done ? (
          <>
            <p>
              <strong>Done.</strong> You now sign in with {done}. We also told
              your previous address about the change.
            </p>
            <p>
              <Link className="primary-button" to="/photographer/profile">
                Back to your profile
              </Link>
            </p>
          </>
        ) : !token ? (
          <p className="error-box" role="alert">
            Use the full link from your email, or ask for a new one from your
            profile.
          </p>
        ) : (
          <>
            <p>
              Confirm that this address should be your MJ Shoot_it sign-in. You
              need to be signed in to the account you are changing.
            </p>
            {error ? (
              <p className="error-box" role="alert">
                {error}
              </p>
            ) : null}
            {needsSignIn ? (
              <p className="error-box" role="alert">
                Sign in first, then open the link from your email again.{" "}
                <Link to="/photographer/login">Sign in</Link>
              </p>
            ) : null}
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? "Confirming…" : "Confirm new email"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
