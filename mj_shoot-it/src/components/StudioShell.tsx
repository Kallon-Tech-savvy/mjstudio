import {
  ChevronDown,
  FolderKanban,
  LogOut,
  MessageSquareText,
  Repeat,
  Settings,
  UserRound,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "@/design-system/Icon";
import {
  getPhotographerMe,
  getStudioSummary,
  type PhotographerUser,
  photographerLogout,
} from "@/lib/api";
import { initialsFor } from "@/lib/initials";
import { getStudioRoleMeta } from "@/lib/studio-roles";

type StudioShellProps = {
  user?: PhotographerUser | null;
  studioName?: string | null;
  mainClassName?: string;
  onLogout?: () => Promise<void> | void;
  children: ReactNode;
};

const NAV_TABS = [
  {
    to: "/photographer/dashboard",
    label: "Dashboard",
    match: "/photographer/dashboard",
  },
  {
    to: "/photographer/galleries",
    label: "Galleries",
    match: "/photographer/galleries",
  },
  {
    to: "/photographer/clients",
    label: "Clients",
    match: "/photographer/clients",
  },
  { to: "/photographer/team", label: "Team", match: "/photographer/team" },
] as const;

export function StudioShell({
  user: propUser,
  studioName: propStudioName,
  mainClassName = "page-shell",
  onLogout,
  children,
}: StudioShellProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [fetchedUser, setFetchedUser] = useState<PhotographerUser | null>(null);
  const [fetchedStudioName, setFetchedStudioName] = useState<string>("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tabsRef = useRef<HTMLElement>(null);

  const user = propUser ?? fetchedUser;
  const studioName = propStudioName ?? fetchedStudioName;
  const roleMeta = getStudioRoleMeta(user?.role);

  useEffect(() => {
    if (propUser !== undefined && propStudioName !== undefined) return;
    let active = true;
    if (propUser === undefined) {
      void getPhotographerMe()
        .then((session) => {
          if (!active) return;
          if (session?.user) setFetchedUser(session.user);
          const matchedStudio = session?.studios?.find(
            (s) => s.studioId === session.user?.studioId,
          );
          if (matchedStudio?.name && propStudioName === undefined) {
            setFetchedStudioName(matchedStudio.name);
          }
        })
        .catch(() => {
          /* Page-level auth checks handle redirects; keep shell resilient for minimal fixtures. */
        });
    }
    if (propStudioName === undefined) {
      void getStudioSummary()
        .then((summary) => {
          if (active && summary?.name) setFetchedStudioName(summary.name);
        })
        .catch(() => {
          /* Optional in minimal test fixtures. */
        });
    }
    return () => {
      active = false;
    };
  }, [propUser, propStudioName]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: close the menu whenever the route changes
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const frame = requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus();
    });
    const handlePointer = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
      cancelAnimationFrame(frame);
    };
  }, [menuOpen]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    );
    if (items.length === 0) return;
    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : event.key === "ArrowDown"
            ? (currentIndex + 1) % items.length
            : (currentIndex - 1 + items.length) % items.length;
    items[nextIndex]?.focus();
  };

  // On phones the tabs scroll sideways; keep the current page's tab in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run on every route change
  useEffect(() => {
    const strip = tabsRef.current;
    const current = strip?.querySelector<HTMLElement>("[aria-current='page']");
    if (!strip || !current) return;
    strip.scrollLeft =
      current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);

  const handleLogoutClick = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      if (onLogout) {
        await onLogout();
      } else {
        await photographerLogout();
        navigate("/photographer/login", { replace: true });
      }
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="studio-shell-frame">
      <a className="skip-link" href="#studio-main-content">
        Skip to content
      </a>
      <header className="studio-topbar">
        <div className="studio-topbar-inner">
          <div className="studio-topbar-brand">
            <Link
              to="/photographer/dashboard"
              className="home-logo"
              aria-label="mjSTUDIO dashboard"
            >
              mj<span>STUDIO</span>
            </Link>
            {studioName ? (
              <span className="studio-workspace-chip" title={studioName}>
                {studioName}
              </span>
            ) : null}
          </div>

          <nav
            ref={tabsRef}
            className="studio-topbar-tabs"
            aria-label="Studio workspace navigation"
          >
            {NAV_TABS.map((tab) => {
              const active =
                pathname === tab.match ||
                (tab.match !== "/photographer/dashboard" &&
                  pathname.startsWith(`${tab.match}/`));
              return (
                <Link
                  key={tab.to}
                  to={tab.to}
                  className={`studio-topbar-tab ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>

          <div className="studio-user-menu-wrap" ref={menuRef}>
            <button
              ref={triggerRef}
              type="button"
              className="studio-user-trigger"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-controls="studio-user-menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span className="studio-user-avatar" aria-hidden="true">
                {initialsFor(user?.displayName)}
              </span>
              <span className="studio-user-identity">
                <span className="studio-user-name">
                  {user?.displayName ?? "Studio account"}
                </span>
                <span
                  className={`role-badge role-badge-${roleMeta.tone}`}
                  title={roleMeta.summary}
                >
                  {roleMeta.label}
                </span>
              </span>
              <Icon
                icon={ChevronDown}
                size="xs"
                className="studio-user-trigger-chevron"
              />
            </button>

            {menuOpen ? (
              <div
                id="studio-user-menu"
                className="studio-user-dropdown"
                role="menu"
                aria-label="Account and role menu"
                onKeyDown={handleMenuKeyDown}
              >
                <div className="studio-user-card">
                  <span className="studio-user-avatar" aria-hidden="true">
                    {initialsFor(user?.displayName)}
                  </span>
                  <div className="studio-user-card-text">
                    <strong>{user?.displayName ?? "Studio account"}</strong>
                    {user?.email ? (
                      <span className="studio-user-card-email">
                        {user.email}
                      </span>
                    ) : null}
                    <span className="studio-user-card-meta">
                      <span
                        className={`role-badge role-badge-${roleMeta.tone}`}
                        title={roleMeta.summary}
                      >
                        {roleMeta.label}
                      </span>
                      {studioName ? <span>{studioName}</span> : null}
                    </span>
                  </div>
                </div>
                <div className="studio-user-dropdown-links">
                  <Link
                    to="/photographer/profile"
                    role="menuitem"
                    className="studio-user-dropdown-item"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon icon={UserRound} size="sm" />
                    Your profile
                  </Link>
                  <Link
                    to="/photographer/settings"
                    role="menuitem"
                    className="studio-user-dropdown-item"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon icon={Settings} size="sm" />
                    Settings &amp; role permissions
                  </Link>
                  <Link
                    to="/photographer/projects"
                    role="menuitem"
                    className="studio-user-dropdown-item"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon icon={FolderKanban} size="sm" />
                    Projects
                  </Link>
                  <Link
                    to="/photographer/inquiries"
                    role="menuitem"
                    className="studio-user-dropdown-item"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon icon={MessageSquareText} size="sm" />
                    Inquiries
                  </Link>
                  <Link
                    to="/photographer/select-studio"
                    role="menuitem"
                    className="studio-user-dropdown-item"
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon icon={Repeat} size="sm" />
                    Switch studio
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    className="studio-user-dropdown-item is-danger"
                    disabled={loggingOut}
                    onClick={() => void handleLogoutClick()}
                  >
                    <Icon icon={LogOut} size="sm" />
                    {loggingOut ? "Logging out…" : "Log out"}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <main id="studio-main-content" className={mainClassName} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
