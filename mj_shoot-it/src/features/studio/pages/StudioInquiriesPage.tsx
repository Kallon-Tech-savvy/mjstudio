import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StudioShell } from "@/components/StudioShell";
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
    } catch {
      setNotice("");
      setError("Copy isn’t available here. Select the link and copy it.");
    }
  }

  async function revoke(link: ReferralLink) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await revokeReferralLink(link.id);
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

  return (
    <StudioShell user={user} mainClassName="page-shell studio-library">
      <header className="library-heading">
        <div>
          <p className="eyebrow">Studio</p>
          <h1>Inquiries</h1>
          <p className="muted">
            Share a referral link where people find you. Anyone who sends a
            message becomes a client record tagged with that source. A link only
            lets people write to you; it never opens a gallery.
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
          {analytics && (analytics.sources.length > 0 || range) ? (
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
                  {analytics.sources.map((row) => (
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
          <section className="panel" aria-labelledby="new-link-heading">
            <h2 id="new-link-heading">New referral link</h2>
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
                  {Object.entries(inquirySourceLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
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
          </section>

          <section className="panel" aria-labelledby="links-heading">
            <h2 id="links-heading">Your referral links</h2>
            {links.length === 0 ? (
              <p className="muted">No referral links yet.</p>
            ) : (
              <ul className="plain-list">
                {links.map((link) => (
                  <li key={link.id}>
                    <strong>{link.name}</strong> ·{" "}
                    {inquirySourceLabels[link.source]} · {link.inquiryCount}{" "}
                    {link.inquiryCount === 1 ? "inquiry" : "inquiries"} ·{" "}
                    {link.revokedAt
                      ? `turned off ${day(link.revokedAt)}`
                      : `created ${day(link.createdAt)}`}
                    {link.revokedAt ? null : (
                      <>
                        <br />
                        <input
                          readOnly
                          aria-label={`Link for ${link.name}`}
                          value={linkUrl(link.code)}
                          onFocus={(event) => event.currentTarget.select()}
                        />{" "}
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void copy(link)}
                          aria-label={`Copy link for ${link.name}`}
                        >
                          Copy
                        </button>{" "}
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={busy}
                          onClick={() => void revoke(link)}
                          aria-label={`Turn off link ${link.name}`}
                        >
                          Turn off
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="inquiries-heading">
            <h2 id="inquiries-heading">Recent inquiries</h2>
            {inquiries.length === 0 ? (
              <p className="muted">No inquiries yet.</p>
            ) : (
              <ol className="plain-list">
                {inquiries.map((inquiry) => (
                  <li key={inquiry.id}>
                    <strong>{inquiry.clientName}</strong> ·{" "}
                    {day(inquiry.createdAt)} · via {inquiry.linkName} (
                    {inquirySourceLabels[inquiry.source]})
                    <br />
                    {[inquiry.clientEmail, inquiry.clientPhone]
                      .filter(Boolean)
                      .join(" · ")}
                    {inquiry.message ? (
                      <>
                        <br />
                        <span>{inquiry.message}</span>
                      </>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </StudioShell>
  );
}
