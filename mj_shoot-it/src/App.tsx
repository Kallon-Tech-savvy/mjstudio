import { ArrowRight, Download, Heart, Images } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { ArrowIcon } from "@/components/ArrowIcon";
import { AuthLayout } from "@/components/AuthLayout";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PasswordField } from "@/components/PasswordField";
import { PublicInformationLinks } from "@/components/PublicInformationLinks";
import { StatusBadge } from "@/components/StatusBadge";
import { StudioShell } from "@/components/StudioShell";
import { ButtonLink } from "@/design-system/Button";
import { Icon } from "@/design-system/Icon";
import PhotographerGalleriesPage from "@/features/studio/pages/PhotographerGalleriesPage";
import {
  type GalleryRecord,
  getPhotographerMe,
  getStudioSummary,
  listClients,
  listGalleries,
  type PhotographerUser,
  photographerLogin,
  photographerLogout,
  selectPhotographerStudio,
} from "@/lib/api";
import { hasStudioManagerAccess } from "@/lib/studio-roles";

const howItWorks = [
  {
    icon: Images,
    title: "Open",
    text: "Use the private link and six-digit PIN from your photographer.",
  },
  {
    icon: Heart,
    title: "Choose",
    text: "Pick your favourites and leave a note on any photo.",
  },
  {
    icon: Download,
    title: "Download",
    text: "Save your photos when your photographer enables downloads. Ask for retouching if needed.",
  },
];

function HomePage() {
  return (
    <main className="home" id="main-content" tabIndex={-1}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="home-header">
        <Link to="/" className="home-logo" aria-label="mjSTUDIO home">
          mj<span>STUDIO</span>
        </Link>
        <nav aria-label="Main navigation">
          <Link to="/review" className="home-nav-link">
            Product review
          </Link>
          <ButtonLink to="/photographer/login">
            Sign In
          </ButtonLink>
        </nav>
      </header>

      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero-copy">
          <h1 id="home-title">Your photos, ready to choose and keep.</h1>
          <p className="home-lead">
            Open your private gallery, pick your favourites, send notes to your
            photographer, and download your photos.
          </p>
          <ButtonLink to="/client/access">
            Open your gallery <ArrowIcon />
          </ButtonLink>
          <p className="home-help">
            Use the link and six-digit PIN from your photographer.
          </p>
        </div>
        <figure className="home-hero-photo">
          <img
            src="/images/wedding.jpg"
            alt="A couple sharing a moment at their outdoor wedding"
            fetchPriority="high"
            width="1400"
            height="933"
          />
        </figure>
      </section>

      <section className="home-steps" aria-labelledby="steps-title">
        <h2 id="steps-title">How it works</h2>
        <ol>
          {howItWorks.map((step) => (
            <li key={step.title}>
              <span className="home-step-icon">
                <Icon icon={step.icon} size="lg" />
              </span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="home-studio" aria-labelledby="studio-title">
        <div>
          <h2 id="studio-title">Are you a photographer?</h2>
          <p>
            Create a private studio to deliver galleries, collect selections and
            see what needs attention.
          </p>
        </div>
        <ButtonLink to="/photographer/create-account" variant="secondary">
          Create account
        </ButtonLink>
      </section>

      <footer className="home-footer">
        <Link to="/" className="home-footer-brand">
          mj studio
        </Link>
        <PublicInformationLinks />
      </footer>
    </main>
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
      const session = await photographerLogin(
        { email, password, rememberMe },
        loginRequest.current.signal,
      );
      if (!active.current || window.location.pathname !== "/photographer/login")
        return;
      navigate(
        session.selectionRequired
          ? "/photographer/select-studio"
          : "/photographer/dashboard",
        { replace: true },
      );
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
        <ButtonLink to="/photographer/create-account" variant="secondary">
          Create account
        </ButtonLink>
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

function PhotographerStudioSelectionPage() {
  const navigate = useNavigate();
  const [studios, setStudios] = useState<
    Array<{ studioId: string; name: string; role: string }>
  >([]);
  const [activeStudioId, setActiveStudioId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSelecting, setIsSelecting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getPhotographerMe()
      .then((session) => {
        if (!active) return;
        if (!session.authenticated) {
          navigate("/photographer/login", { replace: true });
          return;
        }
        setActiveStudioId(session.user?.studioId ?? null);
        setStudios(session.studios);
        if (session.studios.length === 0) {
          setError(
            "This account is not currently a member of a studio. Ask a studio owner to check your membership.",
          );
        }
      })
      .catch((caughtError) => {
        if (active)
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "Unable to load your studios.",
          );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  const chooseStudio = async (studioId: string) => {
    if (isSelecting) return;
    setIsSelecting(true);
    setError("");
    try {
      await selectPhotographerStudio(studioId);
      navigate("/photographer/dashboard", { replace: true });
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Unable to select this studio.",
      );
    } finally {
      setIsSelecting(false);
    }
  };

  return (
    <AuthLayout
      title="Choose your workspace."
      pageTitle="Select a studio"
      description="Your account can belong to more than one studio. Choose where you want to work in this session."
    >
      {isLoading ? <p>Loading your studios…</p> : null}
      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      {studios.length > 0 ? (
        <fieldset className="stack">
          <legend>Available studios</legend>
          {studios.map((studio) => (
            <button
              key={studio.studioId}
              type="button"
              className="secondary-button"
              disabled={isSelecting}
              onClick={() => void chooseStudio(studio.studioId)}
            >
              <span>
                {studio.name}
                {studio.studioId === activeStudioId ? " · Current" : ""}
              </span>
              <small>{studio.role}</small>
            </button>
          ))}
        </fieldset>
      ) : null}
      <div className="inline-actions">
        <button
          type="button"
          className="button-ghost"
          onClick={() =>
            void photographerLogout().then(() =>
              navigate("/photographer/login", { replace: true }),
            )
          }
        >
          Sign out
        </button>
      </div>
    </AuthLayout>
  );
}

function PhotographerDashboardPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<PhotographerUser | null>(null);
  const [studio, setStudio] = useState<Record<string, unknown> | null>(null);
  const [clientTotal, setClientTotal] = useState(0);
  const [galleryTotal, setGalleryTotal] = useState(0);
  const [galleries, setGalleries] = useState<GalleryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const meResponse = await getPhotographerMe();
        if (!meResponse.authenticated) {
          navigate("/photographer/login", { replace: true });
          return;
        }
        if (meResponse.selectionRequired || !meResponse.user?.studioId) {
          navigate("/photographer/select-studio", { replace: true });
          return;
        }

        const [studioSummary, clientList, galleryList] = await Promise.all([
          getStudioSummary(),
          listClients(1, 10),
          listGalleries(1, 10),
        ]);

        setUser(meResponse.user);
        setStudio(studioSummary);
        // Totals come from the server; a page holds at most 10 rows.
        setClientTotal(clientList.total ?? clientList.items?.length ?? 0);
        setGalleryTotal(galleryList.total ?? galleryList.items?.length ?? 0);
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
      <StudioShell>
        <LoadingScreen label="Loading studio dashboard…" />
      </StudioShell>
    );
  }

  const canManageStudio = hasStudioManagerAccess(user?.role);
  const submittedGalleries = galleries.filter(
    (gallery) => gallery.selectionStatus === "submitted",
  );
  const nextTask = submittedGalleries[0] ?? null;
  const remainingTasks = submittedGalleries.slice(1);

  return (
    <StudioShell
      user={user}
      studioName={studio?.name ? String(studio.name) : undefined}
      mainClassName="page-shell dashboard-shell"
      onLogout={handleLogout}
    >
      <header className="dashboard-header panel">
        <div>
          <p className="eyebrow">
            {studio?.name ? String(studio.name) : "Studio overview"}
          </p>
          <h1>
            Welcome back
            {user?.displayName ? `, ${user.displayName.split(" ")[0]}` : ""}
          </h1>
        </div>
        <div className="header-actions">
          <Link to="/photographer/galleries" className="secondary-button">
            {canManageStudio ? "Manage galleries" : "Open galleries"}
          </Link>
        </div>
      </header>

      {error ? <div className="error-box">{error}</div> : null}

      <section className="dashboard-next-task panel">
        <div className="panel-header compact-header">
          <div>
            <p className="eyebrow">Needs attention</p>
            <h2>Next task</h2>
          </div>
          {submittedGalleries.length > 0 ? (
            <span className="tag">{submittedGalleries.length} waiting</span>
          ) : null}
        </div>

        {nextTask ? (
          <div className="dashboard-next-task-main">
            <div>
              <h3>
                {nextTask.clientName ?? nextTask.name}&apos;s selection
              </h3>
              <p>
                {nextTask.selectedCount ?? 0}{" "}
                {(nextTask.selectedCount ?? 0) === 1
                  ? "photograph"
                  : "photographs"}{" "}
                selected · {nextTask.name}
              </p>
            </div>
            <Link
              to={`/photographer/galleries/${nextTask.galleryId}`}
              className="primary-button"
              aria-label={`Review selection for ${nextTask.clientName ?? nextTask.name}`}
            >
              Review selection <Icon icon={ArrowRight} size="sm" />
            </Link>
          </div>
        ) : (
          <div className="dashboard-next-task-empty">
            <strong>You&apos;re all caught up.</strong>
            <span>New client selections will appear here.</span>
          </div>
        )}

        {remainingTasks.length > 0 ? (
          <ul className="dashboard-more-tasks">
            {remainingTasks.map((gallery) => (
              <li key={gallery.galleryId}>
                <div>
                  <strong>{gallery.clientName ?? gallery.name}</strong>
                  <small>
                    {gallery.selectedCount ?? 0}{" "}
                    {(gallery.selectedCount ?? 0) === 1
                      ? "photograph"
                      : "photographs"}{" "}
                    selected · {gallery.name}
                  </small>
                </div>
                <Link
                  to={`/photographer/galleries/${gallery.galleryId}`}
                  className="tiny-link"
                >
                  Review <Icon icon={ArrowRight} size="sm" />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="stats-grid">
        <Link to="/photographer/clients" className="panel metric-card">
          <span>Clients</span>
          <strong>{clientTotal}</strong>
          <small>View clients</small>
        </Link>
        <Link to="/photographer/galleries" className="panel metric-card">
          <span>Galleries</span>
          <strong>{galleryTotal}</strong>
          <small>View galleries</small>
        </Link>
      </section>

      <section className="dashboard-recent panel">
        <div className="panel-header compact-header">
          <h2>Recent galleries</h2>
          <Link to="/photographer/galleries" className="tiny-link">
            View all
          </Link>
        </div>
        <ul className="list-stack">
          {galleries.length === 0 ? (
            <li className="empty-state">
              <strong>
                {canManageStudio
                  ? "Your first gallery starts here."
                  : "No shared galleries yet."}
              </strong>
              <span>
                {canManageStudio
                  ? "Set up a private space for clients to review their photographs."
                  : "Galleries shared with your account by a studio owner or admin will appear here."}
              </span>
              <Link to="/photographer/galleries" className="tiny-link">
                {canManageStudio ? "Create a gallery" : "View galleries"}
              </Link>
            </li>
          ) : (
            galleries.map((gallery) => (
              <li key={gallery.galleryId} className="list-row">
                <div>
                  <strong>{gallery.name}</strong>
                  <StatusBadge
                    tone={
                      gallery.selectionStatus === "submitted"
                        ? "warning"
                        : gallery.status === "published"
                          ? "success"
                          : "neutral"
                    }
                  >
                    {gallery.deliveredAt
                      ? "Delivered"
                      : gallery.selectionStatus === "submitted"
                        ? "Selection received"
                        : gallery.status === "published"
                          ? "Published"
                          : "Draft"}
                  </StatusBadge>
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
      </section>
    </StudioShell>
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
      photographerStudioSelection={<PhotographerStudioSelectionPage />}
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
