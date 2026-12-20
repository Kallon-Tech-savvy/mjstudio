import {
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { PhoneField } from "@/components/PhoneField";
import {
  type ClientRecord,
  type InquirySource,
  inquirySourceLabels,
} from "@/lib/api";
import { useDefaultDial } from "@/lib/use-default-dial";

/** What the photographer chose: an existing client, or a new one to be created with the gallery. */
export type ClientChoice =
  | { kind: "existing"; client: ClientRecord }
  | {
      kind: "new";
      name: string;
      email?: string;
      phone?: string;
      preferredContactChannel?: "none" | "whatsapp" | "email";
      contactConsentStatus?: "unknown" | "opted_in" | "opted_out";
      inquirySource?: InquirySource;
    };

const EMAIL = /^\S+@\S+\.\S+$/;
const field =
  "w-full rounded-[var(--radius-control)] border border-ma-border bg-ma-panel px-3 py-2.5 text-base text-ma-ink outline-none placeholder:text-ma-muted focus:border-ma-ink";

type Props = {
  clients: ClientRecord[];
  value: ClientChoice | null;
  onChange: (value: ClientChoice | null) => void;
};

/**
 * Search-first client picker: type a name, pick a match, or create the client on the spot.
 * Only the name is required; contact preference and consent are recorded separately.
 */
export function ClientPicker({ clients, value, onChange }: Props) {
  const listId = useId();
  const defaultDial = useDefaultDial();
  const inputRef = useRef<HTMLInputElement>(null);
  const newNameRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [preferredContactChannel, setPreferredContactChannel] = useState<
    "none" | "whatsapp" | "email"
  >("none");
  const [inquirySource, setInquirySource] = useState<InquirySource | "">("");
  const [contactConsentStatus, setContactConsentStatus] = useState<
    "unknown" | "opted_in" | "opted_out"
  >("unknown");

  useEffect(() => {
    if (creating) newNameRef.current?.focus();
  }, [creating]);

  const trimmed = query.trim();
  const matches = useMemo(() => {
    const q = trimmed.toLowerCase();
    if (!q) return clients.slice(0, 6);
    return clients
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          String(c.email ?? "")
            .toLowerCase()
            .includes(q),
      )
      .slice(0, 6);
  }, [clients, trimmed]);
  const exact = clients.some(
    (c) => c.name.trim().toLowerCase() === trimmed.toLowerCase(),
  );
  const canCreate = trimmed.length > 0 && !exact;
  const rowCount = matches.length + (canCreate ? 1 : 0);

  const pick = (client: ClientRecord) => {
    onChange({ kind: "existing", client });
    setOpen(false);
    setQuery("");
  };
  const startCreate = () => {
    setNewName(trimmed);
    setEmail("");
    setPhone("");
    setPreferredContactChannel("none");
    setContactConsentStatus("unknown");
    setCreating(true);
    setOpen(false);
  };
  const choose = (index: number) =>
    index < matches.length ? pick(matches[index]) : startCreate();
  const clear = () => {
    onChange(null);
    setQuery("");
    setCreating(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, Math.max(rowCount - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter" && open && rowCount > 0) {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  if (value) {
    const label = value.kind === "existing" ? value.client.name : value.name;
    const detail =
      value.kind === "existing"
        ? value.client.email || value.client.phone
        : value.email || value.phone;
    return (
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-ma-ink">
          Client
        </span>
        <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-ma-border bg-ma-stone px-3 py-2.5">
          <div className="min-w-0">
            <strong className="block truncate">{label}</strong>
            <span className="block truncate text-sm text-ma-muted">
              {value.kind === "new" ? "New client" : "Existing client"}
              {detail ? ` · ${detail}` : ""}
            </span>
          </div>
          <button
            type="button"
            className="shrink-0 text-sm font-semibold text-ma-ink underline underline-offset-4 hover:text-ma-moss"
            onClick={clear}
          >
            Change
          </button>
        </div>
      </div>
    );
  }

  if (creating) {
    const emailBad = email.trim() !== "" && !EMAIL.test(email.trim());
    const ready =
      newName.trim().length > 0 &&
      !emailBad &&
      (contactConsentStatus !== "opted_in" ||
        (preferredContactChannel === "email"
          ? Boolean(email.trim())
          : preferredContactChannel === "whatsapp"
            ? Boolean(phone.trim())
            : false));
    return (
      <div className="rounded-[var(--radius-panel)] border border-ma-border bg-ma-stone p-4">
        <p className="mb-3 text-sm text-ma-muted">
          New client. Only the name is required.
        </p>
        <div className="space-y-3">
          <input
            className={field}
            aria-label="Client name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Client name"
            ref={newNameRef}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <input
                className={field}
                type="email"
                aria-label="Email (optional)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email (optional)"
              />
              {emailBad ? (
                <p className="mt-1 text-xs text-[var(--danger)]">
                  That does not look like an email address.
                </p>
              ) : null}
            </div>
            <PhoneField
              className="field"
              label="Phone number (optional)"
              value={phone}
              onChange={setPhone}
              defaultDial={defaultDial}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-semibold text-ma-ink">
                Preferred contact channel
              </span>
              <select
                className={field}
                value={preferredContactChannel}
                onChange={(e) =>
                  setPreferredContactChannel(
                    e.target.value as typeof preferredContactChannel,
                  )
                }
              >
                <option value="none">Not set</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold text-ma-ink">
                Contact consent
              </span>
              <select
                className={field}
                value={contactConsentStatus}
                onChange={(e) =>
                  setContactConsentStatus(
                    e.target.value as typeof contactConsentStatus,
                  )
                }
              >
                <option value="unknown">Not recorded</option>
                <option value="opted_in">Opted in</option>
                <option value="opted_out">Opted out</option>
              </select>
            </label>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold text-ma-ink">
              How did they find you? (optional)
            </span>
            <select
              className={field}
              value={inquirySource}
              onChange={(e) =>
                setInquirySource(e.target.value as InquirySource | "")
              }
            >
              <option value="">Not recorded</option>
              {Object.entries(inquirySourceLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs leading-relaxed text-ma-muted">
            Record the client’s stated preference only. This does not send
            WhatsApp or email messages.
          </p>
          {contactConsentStatus === "opted_in" &&
          preferredContactChannel === "none" ? (
            <p className="text-xs text-[var(--danger)]">
              Choose a contact channel before recording opt-in.
            </p>
          ) : null}
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="primary-button"
            disabled={!ready}
            onClick={() => {
              onChange({
                kind: "new",
                name: newName.trim(),
                email: email.trim() || undefined,
                phone: phone.trim() || undefined,
                preferredContactChannel,
                contactConsentStatus,
                ...(inquirySource ? { inquirySource } : {}),
              });
              setCreating(false);
            }}
          >
            Use this client
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setCreating(false)}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <label
        className="mb-1.5 block text-sm font-semibold text-ma-ink"
        htmlFor={`${listId}-input`}
      >
        Who is this shoot for?
      </label>
      <input
        id={`${listId}-input`}
        ref={inputRef}
        className={`${field} py-3 text-lg`}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && rowCount > 0 ? `${listId}-${active}` : undefined
        }
        autoComplete="off"
        placeholder="Type a client name…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
      />
      {open && rowCount > 0 ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Matching clients"
          tabIndex={-1}
          className="absolute z-20 mt-1 w-full overflow-hidden rounded-[var(--radius-panel)] border border-ma-border bg-ma-panel shadow-xl"
        >
          {matches.map((client, index) => (
            <div
              key={client.clientId}
              id={`${listId}-${index}`}
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left ${index === active ? "bg-ma-stone" : "hover:bg-ma-stone/60"}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(client)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  pick(client);
                }
              }}
            >
              <span className="truncate">{client.name}</span>
              <span className="truncate text-sm text-ma-muted">
                {client.email || client.phone || ""}
              </span>
            </div>
          ))}
          {canCreate ? (
            <div
              id={`${listId}-${matches.length}`}
              role="option"
              tabIndex={-1}
              aria-selected={active === matches.length}
              className={`w-full px-4 py-3 text-left font-medium text-ma-moss ${active === matches.length ? "bg-ma-stone" : "hover:bg-ma-stone/60"}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={startCreate}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  startCreate();
                }
              }}
            >
              + Create “{trimmed}” as a new client
            </div>
          ) : null}
        </div>
      ) : null}
      {clients.length === 0 && !trimmed ? (
        <p className="mt-2 text-sm text-ma-muted">
          No clients yet. Type a name to add your first one.
        </p>
      ) : null}
    </div>
  );
}
