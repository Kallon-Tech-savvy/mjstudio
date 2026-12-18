import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ApiError,
  type ClientRecord,
  getPhotographerMe,
  updateClient,
} from "@/lib/api";
import { loadStudioClients } from "@/lib/load-studio-clients";
import { ClientRelationshipHistory } from "../components/ClientRelationshipHistory";

type ContactChannel = "none" | "whatsapp" | "email";
type ConsentStatus = "unknown" | "opted_in" | "opted_out";

export default function ClientDirectoryPage() {
  const navigate = useNavigate();
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneDirty, setPhoneDirty] = useState(false);
  const [channel, setChannel] = useState<ContactChannel>("none");
  const [consent, setConsent] = useState<ConsentStatus>("unknown");
  const [consentSource, setConsentSource] = useState("");

  const selected =
    clients.find((client) => client.clientId === selectedId) ?? null;
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return clients;
    return clients.filter((client) =>
      [client.name, client.email, client.phone].some((value) =>
        String(value ?? "")
          .toLocaleLowerCase()
          .includes(term),
      ),
    );
  }, [clients, query]);

  const load = useCallback(async () => {
    setLoading(true);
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
      setCanEdit(me.user.role === "owner" || me.user.role === "admin");
      const roster = await loadStudioClients();
      setClients(roster);
      setSelectedId((current) => current || roster[0]?.clientId || "");
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        navigate("/photographer/login", { replace: true });
        return;
      }
      setError(
        caught instanceof Error ? caught.message : "Unable to load clients.",
      );
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setEmail(selected.email ?? "");
    setPhone(selected.phone ?? "");
    setPhoneDirty(false);
    setChannel(selected.preferredContactChannel ?? "none");
    setConsent(selected.contactConsentStatus ?? "unknown");
    setConsentSource(selected.contactConsentSource ?? "");
  }, [selected]);

  const optedInNeedsDetail =
    consent === "opted_in" &&
    (channel === "none" ||
      (channel === "email" && !email.trim()) ||
      (channel === "whatsapp" && !phone.trim()));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !canEdit || optedInNeedsDetail || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await updateClient(selected.clientId, {
        name: name.trim(),
        email: email.trim() || null,
        ...(phoneDirty ? { phone: phone.trim() || null } : {}),
        preferredContactChannel: channel,
        contactConsentStatus: consent,
        contactConsentSource: consentSource.trim() || null,
      });
      setClients((current) =>
        current.map((client) =>
          client.clientId === updated.clientId ? updated : client,
        ),
      );
      setNotice("Client details saved.");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to save client details.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="page-shell studio-library">
      <nav className="studio-masthead" aria-label="Studio navigation">
        <Link to="/photographer/dashboard" className="studio-wordmark">
          mj<span>studio / workspace</span>
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <Link to="/photographer/galleries" className="tiny-link">
            Galleries
          </Link>
          <Link to="/photographer/dashboard" className="tiny-link">
            ← Dashboard
          </Link>
        </div>
      </nav>

      <header className="library-heading">
        <div>
          <p className="eyebrow">The studio / Clients</p>
          <h1>Client directory</h1>
          <p className="muted">
            Keep client details and contact preferences accurate.
          </p>
        </div>
        <span className="library-count">{clients.length} clients</span>
      </header>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? <output className="success-message">{notice}</output> : null}

      {loading ? (
        <output className="panel library-message">
          Loading client directory…
        </output>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(15rem,0.8fr)_minmax(0,1.5fr)]">
          <section className="panel min-w-0 p-4" aria-label="Client list">
            <label className="field block">
              <span>Search clients</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name, email or phone"
                autoComplete="off"
              />
            </label>
            <p className="my-3 text-sm opacity-60">
              {filtered.length} matching clients
            </p>
            {filtered.length ? (
              <ul className="divide-y divide-ma-border">
                {filtered.map((client) => (
                  <li key={client.clientId}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(client.clientId);
                        setNotice("");
                        setError("");
                      }}
                      aria-pressed={selectedId === client.clientId}
                      className={`w-full rounded-lg px-3 py-3 text-left transition-colors ${
                        selectedId === client.clientId
                          ? "bg-ma-stone font-medium"
                          : "hover:bg-ma-stone/60"
                      }`}
                    >
                      <strong className="block truncate">{client.name}</strong>
                      <span className="block truncate text-sm opacity-60">
                        {client.email || client.phone || "No contact details"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-8 text-center text-sm opacity-60">
                {clients.length
                  ? "No clients match this search."
                  : "No clients have been added yet."}
              </p>
            )}
          </section>

          <section
            className="panel min-w-0 p-4 sm:p-6"
            aria-label="Client details"
          >
            {selected ? (
              <>
                <form className="space-y-5" onSubmit={save}>
                  <div>
                    <p className="eyebrow">Client record</p>
                    <h2 className="text-xl font-semibold">{selected.name}</h2>
                    <p className="mt-1 text-sm opacity-60">
                      Contact details and consent record
                    </p>
                  </div>

                  <fieldset disabled={!canEdit || saving} className="space-y-4">
                    <label className="field block">
                      <span>Client name</span>
                      <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        required
                        maxLength={200}
                      />
                    </label>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="field block">
                        <span>Email address</span>
                        <input
                          type="email"
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                        />
                      </label>
                      <label className="field block">
                        <span>Phone number</span>
                        <input
                          type="tel"
                          placeholder="+232 76 123 456"
                          autoComplete="tel"
                          value={phone}
                          onChange={(event) => {
                            setPhone(event.target.value);
                            setPhoneDirty(true);
                          }}
                        />
                        <span className="mt-1 block text-xs text-muted-foreground">
                          Include the country code, such as +232.
                        </span>
                      </label>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="field block">
                        <span>Preferred contact channel</span>
                        <select
                          value={channel}
                          onChange={(event) =>
                            setChannel(event.target.value as ContactChannel)
                          }
                        >
                          <option value="none">Not set</option>
                          <option value="whatsapp">WhatsApp</option>
                          <option value="email">Email</option>
                        </select>
                      </label>
                      <label className="field block">
                        <span>Contact consent</span>
                        <select
                          value={consent}
                          onChange={(event) =>
                            setConsent(event.target.value as ConsentStatus)
                          }
                        >
                          <option value="unknown">Not recorded</option>
                          <option value="opted_in">Opted in</option>
                          <option value="opted_out">Opted out</option>
                        </select>
                      </label>
                    </div>
                    <label className="field block">
                      <span>Consent source or note (optional)</span>
                      <input
                        value={consentSource}
                        onChange={(event) =>
                          setConsentSource(event.target.value)
                        }
                        maxLength={120}
                        placeholder="e.g. Verbal confirmation at booking"
                      />
                    </label>
                  </fieldset>

                  {optedInNeedsDetail ? (
                    <p className="text-sm text-[var(--danger)]" role="alert">
                      An opted-in contact needs a preferred channel and its
                      matching email or phone number.
                    </p>
                  ) : null}
                  <p className="text-sm leading-relaxed opacity-60">
                    This records the client’s stated preference only. It does
                    not send WhatsApp or email messages.
                  </p>
                  {selected.contactConsentRecordedAt ? (
                    <p className="text-xs opacity-50">
                      Consent status last recorded:{" "}
                      {new Date(
                        selected.contactConsentRecordedAt,
                      ).toLocaleString()}
                    </p>
                  ) : null}
                  {!canEdit ? (
                    <p className="text-sm opacity-60">
                      You can view client records. Only studio owners and admins
                      can edit them.
                    </p>
                  ) : (
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={saving || !name.trim() || optedInNeedsDetail}
                    >
                      {saving ? "Saving…" : "Save client"}
                    </button>
                  )}
                </form>
                <ClientRelationshipHistory clientId={selected.clientId} />
              </>
            ) : (
              <div className="py-12 text-center text-sm opacity-60">
                Select a client to view their details.
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import { StudioShell } from "@/components/StudioShell";
import {
  ApiError,
  type ClientRecord,
  getPhotographerMe,
  type PhotographerUser,
  updateClient,
} from "@/lib/api";
import { loadStudioClients } from "@/lib/load-studio-clients";

type ContactChannel = "none" | "whatsapp" | "email";
type ConsentStatus = "unknown" | "opted_in" | "opted_out";

export default function ClientDirectoryPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState<PhotographerUser | null>(null);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneDirty, setPhoneDirty] = useState(false);
  const [channel, setChannel] = useState<ContactChannel>("none");
  const [consent, setConsent] = useState<ConsentStatus>("unknown");
  const [consentSource, setConsentSource] = useState("");

  const selected =
    clients.find((client) => client.clientId === selectedId) ?? null;
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return clients;
    return clients.filter((client) =>
      [client.name, client.email, client.phone].some((value) =>
        String(value ?? "")
          .toLocaleLowerCase()
          .includes(term),
      ),
    );
  }, [clients, query]);

  const load = useCallback(async () => {
    setLoading(true);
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
      setCanEdit(me.user.role === "owner" || me.user.role === "admin");
      const roster = await loadStudioClients();
      setClients(roster);
      setSelectedId((current) => current || roster[0]?.clientId || "");
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        navigate("/photographer/login", { replace: true });
        return;
      }
      setError(
        caught instanceof Error ? caught.message : "Unable to load clients.",
      );
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setEmail(selected.email ?? "");
    setPhone(selected.phone ?? "");
    setPhoneDirty(false);
    setChannel(selected.preferredContactChannel ?? "none");
    setConsent(selected.contactConsentStatus ?? "unknown");
    setConsentSource(selected.contactConsentSource ?? "");
  }, [selected]);

  const optedInNeedsDetail =
    consent === "opted_in" &&
    (channel === "none" ||
      (channel === "email" && !email.trim()) ||
      (channel === "whatsapp" && !phone.trim()));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !canEdit || optedInNeedsDetail || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await updateClient(selected.clientId, {
        name: name.trim(),
        email: email.trim() || null,
        ...(phoneDirty ? { phone: phone.trim() || null } : {}),
        preferredContactChannel: channel,
        contactConsentStatus: consent,
        contactConsentSource: consentSource.trim() || null,
      });
      setClients((current) =>
        current.map((client) =>
          client.clientId === updated.clientId ? updated : client,
        ),
      );
      setNotice("Client details saved.");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to save client details.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <StudioShell
      user={user}
      mainClassName="page-shell studio-library"
    >
      <header className="library-heading">
        <div>
          <p className="eyebrow">The studio / Clients</p>
          <h1>Client directory</h1>
          <p className="muted">
            Keep client details and contact preferences accurate.
          </p>
        </div>
        <span className="library-count">{clients.length} clients</span>
      </header>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? <output className="success-message">{notice}</output> : null}

      {loading ? (
        <output className="panel library-message">
          Loading client directory…
        </output>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(15rem,0.8fr)_minmax(0,1.5fr)]">
          <section className="panel min-w-0 p-4" aria-label="Client list">
            <label className="field block">
              <span>Search clients</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name, email or phone"
                autoComplete="off"
              />
            </label>
            <p className="my-3 text-sm text-ma-muted">
              {filtered.length} matching clients
            </p>
            {filtered.length ? (
              <ul className="divide-y divide-ma-border">
                {filtered.map((client) => (
                  <li key={client.clientId}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(client.clientId);
                        setNotice("");
                        setError("");
                      }}
                      aria-pressed={selectedId === client.clientId}
                      className={`w-full rounded-lg px-3 py-3 text-left transition-colors ${
                        selectedId === client.clientId
                          ? "bg-ma-stone font-medium"
                          : "hover:bg-ma-stone/60"
                      }`}
                    >
                      <strong className="block truncate">{client.name}</strong>
                      <span className="block truncate text-sm text-ma-muted">
                        {client.email || client.phone || "No contact details"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-8 text-center text-sm text-ma-muted">
                {clients.length
                  ? "No clients match this search."
                  : "No clients have been added yet."}
              </p>
            )}
          </section>

          <section
            className="panel min-w-0 p-4 sm:p-6"
            aria-label="Client details"
          >
            {selected ? (
              <form className="space-y-5" onSubmit={save}>
                <div>
                  <p className="eyebrow">Client record</p>
                  <h2 className="text-xl font-semibold">{selected.name}</h2>
                  <p className="mt-1 text-sm text-ma-muted">
                    Contact details and consent record
                  </p>
                </div>

                <fieldset disabled={!canEdit || saving} className="space-y-4">
                  <label className="field block">
                    <span>Client name</span>
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      required
                      maxLength={200}
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="field block">
                      <span>Email address</span>
                      <input
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                      />
                    </label>
                    <label className="field block">
                      <span>Phone number</span>
                      <input
                        type="tel"
                        placeholder="+232 76 123 456"
                        autoComplete="tel"
                        value={phone}
                        onChange={(event) => {
                          setPhone(event.target.value);
                          setPhoneDirty(true);
                        }}
                      />
                      <span className="mt-1 block text-xs text-ma-muted">
                        Include the country code, such as +232.
                      </span>
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="field block">
                      <span>Preferred contact channel</span>
                      <select
                        value={channel}
                        onChange={(event) =>
                          setChannel(event.target.value as ContactChannel)
                        }
                      >
                        <option value="none">Not set</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="email">Email</option>
                      </select>
                    </label>
                    <label className="field block">
                      <span>Contact consent</span>
                      <select
                        value={consent}
                        onChange={(event) =>
                          setConsent(event.target.value as ConsentStatus)
                        }
                      >
                        <option value="unknown">Not recorded</option>
                        <option value="opted_in">Opted in</option>
                        <option value="opted_out">Opted out</option>
                      </select>
                    </label>
                  </div>
                  <label className="field block">
                    <span>Consent source or note (optional)</span>
                    <input
                      value={consentSource}
                      onChange={(event) => setConsentSource(event.target.value)}
                      maxLength={120}
                      placeholder="e.g. Verbal confirmation at booking"
                    />
                  </label>
                </fieldset>

                {optedInNeedsDetail ? (
                  <p className="text-sm text-[var(--danger)]" role="alert">
                    An opted-in contact needs a preferred channel and its
                    matching email or phone number.
                  </p>
                ) : null}
                <p className="text-sm leading-relaxed text-ma-muted">
                  This records the client’s stated preference only. It does not
                  send WhatsApp or email messages.
                </p>
                {selected.contactConsentRecordedAt ? (
                  <p className="text-xs text-ma-muted">
                    Consent status last recorded:{" "}
                    {new Date(
                      selected.contactConsentRecordedAt,
                    ).toLocaleString()}
                  </p>
                ) : null}
                {!canEdit ? (
                  <p className="text-sm text-ma-muted">
                    You can view client records. Only studio owners and admins
                    can edit them.
                  </p>
                ) : (
                  <button
                    className="primary-button"
                    type="submit"
                    disabled={saving || !name.trim() || optedInNeedsDetail}
                  >
                    {saving ? "Saving…" : "Save client"}
                  </button>
                )}
              </form>
            ) : (
              <div className="py-12 text-center text-sm text-ma-muted">
                Select a client to view their details.
              </div>
            )}
          </section>
        </div>
      )}
    </StudioShell>
  );
}
