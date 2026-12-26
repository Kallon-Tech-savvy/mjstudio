import { Check, Copy } from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StudioShell } from "@/components/StudioShell";
import { IconLabel } from "@/design-system/Icon";
import {
  createReferralLink,
  getPhotographerMe,
  getRelationshipAnalytics,
  type InquiryRecord,
  type InquirySource,
  inquirySourceLabels,
  listInquiries,
  listReferralLinks,
  type PhotographerUser,
  type ReferralLink,
  type RelationshipAnalytics,
  removeInquiry,
  revokeReferralLink,
} from "@/lib/api";

const day = (value: string) =>
  new Date(value).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export default function StudioInquiriesPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<PhotographerUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [links, setLinks] = useState<ReferralLink[]>([]);
  const [inquiries, setInquiries] = useState<InquiryRecord[]>([]);
  const [name, setName] = useState("");
  const [source, setSource] = useState<InquirySource>("instagram");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [manager, setManager] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const keepInquiryRef = useRef<HTMLButtonElement>(null);
  const [range, setRange] = useState<"" | "30" | "90" | "365">("");
  const [analytics, setAnalytics] = useState<RelationshipAnalytics | null>(
    null,
  );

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
      const canManage = me.user.role === "owner" || me.user.role === "admin";
      setManager(canManage);
      if (canManage) {
        const [loadedLinks, loadedInquiries] = await Promise.all([
          listReferralLinks(),
          listInquiries(),
        ]);
        setLinks(loadedLinks);
        setInquiries(loadedInquiries);
        // Insights load separately (see the range effect) and never block the inbox.
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to load inquiries.",
      );
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    if (!manager) return;
    let active = true;
    getRelationshipAnalytics(range || undefined)
      .then((result) => active && setAnalytics(result))
      .catch(() => active && setAnalytics(null));
    return () => {
      active = false;
    };
  }, [manager, range]);

  useEffect(() => {
    if (confirming) keepRef.current?.focus();
  }, [confirming]);

  useEffect(() => {
    if (removing) keepInquiryRef.current?.focus();
  }, [removing]);

  useEffect(() => {
    void load();
  }, [load]);

  const linkUrl = (code: string) => `${window.location.origin}/inquire/${code}`;

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await createReferralLink({ name: name.trim(), source });
      setName("");
      setNotice("Referral link created.");
      setLinks(await listReferralLinks());
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to create the link.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function copy(link: ReferralLink) {
    setError("");
    try {
      await navigator.clipboard.writeText(linkUrl(link.code));
      setNotice(`Link for “${link.name}” copied.`);
      setCopied(link.id);
      window.setTimeout(() => setCopied(null), 2500);
    } catch {
      setNotice("");
      setError("Copy isn’t available here. Select the link and copy it.");
    }
  }

  async function discard(inquiryId: string, clientName: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await removeInquiry(inquiryId);
      setRemoving(null);
      setNotice(
        result.clientRemoved
          ? `Inquiry from ${clientName} removed, along with the client record it created.`
          : `Inquiry from ${clientName} removed. The client record stays.`,
      );
      setInquiries(await listInquiries());
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to remove it.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function revoke(link: ReferralLink) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await revokeReferralLink(link.id);
      setConfirming(null);
      setNotice(`“${link.name}” turned off. It no longer accepts inquiries.`);
      setLinks(await listReferralLinks());
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to turn it off.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <StudioShell user={user}>
        <LoadingScreen label="Loading inquiries" />
      </StudioShell>
    );
  }

  const activeLinks = links.filter((link) => !link.revokedAt);
  const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "")}`;

  return (
    <StudioShell user={user} mainClassName="page-shell studio-library">
      <header className="library-heading">
        <div>
          <p className="eyebrow">Studio</p>
          <h1>Inquiries</h1>
          <p className="muted">
            People who wrote to you through your links. Reply, then start their
            gallery.
          </p>
        </div>
      </header>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? <output className="success-box">{notice}</output> : null}

      {!manager ? (
        <p className="field-help">
          Only studio owners and admins can manage referral links and read
          inquiries.
        </p>
      ) : (
        <>
          <section className="panel" aria-labelledby="inquiries-heading">
            <h2 id="inquiries-heading">Recent inquiries</h2>
            {inquiries.length === 0 ? (
              <div className="inquiry-empty">
                <p>
                  <strong>No inquiries yet.</strong>
                </p>
                <p className="muted">
                  {activeLinks.length === 0
                    ? "Create a referral link below and share it where people find you, like your Instagram bio."
                    : "Share one of your links below. New messages will appear here."}
                </p>
              </div>
            ) : (
              <ol className="inquiry-list">
                {inquiries.map((inquiry) => (
                  <li key={inquiry.id} className="inquiry-card">
                    <div className="inquiry-head">
                      <strong>{inquiry.clientName}</strong>
                      <span className="muted">
                        {day(inquiry.createdAt)} · {inquiry.linkName} (
                        {inquirySourceLabels[inquiry.source]})
                      </span>
                    </div>
                    {inquiry.message ? (
                      <p className="inquiry-message">{inquiry.message}</p>
                    ) : null}
                    <p className="muted inquiry-contact">
                      {[inquiry.clientEmail, inquiry.clientPhone]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <div className="inquiry-actions">
                      {inquiry.clientPhone ? (
                        <a
                          className="primary-button"
                          href={waLink(inquiry.clientPhone)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Reply on WhatsApp to ${inquiry.clientName}`}
                        >
                          Reply on WhatsApp
                        </a>
                      ) : inquiry.clientEmail ? (
                        <a
                          className="primary-button"
                          href={`mailto:${inquiry.clientEmail}`}
                          aria-label={`Reply by email to ${inquiry.clientName}`}
                        >
                          Reply by email
                        </a>
                      ) : null}
                      {inquiry.clientPhone && inquiry.clientEmail ? (
                        <a
                          className="secondary-button"
                          href={`mailto:${inquiry.clientEmail}`}
                          aria-label={`Email ${inquiry.clientName}`}
                        >
                          Email
                        </a>
                      ) : null}
                      <Link
                        className="secondary-button"
                        to={`/photographer/galleries?client=${encodeURIComponent(inquiry.clientId)}`}
                        aria-label={`Create gallery for ${inquiry.clientName}`}
                      >
                        Create gallery
                      </Link>
                      <button
                        type="button"
                        className="button-ghost"
                        disabled={busy}
                        aria-label={`Remove inquiry from ${inquiry.clientName}`}
                        onClick={() => setRemoving(inquiry.id)}
                      >
                        Remove
                      </button>
                    </div>
                    {removing === inquiry.id ? (
                      <div className="link-confirm">
                        <p>
                          Remove this inquiry? If it created a client with no
                          galleries, that client record is removed too.
                        </p>
                        <button
                          type="button"
                          className="secondary-button"
                          ref={keepInquiryRef}
                          onClick={() => setRemoving(null)}
                        >
                          Keep it
                        </button>
                        <button
                          type="button"
                          className="danger-button"
                          disabled={busy}
                          onClick={() =>
                            void discard(inquiry.id, inquiry.clientName)
                          }
                        >
                          Yes, remove
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="panel" aria-labelledby="links-heading">
            <h2 id="links-heading">Your referral links</h2>
            <p className="muted">
              Share a link where people find you. Each message becomes a client
              record tagged with that source. A link only lets people write to
              you; it never opens a gallery.
            </p>
            {activeLinks.length === 0 && links.length === 0 ? null : (
              <ul className="link-list">
                {links.map((link) => (
                  <li key={link.id} className="link-row">
                    <div className="link-meta">
                      <strong>{link.name}</strong>
                      <span className="muted">
                        {inquirySourceLabels[link.source]} · {link.inquiryCount}{" "}
                        {link.inquiryCount === 1 ? "inquiry" : "inquiries"} ·{" "}
                        {link.revokedAt
                          ? `turned off ${day(link.revokedAt)}`
                          : `created ${day(link.createdAt)}`}
                      </span>
                    </div>
                    {link.paused && !link.revokedAt ? (
                      <output className="error-box">
                        This link has reached its daily limit and is paused for
                        up to 24 hours. If the messages look like junk, turn the
                        link off.
                      </output>
                    ) : null}
                    {link.revokedAt ? null : (
                      <>
                        <input
                          readOnly
                          aria-label={`Link for ${link.name}`}
                          value={linkUrl(link.code)}
                          onFocus={(event) => event.currentTarget.select()}
                        />
                        {confirming === link.id ? (
                          <div className="link-confirm">
                            <p>
                              Turn off “{link.name}”? It will stop accepting
                              inquiries. Past inquiries stay.
                            </p>
                            <button
                              type="button"
                              className="secondary-button"
                              ref={keepRef}
                              onClick={() => setConfirming(null)}
                            >
                              Keep it
                            </button>
                            <button
                              type="button"
                              className="danger-button"
                              disabled={busy}
                              onClick={() => void revoke(link)}
                            >
                              Yes, turn off
                            </button>
                          </div>
                        ) : (
                          <div className="link-actions">
                            <button
                              type="button"
                              className="primary-button"
                              onClick={() => void copy(link)}
                              aria-label={`Copy link for ${link.name}`}
                            >
                              {copied === link.id ? (
                                <IconLabel icon={Check} label="Copied" />
                              ) : (
                                <IconLabel icon={Copy} label="Copy link" />
                              )}
                            </button>
                            <button
                              type="button"
                              className="button-ghost"
                              disabled={busy}
                              onClick={() => setConfirming(link.id)}
                              aria-label={`Turn off link ${link.name}`}
                            >
                              Turn off
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <details className="new-link" open={links.length === 0}>
              <summary>
                {links.length === 0
                  ? "Create your first link"
                  : "New referral link"}
              </summary>
              <form className="form-stack" onSubmit={create}>
                <label className="field" htmlFor="link-name">
                  Name (for you only)
                  <input
                    id="link-name"
                    maxLength={80}
                    required
                    placeholder="e.g. Instagram bio"
                    value={name}
                    disabled={busy}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <label className="field" htmlFor="link-source">
                  Source
                  <select
                    id="link-source"
                    value={source}
                    disabled={busy}
                    onChange={(event) =>
                      setSource(event.target.value as InquirySource)
                    }
                  >
                    {Object.entries(inquirySourceLabels).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <ActionButton
                  className="primary-button"
                  type="submit"
                  busy={busy}
                  disabled={!name.trim()}
                >
                  {busy ? "Working…" : "Create link"}
                </ActionButton>
              </form>
            </details>
          </section>

          {analytics && ((analytics.sources?.length ?? 0) > 0 || range) ? (
            <section className="panel" aria-labelledby="insights-heading">
              <h2 id="insights-heading">Where your work comes from</h2>
              <p className="muted">
                Counts only, by how clients found you. Repeat clients have more
                than one gallery. Only galleries you can open are counted.
              </p>
              <label className="field" htmlFor="insights-range">
                <span>Period</span>
                <select
                  id="insights-range"
                  value={range}
                  onChange={(event) =>
                    setRange(event.target.value as typeof range)
                  }
                >
                  <option value="">All time</option>
                  <option value="30">Last 30 days</option>
                  <option value="90">Last 90 days</option>
                  <option value="365">Last 12 months</option>
                </select>
              </label>
              <table className="insights-table">
                <caption className="visually-hidden">
                  Clients, inquiries, repeat clients and delivered work by
                  source
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Source</th>
                    <th scope="col">Inquiries</th>
                    <th scope="col">Clients</th>
                    <th scope="col">Repeat</th>
                    <th scope="col">Delivered</th>
                  </tr>
                </thead>
                <tbody>
                  {(analytics.sources ?? []).map((row) => (
                    <tr key={row.source}>
                      <th scope="row">
                        {row.source === "unrecorded"
                          ? "Not recorded"
                          : inquirySourceLabels[row.source]}
                      </th>
                      <td>{row.inquiries}</td>
                      <td>{row.clients}</td>
                      <td>{row.repeatClients}</td>
                      <td>{row.deliveredClients}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
        </>
      )}
    </StudioShell>
  );
}
