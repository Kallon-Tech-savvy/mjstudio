import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { ArrowIcon } from "@/components/ArrowIcon";
import { AuthLayout } from "@/components/AuthLayout";
import { PasswordField } from "@/components/PasswordField";
import { PublicInformationLinks } from "@/components/PublicInformationLinks";
import PhotographerGalleriesPage from "@/features/studio/pages/PhotographerGalleriesPage";
import {
  type ClientRecord,
  type GalleryRecord,
  getPhotographerMe,
  getStudioSummary,
  listClients,
  listGalleries,
  type PhotographerUser,
  photographerLogin,
  photographerLogout,
} from "@/lib/api";

function HomePage() {
  return (
    <div className="atelier-home">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <nav className="atelier-nav" aria-label="Main navigation">
        <Link to="/" className="atelier-logo" aria-label="MJ Studio home">
          MJ <span>STUDIO</span>
        </Link>
        <div className="atelier-nav-actions">
          <Link to="/photographer/login" className="atelier-studio-link">
            Studio sign in
          </Link>
          <Link to="/client/access" className="atelier-nav-link">
            Open gallery <ArrowIcon />
          </Link>
        </div>
      </nav>

      <main id="main-content" tabIndex={-1}>
        <section className="atelier-hero" aria-labelledby="home-title">
          <div className="atelier-copy">
            <h1 id="home-title">Your photos, ready to review.</h1>
            <p className="atelier-intro">
              Open the private gallery your photographer shared to choose
              favourites and download photos when they’re ready.
            </p>
            <div className="atelier-actions">
              <Link to="/client/access" className="primary-button">
                Open your gallery <ArrowIcon />
              </Link>
            </div>
            <p className="atelier-reassurance">
              Have the gallery link and six-digit PIN from your photographer?
            </p>
          </div>
          <figure className="gallery-preview">
            <img
              src="/images/wedding.jpg"
              alt="A couple sharing a moment at their outdoor wedding"
              fetchPriority="high"
              width="1400"
              height="933"
            />
          </figure>
        </section>

        <section
          className="atelier-experience"
          aria-labelledby="experience-title"
        >
          <div className="experience-heading">
            <h2 id="experience-title">From gallery to keepsake</h2>
            <p>Everything you need for the next step, in one place.</p>
          </div>
          <ol className="experience-steps">
            <li>
              <span className="journey-number" aria-hidden="true">
                1
              </span>
              <h3>Open your gallery</h3>
              <p>Use the private link and PIN your photographer sent.</p>
            </li>
            <li>
              <span className="journey-number" aria-hidden="true">
                2
              </span>
              <h3>Choose your favourites</h3>
              <p>Review the photos and save the ones you want to keep close.</p>
            </li>
            <li>
              <span className="journey-number" aria-hidden="true">
                3
              </span>
              <h3>Download when ready</h3>
              <p>
                Get your photos when your photographer makes them available.
              </p>
            </li>
          </ol>
        </section>
      </main>
      <footer className="atelier-footer">
        <Link to="/" className="atelier-footer-brand">
          mj studio
        </Link>
        <p>For photographers</p>
        <Link
          to="/photographer/create-account"
          className="photographer-account-link"
        >
          Create account <ArrowIcon />
        </Link>
        <PublicInformationLinks />
      </footer>
    </div>
  );
}

function PhotographerLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const active = useRef(true);
  const loginRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      loginRequest.current?.abort();
    };
  }, []);
  const errorSummary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLock.current) return;
    submitLock.current = true;
    setError("");
    setIsSubmitting(true);

    try {
      loginRequest.current = new AbortController();
      await photographerLogin(
        { email, password, rememberMe },
        loginRequest.current.signal,
      );
      if (!active.current || window.location.pathname !== "/photographer/login")
        return;
      navigate("/photographer/dashboard", { replace: true });
    } catch (caughtError) {
      if (!active.current) return;
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Unable to sign in.",
      );
    } finally {
      submitLock.current = false;
      if (active.current) setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back."
      pageTitle="Sign in"
      description="Prepare galleries and follow client selections."
    >
      <form className="stack" onSubmit={handleSubmit}>
        <label className="field">
          <span>Email</span>
          <input
            disabled={isSubmitting}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@studio.com"
            required
          />
        </label>

        <PasswordField
          id="login-password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          disabled={isSubmitting}
          minLength={8}
        />
        <label className="remember-login">
          <input
            disabled={isSubmitting}
            type="checkbox"
            checked={rememberMe}
            onChange={(event) => setRememberMe(event.target.checked)}
            aria-describedby="remember-login-help"
          />
          Keep me signed in
        </label>
        <p id="remember-login-help" className="field-help">
          Up to 30 days on this device. Leave unchecked on shared devices.
        </p>

        {error ? (
          <div
            ref={errorSummary}
            className="error-box auth-error-summary"
            role="alert"
            tabIndex={-1}
          >
            {error}
          </div>
        ) : null}

        <ActionButton
          busy={isSubmitting}
          className="primary-button"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Signing in..." : "Sign in"}
        </ActionButton>
      </form>

      <div className="auth-create-account">
        <p>New to MJ Studio?</p>
        <Link to="/photographer/create-account" className="secondary-button">
          Create account
        </Link>
        <p className="field-help">
          Verify your email to create your own private studio.
        </p>
      </div>
      <div className="inline-actions">
        <Link to="/photographer/recover">Forgot password?</Link>
        <Link to="/client/access">Client gallery access</Link>
        <Link to="/">Back to home</Link>
      </div>
    </AuthLayout>
  );
}

function PhotographerDashboardPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<PhotographerUser | null>(null);
  const [studio, setStudio] = useState<Record<string, unknown> | null>(null);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [galleries, setGalleries] = useState<GalleryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const meResponse = await getPhotographerMe();
        if (!meResponse?.user) {
          navigate("/photographer/login", { replace: true });
          return;
        }

        const [studioSummary, clientList, galleryList] = await Promise.all([
          getStudioSummary(),
          listClients(1, 10),
          listGalleries(1, 10),
        ]);

        setUser(meResponse.user);
        setStudio(studioSummary);
        setClients(clientList.items ?? []);
        setGalleries(galleryList.items ?? []);
      } catch (caughtError) {
        setError(
          caughtError instanceof Error
            ? caughtError.message
            : "Unable to load dashboard.",
        );
      } finally {
        setIsLoading(false);
      }
    };

    void load();
  }, [navigate]);

  const handleLogout = async () => {
    try {
      await photographerLogout();
      navigate("/photographer/login", { replace: true });
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Unable to sign out.",
      );
    }
  };

  if (isLoading) {
    return (
      <main className="page-shell">
        <div className="panel">
          <p>Loading studio dashboard…</p>
        </div>
      </main>
    );
  }

  return (
    <main className="page-shell dashboard-shell">
      <header className="dashboard-header panel">
        <div>
          <p className="eyebrow">Studio overview</p>
          <h1>{user?.displayName ?? "Photographer"}</h1>
        </div>
        <div className="header-actions">
          <Link to="/photographer/galleries" className="secondary-button">
            Manage galleries
          </Link>
          <button type="button" className="button-ghost" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>

      {error ? <div className="error-box">{error}</div> : null}

      <section className="stats-grid">
        <article className="panel metric-card">
          <span>Studio</span>
          <strong>{String(studio?.name ?? "MJ Studio")}</strong>
          <small>Your photography workspace</small>
        </article>
        <article className="panel metric-card">
          <span>Clients</span>
          <strong>{clients.length}</strong>
          <small>Studio roster</small>
        </article>
        <article className="panel metric-card">
          <span>Galleries</span>
          <strong>{galleries.length}</strong>
          <small>Shared with clients</small>
        </article>
        <article className="panel metric-card">
          <span>Role</span>
          <strong>{user?.role ?? "owner"}</strong>
          <small>Your studio permissions</small>
        </article>
      </section>

      <section className="two-column-layout">
        <div className="panel">
          <div className="panel-header compact-header">
            <div>
              <p className="eyebrow">Needs attention</p>
              <h2>Selection received</h2>
            </div>
            <span className="tag">
              {
                galleries.filter(
                  (gallery) => gallery.selectionStatus === "submitted",
                ).length
              }
            </span>
          </div>
          <ul className="list-stack">
            {galleries.filter(
              (gallery) => gallery.selectionStatus === "submitted",
            ).length === 0 ? (
              <li className="empty-state">
                You’re all caught up. New client selections will appear here.
              </li>
            ) : (
              galleries
                .filter((gallery) => gallery.selectionStatus === "submitted")
                .map((gallery) => (
                  <li
                    key={gallery.galleryId}
                    className="list-row interactive-row"
                  >
                    <div>
                      <strong>{gallery.clientName ?? gallery.name}</strong>
                      <small>
                        {gallery.selectedCount ?? 0} photographs selected ·{" "}
                        {gallery.name}
                      </small>
                    </div>
                    <Link
                      to={`/photographer/galleries/${gallery.galleryId}`}
                      className="tiny-link"
                    >
                      Review →
                    </Link>
                  </li>
                ))
            )}
          </ul>
        </div>

        <div className="panel">
          <div className="panel-header compact-header">
            <h2>Recent galleries</h2>
            <Link to="/photographer/galleries" className="tiny-link">
              View all
            </Link>
          </div>
          <ul className="list-stack">
            {galleries.length === 0 ? (
              <li className="empty-state">
                <strong>Your first gallery starts here.</strong>
                <span>
                  Set up a private space for clients to review their
                  photographs.
                </span>
                <Link to="/photographer/galleries" className="tiny-link">
                  Create a gallery
                </Link>
              </li>
            ) : (
              galleries.map((gallery) => (
                <li key={gallery.galleryId} className="list-row">
                  <div>
                    <strong>{gallery.name}</strong>
                    <small>
                      {gallery.selectionStatus === "submitted"
                        ? "Selection received"
                        : (gallery.status ?? "draft")}
                    </small>
                  </div>
                  <Link
                    to={`/photographer/galleries/${gallery.galleryId}`}
                    className="tiny-link"
                  >
                    Open
                  </Link>
                </li>
              ))
            )}
          </ul>
        </div>
      </section>
    </main>
  );
}

import AppRouter from "@/app/router";
import {
  ClientAccessPage,
  ClientDeliveryPage,
  ClientGalleryPage,
  ClientSelectionCompletionPage,
  ClientSelectionReviewPage,
} from "@/features/client-gallery/ClientGalleryPages";
import PhotographerGalleryDetailPage from "@/features/studio/pages/PhotographerGalleryDetailPage";

export default function App() {
  return (
    <AppRouter
      home={<HomePage />}
      photographerLogin={<PhotographerLoginPage />}
      photographerDashboard={<PhotographerDashboardPage />}
      photographerGalleries={<PhotographerGalleriesPage />}
      photographerGalleryDetail={<PhotographerGalleryDetailPage />}
      clientAccess={<ClientAccessPage />}
      clientGallery={<ClientGalleryPage />}
      clientSelection={<ClientSelectionReviewPage />}
      clientCompletion={<ClientSelectionCompletionPage />}
      clientDelivery={<ClientDeliveryPage />}
    />
  );
}
