import { type FormEvent, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { getInquiryForm, submitInquiry } from "@/lib/api";
import { errorMessage, Failure } from "./AccountPages";
import { ActionButton } from "./ActionButton";
import { AuthLayout } from "./AuthLayout";

/**
 * Public inquiry form reached through a studio's referral link. It can only
 * send an inquiry: it shows no galleries, clients or other studio data.
 */
export function PublicInquiryPage() {
  const { code = "" } = useParams();
  const [studioName, setStudioName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const pending = useRef(false);

  useEffect(() => {
    // Keep this page out of search results.
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;
    getInquiryForm(code)
      .then((value) => {
        if (active) setStudioName(value.studioName);
      })
      .catch(() => {
        if (active) setError("This link is no longer active.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [code]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    if (!email.trim() && !phone.trim()) {
      setError("Please give an email address or phone number so we can reply.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await submitInquiry(code, {
        name,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        message: message.trim() || undefined,
        website,
      });
      setSent(true);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      pageTitle="Get in touch"
      title={studioName ? `Contact ${studioName}` : "Get in touch"}
      description="Tell the studio a little about what you need and how to reach you."
    >
      {loading ? (
        <output>Loading…</output>
      ) : sent ? (
        <div aria-live="polite">
          <p>
            <strong>Thank you.</strong> {studioName} has your message and will
            reply using the details you gave.
          </p>
        </div>
      ) : studioName ? (
        <form className="form-stack" onSubmit={submit}>
          <label className="field" htmlFor="inquiry-name">
            Your name
            <input
              id="inquiry-name"
              autoComplete="name"
              required
              maxLength={200}
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field" htmlFor="inquiry-email">
            Email address
            <input
              id="inquiry-email"
              type="email"
              autoComplete="email"
              maxLength={320}
              value={email}
              disabled={busy}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="field" htmlFor="inquiry-phone">
            Phone or WhatsApp (with country code)
            <input
              id="inquiry-phone"
              type="tel"
              autoComplete="tel"
              maxLength={40}
              placeholder="+232…"
              value={phone}
              disabled={busy}
              onChange={(event) => setPhone(event.target.value)}
            />
          </label>
          <p className="field-help">Give at least one way to reach you.</p>
          <label className="field" htmlFor="inquiry-message">
            What are you looking for? (optional)
            <textarea
              id="inquiry-message"
              maxLength={2000}
              rows={4}
              value={message}
              disabled={busy}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          {/* Honeypot: hidden from people and assistive technology. */}
          <div aria-hidden="true" className="visually-hidden">
            <label htmlFor="inquiry-website">
              Leave this empty
              <input
                id="inquiry-website"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
              />
            </label>
          </div>
          <p className="field-help">
            The studio only uses these details to reply to you. Sending this
            does not give anyone access to a gallery.
          </p>
          <Failure message={error} />
          <ActionButton className="primary-button" type="submit" busy={busy}>
            {busy ? "Sending…" : "Send message"}
          </ActionButton>
        </form>
      ) : (
        <Failure message={error} />
      )}
    </AuthLayout>
  );
}
