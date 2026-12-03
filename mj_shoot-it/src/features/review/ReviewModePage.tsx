import { ArrowUpRight, CheckCircle2, Clock3, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";

const liveCapabilities = [
  {
    title: "Private gallery access",
    detail:
      "Published galleries use a private access link and PIN. Access is checked by the server, with expiry and revocation controls.",
  },
  {
    title: "Client photo review",
    detail:
      "Clients can review photographs, make selections when enabled, and leave feedback for the studio.",
  },
  {
    title: "Studio gallery workflow",
    detail:
      "Authorized studio staff can prepare galleries, manage uploads, review selections and deliver approved photographs.",
  },
];

const roadmap = [
  {
    phase: "Next",
    title: "Client contact preferences",
    detail:
      "Store a preferred contact channel and explicit consent status. This does not send messages.",
  },
  {
    phase: "Planned",
    title: "International phone handling",
    detail:
      "Normalize phone numbers to E.164, defaulting local entry to Sierra Leone (+232) while supporting other countries.",
  },
  {
    phase: "Planned",
    title: "Studio-wide controls",
    detail:
      "Introduce useful team, studio identity and default gallery controls separately from individual gallery settings.",
  },
  {
    phase: "Planned",
    title: "WhatsApp and email delivery",
    detail:
      "Add authorized provider integrations, delivery status, retries and an auditable consent check before sending.",
  },
];

const roles = [
  [
    "Studio owner / admin",
    "Manage studio operations, clients and gallery access.",
  ],
  [
    "Photographer",
    "Prepare galleries, upload photographs and manage client review.",
  ],
  ["Assistant", "Support assigned studio work within granted permissions."],
  [
    "Client",
    "Open an invited gallery, review photographs and use enabled actions.",
  ],
];

export default function ReviewModePage() {
  return (
    <main className="review-page">
      <header className="review-header">
        <Link to="/" className="home-logo" aria-label="MJ Studio home">
          mj<span>STUDIO</span>
        </Link>
        <nav aria-label="Review navigation">
          <Link to="/photographer/login" className="home-nav-link">
            Studio sign in
          </Link>
          <Link to="/client/access" className="home-nav-link">
            Client gallery access
          </Link>
        </nav>
      </header>

      <section className="review-hero">
        <p className="eyebrow">Product walkthrough · Review mode</p>
        <h1>See what works today. Know what comes next.</h1>
        <p className="review-lead">
          A concise guide to MJ Studio’s current gallery workflow, access
          boundaries and planned studio operations. This page uses no client
          records or private photographs.
        </p>
        <div className="review-hero-actions">
          <Link to="/client/access" className="primary-button">
            Open client access <ArrowUpRight size={16} />
          </Link>
          <Link to="/photographer/login" className="secondary-button">
            Studio workspace
          </Link>
        </div>
      </section>

      <section className="review-section" aria-labelledby="live-title">
        <div className="review-section-heading">
          <div>
            <p className="eyebrow">Available now</p>
            <h2 id="live-title">Working product capabilities</h2>
          </div>
          <span className="review-status">
            <CheckCircle2 size={15} /> Live in the product
          </span>
        </div>
        <div className="review-capability-grid">
          {liveCapabilities.map((item) => (
            <article className="review-capability" key={item.title}>
              <ShieldCheck size={20} aria-hidden="true" />
              <h3>{item.title}</h3>
              <p>{item.detail}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="review-section" aria-labelledby="boundaries-title">
        <p className="eyebrow">Who uses which surface</p>
        <h2 id="boundaries-title">Clear workspace boundaries</h2>
        <div className="review-role-list">
          {roles.map(([role, detail]) => (
            <article className="review-role" key={role}>
              <h3>{role}</h3>
              <p>{detail}</p>
            </article>
          ))}
        </div>
        <p className="review-boundary-note">
          Client gallery links are separate from studio sign-in routes. A
          gallery’s access rules apply to that gallery; they do not change
          studio-wide defaults. Server-side authorization remains the authority
          for protected actions.
        </p>
      </section>

      <section className="review-section" aria-labelledby="roadmap-title">
        <div className="review-section-heading">
          <div>
            <p className="eyebrow">Roadmap</p>
            <h2 id="roadmap-title">What is being prepared</h2>
          </div>
          <span className="review-status review-status-planned">
            <Clock3 size={15} /> Not all available yet
          </span>
        </div>
        <div className="review-roadmap">
          {roadmap.map((item) => (
            <article className="review-roadmap-item" key={item.title}>
              <span>{item.phase}</span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <footer className="review-footer">
        <p>
          Review Mode is an information page, not a demonstration account. Use
          your own authorized sign-in or client invitation to access working
          areas.
        </p>
        <Link to="/" className="tiny-link">
          Back to MJ Studio
        </Link>
      </footer>
    </main>
  );
}
