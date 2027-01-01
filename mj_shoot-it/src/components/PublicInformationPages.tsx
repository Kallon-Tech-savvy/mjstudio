import { Link } from "react-router-dom";
import { AuthLayout } from "./AuthLayout";

export const SUPPORT_EMAIL = "admin@studio.alhajikallon.com";

export function SupportPage() {
  return (
    <AuthLayout
      title="How can we help?"
      description="Support for MJ Shoot_it accounts and gallery access."
      eyebrow="MJ Shoot_it help"
      pageTitle="Contact support"
    >
      <div className="stack information-copy">
        <p>
          For photo choices, retouch requests or permission to download, contact
          your photographer. They control your gallery and its delivery.
        </p>
        <h2>Account or access problems</h2>
        <p>
          Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. Tell us
          which task failed, what you expected, and any error reference shown on
          screen.
        </p>
        <p>
          Never send passwords, verification links, gallery links, PINs, API
          keys or private photographs. Remove these from screenshots before
          sending them.
        </p>
        <h2>Lost access to your email?</h2>
        <p>
          Contact support to discuss recovery. Access is not granted from a
          studio name alone; ownership must be verified before any account
          changes. This page does not automatically transfer ownership or reset
          your account.
        </p>
        <div className="inline-actions">
          <Link to="/photographer/recover">Recover account</Link>
          <Link to="/client/access">Open your gallery</Link>
          <Link to="/">Return home</Link>
        </div>
      </div>
    </AuthLayout>
  );
}

export function PrivacyPage() {
  return (
    <AuthLayout
      title="Your information and photographs"
      description="How MJ Shoot_it handles accounts, private galleries and access."
      eyebrow="MJ Shoot_it privacy"
      pageTitle="Privacy"
    >
      <div className="stack information-copy">
        <h2>Accounts and studio boundaries</h2>
        <p>
          Account details include your email, name and studio information.
          Passwords are stored as hashes and cannot be retrieved. Email
          verification and password recovery use expiring, one-use links sent
          through Resend. Each owner creates a separate private studio.
        </p>
        <h2>Private galleries</h2>
        <p>
          Photographers manage client details, photographs, selections and
          feedback for their studio. Clients use a private invitation and
          matching PIN; they do not need a photographer account. Keep
          invitations and PINs private.
        </p>
        <p>
          Application data and private photo storage use Supabase. The
          application is hosted on Vercel. Gallery permissions govern viewing,
          selection and downloading; short-lived file links may continue to work
          until they expire after a permission change.
        </p>
        <h2>Retention and deletion</h2>
        <p>
          Photographers control how long photos remain in their galleries.
          Expiring or revoking an invitation stops gallery access; it does not
          delete the photographs. Deleting a photo removes application access
          immediately, while stored-file cleanup happens later and depends on
          the processing worker. We do not promise immediate removal of every
          stored copy.
        </p>
        <p>
          Ask your photographer about gallery retention or removal of
          photographs and client information. For account information or privacy
          requests, contact{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. Requests
          require appropriate verification; this page does not perform account
          deletion.
        </p>
        <h2>Sessions and operational records</h2>
        <p>
          Session cookies keep you signed in. Choosing “Keep me signed in”
          allows a photographer session for up to 30 days on that device.
          Operational records help investigate failures and protect access; do
          not include credentials or private gallery links when requesting
          support.
        </p>
        <div className="inline-actions">
          <Link to="/support">Contact support</Link>
          <Link to="/">Return home</Link>
        </div>
      </div>
    </AuthLayout>
  );
}
