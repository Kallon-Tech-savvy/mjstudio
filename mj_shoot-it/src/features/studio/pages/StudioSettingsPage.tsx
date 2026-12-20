import { Check, Minus, Shield } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StudioShell } from "@/components/StudioShell";
import { Icon } from "@/design-system/Icon";
import {
  ApiError,
  getPhotographerMe,
  getStudioSummary,
  type PhotographerUser,
  photographerLogout,
  revokeAllClientLinks,
  type StudioSummary,
  updateStudioSettings,
} from "@/lib/api";
import {
  COUNTRY_CODES,
  dialForCountry,
  primaryCountryForDial,
} from "@/lib/country-codes";
import {
  getStudioRoleMeta,
  hasStudioManagerAccess,
  STUDIO_PERMISSION_MATRIX,
} from "@/lib/studio-roles";
import { useSuccessFeedback } from "@/lib/use-success-feedback";

type SettingsTab = "studio" | "account" | "permissions";

function parseTab(value: string | null): SettingsTab {
  if (value === "account" || value === "permissions") return value;
  return "studio";
}

function PermissionCell({ value }: { value: boolean | string }) {
  if (value === true) {
    return (
      <span className="permission-yes">
        <Icon icon={Check} size="xs" /> Allowed
      </span>
    );
  }
  if (value === false) {
    return (
      <span className="permission-no">
        <Icon icon={Minus} size="xs" /> Not permitted
      </span>
    );
  }
  return <span className="permission-scoped">{value}</span>;
}

function RevokeAllLinks() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const { revokedLinks } = await revokeAllClientLinks();
      setMessage(
        revokedLinks === 0
          ? "There were no active client links."
          : `Turned off ${revokedLinks} client ${revokedLinks === 1 ? "link" : "links"}.`,
      );
      setConfirming(false);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not turn off the links. Nothing was changed.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" aria-labelledby="revoke-all-title">
      <h2 id="revoke-all-title">Turn off all client links</h2>
      <p className="muted">
        Use this if a link or PIN may have leaked. Every client is signed out
        and every link stops working. Photos and galleries are kept.
      </p>
      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}
      {message ? <output className="success-box">{message}</output> : null}
      {confirming ? (
        <div className="inline-actions">
          <ActionButton
            type="button"
            className="danger-button"
            busy={busy}
            disabled={busy}
            onClick={() => void run()}
          >
            {busy ? "Turning off…" : "Yes, turn off all links"}
          </ActionButton>
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="secondary-button"
          onClick={() => {
            setMessage("");
            setConfirming(true);
          }}
        >
          Turn off all client links
        </button>
      )}
    </section>
  );
}

export default function StudioSettingsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get("tab"));

  const [user, setUser] = useState<PhotographerUser | null>(null);
  const [studio, setStudio] = useState<StudioSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [studioName, setStudioName] = useState("");
  const [defaultSelectionEnabled, setDefaultSelectionEnabled] = useState(true);
  const [defaultDownloadsEnabled, setDefaultDownloadsEnabled] = useState(true);
  const [defaultLinkExpiryDays, setDefaultLinkExpiryDays] = useState("");
  // Several countries share a code, so the chosen name is kept as well.
  const [defaultCountryName, setDefaultCountryName] = useState("");
  const [defaultContactCountryCode, setDefaultContactCountryCode] =
    useState("+232");

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const saveFeedback = useSuccessFeedback();

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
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
      const summary = await getStudioSummary();
      setUser(me.user);
      setStudio(summary);
      setStudioName(String(summary.name ?? ""));
      setDefaultSelectionEnabled(summary.defaultSelectionEnabled !== false);
      setDefaultDownloadsEnabled(summary.defaultDownloadsEnabled !== false);
      setDefaultLinkExpiryDays(
        typeof summary.defaultLinkExpiryDays === "number"
          ? String(summary.defaultLinkExpiryDays)
          : "",
      );
      const loadedCode = String(summary.defaultContactCountryCode ?? "+232");
      setDefaultContactCountryCode(loadedCode);
      setDefaultCountryName(primaryCountryForDial(loadedCode));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        navigate("/photographer/login", { replace: true });
        return;
      }
      setLoadError(
        caught instanceof Error
          ? caught.message
          : "Unable to load studio settings.",
      );
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  const roleMeta = getStudioRoleMeta(user?.role);
  const canEditStudio = hasStudioManagerAccess(user?.role);

  const selectTab = (tab: SettingsTab) => {
    setSearchParams(tab === "studio" ? {} : { tab }, { replace: true });
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEditStudio || saving) return;
    const trimmedName = studioName.trim();
    if (!trimmedName) {
      setSaveError("Studio name cannot be blank.");
      return;
    }
    const trimmedCountryCode = defaultContactCountryCode.trim();
    if (!/^\+[1-9]\d{0,3}$/.test(trimmedCountryCode)) {
      setSaveError(
        "Enter a valid country calling code starting with +, such as +232.",
      );
      return;
    }
    let parsedExpiryDays: number | null = null;
    if (defaultLinkExpiryDays.trim() !== "") {
      const parsed = Number(defaultLinkExpiryDays.trim());
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
        setSaveError(
          "Default link expiry must be a whole number between 1 and 365 days, or left blank.",
        );
        return;
      }
      parsedExpiryDays = parsed;
    }

    setSaving(true);
    setSaveError("");
    setSaveNotice("");
    saveFeedback.reset();
    try {
      const updated = await updateStudioSettings({
        name: trimmedName,
        defaultSelectionEnabled,
        defaultDownloadsEnabled,
        defaultLinkExpiryDays: parsedExpiryDays,
        defaultContactCountryCode: trimmedCountryCode,
      });
      setStudio((current) => ({ ...current, ...updated }));
      setStudioName(String(updated.name ?? trimmedName));
      setDefaultSelectionEnabled(updated.defaultSelectionEnabled !== false);
      setDefaultDownloadsEnabled(updated.defaultDownloadsEnabled !== false);
      setDefaultLinkExpiryDays(
        typeof updated.defaultLinkExpiryDays === "number"
          ? String(updated.defaultLinkExpiryDays)
          : "",
      );
      setDefaultContactCountryCode(
        String(updated.defaultContactCountryCode ?? trimmedCountryCode),
      );
      setSaveNotice("Studio settings saved.");
      saveFeedback.confirm(true);
    } catch (caught) {
      setSaveError(
        caught instanceof Error
          ? caught.message
          : "Unable to save studio settings.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await photographerLogout();
    navigate("/photographer/login", { replace: true });
  };

  if (loading) {
    return (
      <StudioShell user={user} studioName={studio?.name}>
        <LoadingScreen label="Loading studio settings…" />
      </StudioShell>
    );
  }

  return (
    <StudioShell
      user={user}
      studioName={studio?.name}
      mainClassName="page-shell studio-library"
      onLogout={handleLogout}
    >
      <header className="library-heading">
        <div>
          <p className="eyebrow">Workspace &amp; access</p>
          <h1>Settings</h1>
          <p className="muted">
            Manage studio defaults, your account details, and role permissions.
          </p>
        </div>
        <span className={`role-badge role-badge-${roleMeta.tone}`}>
          <Icon icon={Shield} size="xs" />
          {roleMeta.label}
        </span>
      </header>

      {loadError ? (
        <div className="error-box" role="alert">
          <p>{loadError}</p>
          <button
            type="button"
            className="secondary-button mt-3"
            onClick={() => void load()}
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <div
            className="settings-subnav"
            role="tablist"
            aria-label="Settings sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "studio"}
              className={`settings-subtab ${activeTab === "studio" ? "is-active" : ""}`}
              onClick={() => selectTab("studio")}
            >
              Studio defaults
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "account"}
              className={`settings-subtab ${activeTab === "account" ? "is-active" : ""}`}
              onClick={() => selectTab("account")}
            >
              Account &amp; role
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "permissions"}
              className={`settings-subtab ${activeTab === "permissions" ? "is-active" : ""}`}
              onClick={() => selectTab("permissions")}
            >
              Role permissions
            </button>
          </div>

          {activeTab === "studio" ? (
            <section
              className="panel"
              aria-labelledby="studio-settings-heading"
            >
              <div className="panel-header compact-header">
                <div>
                  <p className="eyebrow">
                    Studio identity &amp; gallery defaults
                  </p>
                  <h2 id="studio-settings-heading">
                    {studio?.name ?? "Studio settings"}
                  </h2>
                  <p className="muted">
                    New galleries created in this studio inherit these defaults.
                    Individual galleries can still be adjusted later.
                  </p>
                </div>
              </div>

              {!canEditStudio ? (
                <div className="journey-guidance" role="note">
                  <strong>View-only for {roleMeta.label}s</strong>
                  <p>
                    Only studio owners and admins can change studio-wide
                    identity and default gallery rules.
                  </p>
                </div>
              ) : null}

              {saveError ? (
                <div className="error-box" role="alert">
                  {saveError}
                </div>
              ) : null}
              {saveNotice ? (
                <output className="success-box" aria-live="polite">
                  {saveNotice}
                </output>
              ) : null}

              <form
                className="form-stack settings-form"
                onSubmit={(event) => void handleSave(event)}
              >
                <fieldset
                  className="settings-fieldset"
                  disabled={!canEditStudio || saving}
                >
                  <div className="inline-grid two-up">
                    <label className="field" htmlFor="settings-studio-name">
                      <span>Studio name</span>
                      <input
                        id="settings-studio-name"
                        value={studioName}
                        onChange={(event) => {
                          setStudioName(event.target.value);
                          setSaveNotice("");
                          saveFeedback.reset();
                        }}
                        maxLength={200}
                        required
                      />
                    </label>
                    <label className="field" htmlFor="settings-country-code">
                      <span>Default phone country code</span>
                      <select
                        id="settings-country-code"
                        value={defaultCountryName}
                        onChange={(event) => {
                          setDefaultCountryName(event.target.value);
                          setDefaultContactCountryCode(
                            dialForCountry(event.target.value),
                          );
                          setSaveNotice("");
                          saveFeedback.reset();
                        }}
                        required
                      >
                        {COUNTRY_CODES.map((country) => (
                          <option key={country.name} value={country.name}>
                            {country.name} ({country.dial})
                          </option>
                        ))}
                      </select>
                      <small>
                        Used as a reference when recording client WhatsApp or
                        SMS numbers (e.g. +232).
                      </small>
                    </label>
                  </div>

                  <label
                    className="field compact-field"
                    htmlFor="settings-expiry-days"
                  >
                    <span>Default client link expiry (days, optional)</span>
                    <input
                      id="settings-expiry-days"
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      value={defaultLinkExpiryDays}
                      onChange={(event) => {
                        setDefaultLinkExpiryDays(event.target.value);
                        setSaveNotice("");
                        saveFeedback.reset();
                      }}
                      placeholder="No automatic expiry"
                    />
                    <small>
                      When set (1–365 days), new client share links pre-fill
                      this expiry window.
                    </small>
                  </label>

                  <fieldset className="gallery-controls">
                    <legend>
                      Default client permissions for new galleries
                    </legend>
                    <label className="download-choice">
                      <input
                        type="checkbox"
                        checked={defaultSelectionEnabled}
                        onChange={(event) => {
                          setDefaultSelectionEnabled(event.target.checked);
                          setSaveNotice("");
                          saveFeedback.reset();
                        }}
                      />
                      Allow photo selection by default
                    </label>
                    <p className="field-help">
                      Clients can favourite photographs and submit a shortlist.
                    </p>
                    <label className="download-choice">
                      <input
                        type="checkbox"
                        checked={defaultDownloadsEnabled}
                        onChange={(event) => {
                          setDefaultDownloadsEnabled(event.target.checked);
                          setSaveNotice("");
                          saveFeedback.reset();
                        }}
                      />
                      Allow downloads by default
                    </label>
                    <p className="field-help">
                      Individual share invitations still enforce view-only vs.
                      view + download access.
                    </p>
                  </fieldset>
                </fieldset>

                {canEditStudio ? (
                  <div className="inline-actions">
                    <ActionButton
                      type="submit"
                      className="primary-button"
                      busy={saving}
                      confirmed={saveFeedback.confirmed === true}
                      successLabel="Settings saved"
                      disabled={saving || !studioName.trim()}
                    >
                      {saving ? "Saving settings…" : "Save studio settings"}
                    </ActionButton>
                  </div>
                ) : null}
              </form>
            </section>
          ) : null}

          {activeTab === "studio" && user?.role === "owner" ? (
            <RevokeAllLinks />
          ) : null}

          {activeTab === "account" ? (
            <section
              className="panel"
              aria-labelledby="account-settings-heading"
            >
              <div className="panel-header compact-header">
                <div>
                  <p className="eyebrow">Signed-in account</p>
                  <h2 id="account-settings-heading">
                    {user?.displayName ?? "Photographer"}
                  </h2>
                  <p className="muted">{user?.email}</p>
                </div>
                <span className={`role-badge role-badge-${roleMeta.tone}`}>
                  {roleMeta.label}
                </span>
              </div>

              <dl className="delivery-boundaries">
                <div>
                  <dt>Active studio</dt>
                  <dd>{studio?.name ?? "MJ Studio"}</dd>
                </div>
                <div>
                  <dt>Studio role</dt>
                  <dd>{roleMeta.label}</dd>
                </div>
                <div>
                  <dt>Team size</dt>
                  <dd>
                    {studio?.memberCount ?? 1}{" "}
                    {(studio?.memberCount ?? 1) === 1 ? "member" : "members"}
                  </dd>
                </div>
                <div>
                  <dt>Role scope</dt>
                  <dd>{roleMeta.summary}</dd>
                </div>
              </dl>

              <div className="inline-actions settings-account-actions">
                <Link
                  to="/photographer/select-studio"
                  className="secondary-button"
                >
                  Switch studio
                </Link>
                <Link to="/photographer/recover" className="secondary-button">
                  Reset password
                </Link>
                <button
                  type="button"
                  className="button-ghost"
                  onClick={() => void handleLogout()}
                >
                  Log out
                </button>
              </div>
            </section>
          ) : null}

          {activeTab === "permissions" ? (
            <section className="panel" aria-labelledby="permissions-heading">
              <div className="panel-header compact-header">
                <div>
                  <p className="eyebrow">Role-based access</p>
                  <h2 id="permissions-heading">
                    Studio roles &amp; permissions
                  </h2>
                  <p className="muted">
                    Permissions are enforced by the server on every request.
                    Gallery-specific sharing is managed separately inside each
                    gallery.
                  </p>
                </div>
                <Link to="/photographer/team" className="secondary-button">
                  Manage studio team
                </Link>
              </div>

              <div className="permissions-table-wrap">
                <table className="permissions-table">
                  <thead>
                    <tr>
                      <th scope="col">Capability</th>
                      <th
                        scope="col"
                        className={
                          user?.role === "owner" ? "is-current-role" : ""
                        }
                      >
                        Owner
                      </th>
                      <th
                        scope="col"
                        className={
                          user?.role === "admin" ? "is-current-role" : ""
                        }
                      >
                        Admin
                      </th>
                      <th
                        scope="col"
                        className={
                          user?.role === "photographer" ? "is-current-role" : ""
                        }
                      >
                        Photographer
                      </th>
                      <th
                        scope="col"
                        className={
                          user?.role === "assistant" ? "is-current-role" : ""
                        }
                      >
                        Assistant
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {STUDIO_PERMISSION_MATRIX.map((row) => (
                      <tr key={row.capability}>
                        <th scope="row">{row.capability}</th>
                        <td
                          className={
                            user?.role === "owner" ? "is-current-role" : ""
                          }
                        >
                          <PermissionCell value={row.owner} />
                        </td>
                        <td
                          className={
                            user?.role === "admin" ? "is-current-role" : ""
                          }
                        >
                          <PermissionCell value={row.admin} />
                        </td>
                        <td
                          className={
                            user?.role === "photographer"
                              ? "is-current-role"
                              : ""
                          }
                        >
                          <PermissionCell value={row.photographer} />
                        </td>
                        <td
                          className={
                            user?.role === "assistant" ? "is-current-role" : ""
                          }
                        >
                          <PermissionCell value={row.assistant} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}
    </StudioShell>
  );
}
