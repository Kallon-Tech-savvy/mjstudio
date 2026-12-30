import { ArrowLeft } from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { StatusBadge } from "@/components/StatusBadge";
import { StudioShell } from "@/components/StudioShell";
import { IconLabel } from "@/design-system/Icon";
import {
  ApiError,
  createProject,
  type GalleryRecord,
  getPhotographerMe,
  getProject,
  linkProjectGallery,
  listGalleries,
  listProjects,
  type PhotographerUser,
  type ProjectActivity,
  type ProjectGallery,
  type ProjectRecord,
  type ProjectStatus,
  unlinkProjectGallery,
  updateProject,
} from "@/lib/api";
import { loadStudioClients } from "@/lib/load-studio-clients";

const statusLabels: Record<ProjectStatus, string> = {
  active: "Active",
  completed: "Completed",
  archived: "Archived",
};

export default function PhotographerProjectsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const currentProjectId = useRef(projectId);
  currentProjectId.current = projectId;

  const [user, setUser] = useState<PhotographerUser | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [clients, setClients] = useState<
    Awaited<ReturnType<typeof loadStudioClients>>
  >([]);
  const [galleries, setGalleries] = useState<GalleryRecord[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [newName, setNewName] = useState("");
  const [newClientId, setNewClientId] = useState("");
  const [galleryToLink, setGalleryToLink] = useState("");
  const [pendingUnlink, setPendingUnlink] = useState("");
  const [statusDraft, setStatusDraft] = useState<ProjectStatus>("active");
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError("");
    setNotice("");

    try {
      const me = await getPhotographerMe();
      if (version !== requestVersion.current) return;
      if (!me.authenticated || !me.user) {
        navigate("/photographer/login", { replace: true });
        return;
      }
      if (me.selectionRequired || !me.user.studioId) {
        navigate("/photographer/select-studio", { replace: true });
        return;
      }
      setUser(me.user);

      const manager = me.user.role === "owner" || me.user.role === "admin";
      setCanManage(manager);

      if (projectId) {
        const [detail, galleryResponse] = await Promise.all([
          getProject(projectId),
          manager
            ? listGalleries(1, 100)
            : Promise.resolve({ items: [], total: 0 }),
        ]);
        if (version !== requestVersion.current) return;
        setProject(detail);
        setStatusDraft(detail.status);
        setGalleries(galleryResponse.items);
        setClients([]);
      } else {
        const [projectResponse, roster] = await Promise.all([
          listProjects(1, 100),
          manager ? loadStudioClients() : Promise.resolve([]),
        ]);
        if (version !== requestVersion.current) return;
        setProjects(projectResponse.items);
        setClients(roster);
        setProject(null);
        setGalleries([]);
        setNewClientId((current) => current || roster[0]?.clientId || "");
      }
    } catch (caught) {
      if (version !== requestVersion.current) return;
      if (caught instanceof ApiError && caught.status === 401) {
        navigate("/photographer/login", { replace: true });
        return;
      }
      setError(
        caught instanceof Error ? caught.message : "Unable to load projects.",
      );
    } finally {
      if (version === requestVersion.current) {
        setLoading(false);
      }
    }
  }, [navigate, projectId]);

  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load]);

  const availableGalleries = useMemo(() => {
    if (!project) return [];
    const linked = new Set(
      (project.galleries ?? []).map((gallery) => gallery.galleryId),
    );
    return galleries.filter(
      (gallery) =>
        gallery.clientId === project.clientId &&
        !linked.has(gallery.galleryId) &&
        (!gallery.projectId || gallery.projectId === project.projectId),
    );
  }, [galleries, project]);

  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || !newClientId || !newName.trim() || saving) return;

    setSaving(true);
    setError("");
    try {
      const created = await createProject({
        clientId: newClientId,
        name: newName.trim(),
      });
      navigate(
        `/photographer/projects/${encodeURIComponent(created.projectId)}`,
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to create project.",
      );
    } finally {
      setSaving(false);
    }
  };

  const saveStatus = async () => {
    if (!project || !canManage || saving || statusDraft === project.status) {
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await updateProject(project.projectId, {
        status: statusDraft,
      });
      setProject((current) =>
        current
          ? {
              ...current,
              name: updated.name,
              status: updated.status,
              updatedAt: updated.updatedAt,
            }
          : updated,
      );
      setNotice("Project status updated.");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to update project.",
      );
      setStatusDraft(project.status);
    } finally {
      setSaving(false);
    }
  };

  const addGallery = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!project || !canManage || !galleryToLink || saving) return;

    setSaving(true);
    setError("");
    setNotice("");
    try {
      await linkProjectGallery(project.projectId, galleryToLink);
      setGalleryToLink("");
      if (currentProjectId.current === project.projectId) {
        await load();
        setNotice("Gallery added to this project.");
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to link gallery.",
      );
    } finally {
      setSaving(false);
    }
  };

  const removeGallery = async (galleryId: string) => {
    if (!project || !canManage || saving) return;

    setSaving(true);
    setError("");
    setNotice("");
    try {
      await unlinkProjectGallery(project.projectId, galleryId);
      setPendingUnlink("");
      if (currentProjectId.current === project.projectId) {
        await load();
        setNotice(
          "Gallery removed from this project. The gallery itself was not deleted.",
        );
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unable to unlink gallery.",
      );
    } finally {
      setSaving(false);
    }
  };

  // Active work first; completed and archived projects settle below it.
  const statusRank: Record<ProjectStatus, number> = {
    active: 0,
    completed: 1,
    archived: 2,
  };
  const sortedProjects = [...projects].sort(
    (a, b) => statusRank[a.status] - statusRank[b.status],
  );

  return (
    <StudioShell user={user} mainClassName="page-shell studio-library">
      <header className="library-heading">
        <div>
          <p className="eyebrow">The studio / Projects</p>
          <h1>{project ? project.name : "Projects"}</h1>
          <p className="muted">
            {project
              ? "Keep this client’s galleries organised in one place."
              : "Group related galleries around a client’s photography work."}
          </p>
        </div>
        {project ? (
          <span className="tag">{statusLabels[project.status]}</span>
        ) : (
          <span className="library-count">
            {projects.length} {projects.length === 1 ? "project" : "projects"}
          </span>
        )}
      </header>

      {error ? (
        <div className="error-box" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="secondary-button mt-3"
            onClick={() => void load()}
          >
            Try again
          </button>
        </div>
      ) : null}
      {notice ? (
        <output className="success-message" aria-live="polite">
          {notice}
        </output>
      ) : null}

      {loading ? (
        <output className="panel library-message">
          Loading project workspace…
        </output>
      ) : projectId && project ? (
        <div className="space-y-5">
          <section
            className="panel p-4 sm:p-6"
            aria-labelledby="project-overview-title"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2
                  id="project-overview-title"
                  className="text-xl font-semibold"
                >
                  Project overview
                </h2>
                <p className="mt-1 text-sm text-ma-muted">
                  Client: {project.clientName ?? "Client record"}
                </p>
                <p className="mt-1 text-sm text-ma-muted">
                  {(project.galleries ?? []).length} linked{" "}
                  {(project.galleries ?? []).length === 1
                    ? "gallery"
                    : "galleries"}
                </p>
                {project.delivery ? (
                  <p className="mt-1 text-sm">
                    <strong>{deliveryLabels[project.delivery.state]}</strong>
                    {project.delivery.galleryCount > 0
                      ? ` · ${project.delivery.releasedCount} of ${project.delivery.galleryCount} released to the client`
                      : null}
                  </p>
                ) : null}
              </div>
              {canManage ? (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="field">
                    <span>Project status</span>
                    <select
                      value={statusDraft}
                      onChange={(event) =>
                        setStatusDraft(event.target.value as ProjectStatus)
                      }
                    >
                      <option value="active">Active</option>
                      <option value="completed">Completed</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={saving || statusDraft === project.status}
                    onClick={() => void saveStatus()}
                  >
                    Save status
                  </button>
                </div>
              ) : null}
            </div>
            {canManage && project.status !== "archived" ? (
              <p className="mt-4">
                <Link
                  className="primary-button"
                  to={`/photographer/galleries?client=${encodeURIComponent(project.clientId)}`}
                >
                  Create gallery for {project.clientName ?? "this client"}
                </Link>
              </p>
            ) : null}
            {!canManage ? (
              <p className="mt-4 text-sm text-ma-muted">
                You can view this project. Only studio owners and admins can
                change project details or gallery links.
              </p>
            ) : null}
          </section>

          <section
            className="panel p-4 sm:p-6"
            aria-labelledby="linked-galleries-title"
          >
            <div className="mb-4">
              <p className="eyebrow">Project contents</p>
              <h2 id="linked-galleries-title" className="text-xl font-semibold">
                Linked galleries
              </h2>
              <p className="mt-1 text-sm text-ma-muted">
                A project groups galleries; it does not change who can access
                them.
              </p>
            </div>
            {(project.galleries ?? []).length ? (
              <ul className="divide-y divide-ma-border">
                {(project.galleries ?? []).map((gallery) => (
                  <li
                    key={gallery.galleryId}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <Link
                        className="font-medium underline-offset-4 hover:underline"
                        to={`/photographer/galleries/${encodeURIComponent(gallery.galleryId)}`}
                      >
                        {gallery.name}
                      </Link>
                      <p className="text-sm text-ma-muted">
                        {gallery.publicationStatus ??
                          gallery.workflowStatus ??
                          "Gallery"}
                      </p>
                    </div>
                    {canManage ? (
                      pendingUnlink === gallery.galleryId ? (
                        <div className="flex items-center gap-2">
                          <span className="text-sm">Remove this link?</span>
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={saving}
                            onClick={() =>
                              void removeGallery(gallery.galleryId)
                            }
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="button-ghost"
                            onClick={() => setPendingUnlink("")}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="button-ghost"
                          disabled={saving}
                          onClick={() => setPendingUnlink(gallery.galleryId)}
                        >
                          Unlink
                        </button>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-sm text-ma-muted">
                No linked galleries are visible in this project yet.
              </p>
            )}
            {canManage && project.status !== "archived" ? (
              <form
                className="mt-5 flex flex-col gap-3 border-t border-ma-border pt-5 sm:flex-row sm:items-end"
                onSubmit={addGallery}
              >
                <label className="field min-w-0 flex-1">
                  <span>Add a gallery for this client</span>
                  <select
                    value={galleryToLink}
                    onChange={(event) => setGalleryToLink(event.target.value)}
                    required
                  >
                    <option value="">Choose a gallery</option>
                    {availableGalleries.map((gallery) => (
                      <option key={gallery.galleryId} value={gallery.galleryId}>
                        {gallery.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={
                    saving || !galleryToLink || availableGalleries.length === 0
                  }
                >
                  Add gallery
                </button>
              </form>
            ) : null}
            {canManage && project.status === "archived" ? (
              <p className="mt-4 text-sm text-ma-muted">
                Archived projects cannot receive new galleries.
              </p>
            ) : null}
            {canManage &&
            project.status !== "archived" &&
            availableGalleries.length === 0 ? (
              <p className="mt-2 text-xs text-ma-muted">
                No unlinked galleries for this client are available in your
                gallery list.
              </p>
            ) : null}
          </section>
          {project.activity && project.activity.length > 0 ? (
            <section
              className="panel p-4 sm:p-6"
              aria-labelledby="project-activity-title"
            >
              <h2 id="project-activity-title" className="text-xl font-semibold">
                Recent activity
              </h2>
              <ol className="mt-3 space-y-2 text-sm">
                {project.activity.map((event) => (
                  <li key={event.id} className="flex flex-wrap gap-x-2">
                    <span>{describeActivity(event, project.galleries)}</span>
                    <time className="text-ma-muted" dateTime={event.createdAt}>
                      {new Date(event.createdAt).toLocaleString()}
                    </time>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          <Link to="/photographer/projects" className="tiny-link">
            <IconLabel icon={ArrowLeft} label="Back to projects" />
          </Link>
        </div>
      ) : projectId ? (
        <div className="panel p-6">
          <p>Project could not be loaded.</p>
          <Link to="/photographer/projects" className="tiny-link mt-3">
            Back to projects
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {canManage ? (
            <details
              className="panel p-4 sm:p-6 new-link"
              open={projects.length === 0}
            >
              <summary>
                {projects.length === 0
                  ? "Create your first project"
                  : "New project"}
              </summary>
              {clients.length ? (
                <form
                  className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
                  onSubmit={submitCreate}
                >
                  <label className="field">
                    <span>Project name</span>
                    <input
                      value={newName}
                      onChange={(event) => setNewName(event.target.value)}
                      maxLength={200}
                      required
                      placeholder="e.g. Wedding photography"
                    />
                  </label>
                  <label className="field">
                    <span>Client</span>
                    <select
                      value={newClientId}
                      onChange={(event) => setNewClientId(event.target.value)}
                      required
                    >
                      {clients.map((client) => (
                        <option key={client.clientId} value={client.clientId}>
                          {client.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="submit"
                    className="primary-button"
                    disabled={saving || !newName.trim() || !newClientId}
                  >
                    {saving ? "Creating…" : "Create project"}
                  </button>
                </form>
              ) : (
                <p className="mt-3 text-sm text-ma-muted">
                  Add a client to your studio before creating a project.
                </p>
              )}
            </details>
          ) : null}
          {projects.length ? (
            <section aria-label="Project list">
              <ul className="people-list">
                {sortedProjects.map((item) => (
                  <li key={item.projectId}>
                    <Link
                      to={`/photographer/projects/${encodeURIComponent(item.projectId)}`}
                      className="person-row project-row"
                    >
                      <span>
                        <strong className="block">{item.name}</strong>
                        <span className="text-sm text-ma-muted">
                          {item.clientName ?? "Client"} ·{" "}
                          {canManage
                            ? `${item.galleryCount ?? 0} ${(item.galleryCount ?? 0) === 1 ? "gallery" : "galleries"}`
                            : "Project workspace"}
                        </span>
                      </span>
                      <StatusBadge
                        tone={item.status === "active" ? "success" : "neutral"}
                      >
                        {statusLabels[item.status]}
                      </StatusBadge>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <div className="library-empty">
              <span aria-hidden="true">01 /</span>
              <div>
                <h2>No projects yet.</h2>
                <p className="muted">
                  {canManage
                    ? "Create a project for a client, then link the galleries that belong together."
                    : "Projects shared with your gallery access will appear here."}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </StudioShell>
  );
}

const statusWords: Record<string, string> = {
  active: "active",
  completed: "completed",
  archived: "archived",
};

function describeActivity(
  event: ProjectActivity,
  galleries?: ProjectGallery[],
) {
  const who = event.actorName ?? "Someone";
  const gallery =
    galleries?.find((item) => item.galleryId === event.galleryId)?.name ??
    "a gallery";
  switch (event.eventType) {
    case "project_created":
      return `${who} created the project.`;
    case "project_renamed":
      return `${who} renamed it from “${event.details.from}” to “${event.details.to}”.`;
    case "project_status_changed":
      return `${who} changed the status from ${statusWords[event.details.from ?? ""] ?? event.details.from} to ${statusWords[event.details.to ?? ""] ?? event.details.to}.`;
    case "gallery_linked":
      return `${who} linked ${gallery}.`;
    case "gallery_unlinked":
      return `${who} unlinked ${gallery}.`;
    default:
      return `${who} updated the project.`;
  }
}

const deliveryLabels = {
  not_started: "Delivery not started",
  in_progress: "Delivery in progress",
  delivered: "Delivered",
} as const;
