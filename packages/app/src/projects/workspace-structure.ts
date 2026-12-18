import type { ProjectDescriptor, WorkspaceDescriptor } from "@/stores/session-store";
import { projectDisplayNameFromProjectId } from "@/utils/project-display-name";
import { compareNames, compareText } from "@/utils/collation";

export interface WorkspaceStructureHostPlacement {
  serverId: string;
  projectId: string;
  iconWorkingDir: string;
  worktreeSupport: "supported" | "unsupported" | "unknown";
  customIconRevision?: string | null;
  iconRevision?: string;
}

export interface WorkspaceStructureProject {
  viewKey: string;
  projectKey: string | null;
  projectName: string;
  projectKind: WorkspaceDescriptor["projectKind"] | "unknown";
  iconWorkingDir: string;
  hosts: WorkspaceStructureHostPlacement[];
  workspaceKeys: string[];
}

export interface WorkspaceStructure {
  projects: WorkspaceStructureProject[];
  /** Workspaces that belong to no project, across every host, in the active sort. */
  unownedWorkspaceKeys: string[];
}

interface WorkspaceStructureSession {
  serverId: string;
  projects: Iterable<ProjectDescriptor>;
  workspaces: Iterable<WorkspaceDescriptor>;
}

export type WorkspaceSort = "manual" | "created" | "lastPrompt";

/**
 * A host running the host-scoped identity experiment stored `host:<serverId>:<path>` as a
 * project's key. Used verbatim, that key made one repository two sidebar projects — one per host —
 * and each of them fought the other for the stored sidebar position: while one host's daemon was
 * still answering, the other's project claimed the plain path key, the stored entry was dropped as
 * a duplicate, and the missing project was re-prepended to the top of the order.
 *
 * COMPAT(legacyHostProjectKey): read the prefix off so the project is identified by its path, the
 * identity the same repository has on every other host. Remove once daemons that wrote it are gone.
 */
const LEGACY_HOST_PROJECT_KEY = /^host:[^:]+:(?<path>.+)$/u;

function normalizeProjectKey(projectKey: string | null): string | null {
  if (!projectKey) return null;
  return LEGACY_HOST_PROJECT_KEY.exec(projectKey)?.groups?.path ?? projectKey;
}

interface WorkspaceSortItem {
  workspaceName: string;
  workspaceKey: string;
  sortTime: number;
}

interface ProjectDraft {
  viewKey: string;
  projectKey: string | null;
  projectName: string;
  hasCustomName: boolean;
  projectKind: WorkspaceDescriptor["projectKind"];
  iconWorkingDir: string;
  hosts: Map<string, WorkspaceStructureHostPlacement>;
  workspaces: WorkspaceSortItem[];
}

/**
 * The single app boundary that turns host-local projects into grouped display projects, and
 * collects the workspaces that belong to no project into one list across hosts.
 */
export function buildWorkspaceStructure(input: {
  sessions: WorkspaceStructureSession[];
  workspaceSort?: WorkspaceSort;
}): WorkspaceStructure {
  const byProject = new Map<string, ProjectDraft>();
  const projectEntries: Array<{
    serverId: string;
    project: ProjectDescriptor;
    projectKey: string | null;
  }> = [];
  const keyCountsByServer = new Map<string, Map<string, number>>();
  const viewKeyByServerProjectId = new Map<string, Map<string, string>>();
  // The session store hands these over as one-shot iterators, so they are read once and shared by
  // every pass below.
  const sessions = input.sessions.map((session) => ({
    serverId: session.serverId,
    projects: [...session.projects],
    workspaces: [...session.workspaces],
  }));

  // A directory that one host knows by its remote and another by its path alone is one project:
  // the daemon already treats a path as the identity when no remote exists, so the remote is the
  // narrower name for the same thing. Without this, creating a workspace on the remote-aware host
  // re-derived its key from the path to the remote, the row split in two, and the new key was
  // prepended to the top of the sidebar as a project nobody had a stored position for.
  const remoteKeyByRootPath = new Map<string, string>();
  for (const session of sessions) {
    for (const project of session.projects) {
      const key = normalizeProjectKey(project.projectKey ?? null);
      if (key?.startsWith("remote:")) {
        remoteKeyByRootPath.set(project.projectRootPath, key);
      }
    }
  }

  for (const session of sessions) {
    for (const project of session.projects) {
      const persistedKey = normalizeProjectKey(project.projectKey ?? null);
      const projectKey =
        persistedKey === project.projectRootPath
          ? (remoteKeyByRootPath.get(project.projectRootPath) ?? persistedKey)
          : persistedKey;
      projectEntries.push({ serverId: session.serverId, project, projectKey });
      if (projectKey) {
        const counts = getOrCreate(keyCountsByServer, session.serverId, () => new Map());
        counts.set(projectKey, (counts.get(projectKey) ?? 0) + 1);
      }
    }
  }

  const allocatedViewKeys = new Set(
    projectEntries.flatMap(({ projectKey }) => (projectKey ? [projectKey] : [])),
  );

  for (const { serverId, project, projectKey } of projectEntries) {
    const viewKey = addProjectToView({
      byProject,
      keyCountsByServer,
      allocatedViewKeys,
      serverId,
      project,
      projectKey,
    });
    getOrCreate(viewKeyByServerProjectId, serverId, () => new Map()).set(
      project.projectId,
      viewKey,
    );
  }

  const unownedWorkspaces: WorkspaceSortItem[] = [];
  for (const session of sessions) {
    for (const workspace of session.workspaces) {
      const item: WorkspaceSortItem = {
        sortTime: workspaceSortTime(workspace, input.workspaceSort),
        workspaceName: workspace.name,
        workspaceKey: `${session.serverId}:${workspace.id}`,
      };
      if (workspace.projectId === null) {
        unownedWorkspaces.push(item);
        continue;
      }
      const viewKey = viewKeyByServerProjectId.get(session.serverId)?.get(workspace.projectId);
      if (!viewKey) continue;
      byProject.get(viewKey)?.workspaces.push(item);
    }
  }
  const compareWorkspaces = (left: WorkspaceSortItem, right: WorkspaceSortItem): number =>
    input.workspaceSort
      ? compareWorkspaceTimes(left, right, input.workspaceSort)
      : compareWorkspaceStructureItems(left, right);

  const projects = Array.from(byProject.values())
    .map((draft) => ({
      viewKey: draft.viewKey,
      projectKey: draft.projectKey,
      projectName: draft.projectName,
      projectKind: draft.projectKind,
      iconWorkingDir: draft.iconWorkingDir,
      hosts: Array.from(draft.hosts.values()),
      workspaceKeys: draft.workspaces
        .sort(compareWorkspaces)
        .map((workspace) => workspace.workspaceKey),
    }))
    .sort(
      (left, right) =>
        compareNames(left.projectName, right.projectName) ||
        compareText(left.viewKey, right.viewKey),
    );
  return {
    projects,
    unownedWorkspaceKeys: unownedWorkspaces
      .sort(compareWorkspaces)
      .map((workspace) => workspace.workspaceKey),
  };
}

export function createProjectViewKey(
  identity:
    | { kind: "equivalence"; projectKey: string }
    | { kind: "placement"; serverId: string; projectId: string },
): string {
  return identity.kind === "equivalence"
    ? identity.projectKey
    : JSON.stringify([identity.serverId, identity.projectId]);
}

function allocatePlacementViewKey(
  allocatedViewKeys: Set<string>,
  serverId: string,
  projectId: string,
): string {
  const legacyKey = createProjectViewKey({ kind: "placement", serverId, projectId });
  if (!allocatedViewKeys.has(legacyKey)) {
    allocatedViewKeys.add(legacyKey);
    return legacyKey;
  }

  for (let suffix = 0; ; suffix += 1) {
    const collisionKey = JSON.stringify(["placement", serverId, projectId, suffix]);
    if (allocatedViewKeys.has(collisionKey)) continue;
    allocatedViewKeys.add(collisionKey);
    return collisionKey;
  }
}

function addProjectToView(input: {
  byProject: Map<string, ProjectDraft>;
  keyCountsByServer: Map<string, Map<string, number>>;
  allocatedViewKeys: Set<string>;
  serverId: string;
  project: ProjectDescriptor;
  projectKey: string | null;
}): string {
  const { byProject, keyCountsByServer, serverId, project, projectKey: sharedKey } = input;
  const canUseSharedKey =
    sharedKey !== null && keyCountsByServer.get(serverId)?.get(sharedKey) === 1;
  const viewKey = canUseSharedKey
    ? createProjectViewKey({ kind: "equivalence", projectKey: sharedKey })
    : allocatePlacementViewKey(input.allocatedViewKeys, serverId, project.projectId);
  const placement: WorkspaceStructureHostPlacement = {
    serverId,
    projectId: project.projectId,
    iconWorkingDir: project.projectRootPath,
    worktreeSupport: project.projectKind === "git" ? "supported" : "unsupported",
    customIconRevision: project.projectCustomIconRevision,
    iconRevision: project.projectIconRevision,
  };
  const draft = byProject.get(viewKey);
  if (!draft) {
    byProject.set(viewKey, {
      viewKey,
      projectKey: sharedKey,
      projectName:
        project.projectCustomName ??
        project.projectDisplayName ??
        projectDisplayNameFromProjectId(project.projectId),
      hasCustomName: Boolean(project.projectCustomName),
      projectKind: project.projectKind,
      iconWorkingDir: project.projectRootPath,
      hosts: new Map([[serverId, placement]]),
      workspaces: [],
    });
  } else {
    if (project.projectCustomName && !draft.hasCustomName) {
      draft.projectName = project.projectCustomName;
      draft.hasCustomName = true;
    }
    draft.hosts.set(serverId, placement);
  }
  return viewKey;
}

function getOrCreate<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  const existing = map.get(key);
  if (existing !== undefined) return existing;
  const value = create();
  map.set(key, value);
  return value;
}

function compareWorkspaceStructureItems(left: WorkspaceSortItem, right: WorkspaceSortItem): number {
  return (
    compareNames(left.workspaceName, right.workspaceName) ||
    compareText(left.workspaceKey, right.workspaceKey)
  );
}

export function workspaceSortTime(
  workspace: Pick<WorkspaceDescriptor, "createdAt" | "lastUserMessageAt">,
  sort: WorkspaceSort | undefined,
): number {
  if (!sort) return 0;
  const time =
    sort === "lastPrompt"
      ? (workspace.lastUserMessageAt ?? workspace.createdAt)
      : workspace.createdAt;
  return time?.getTime() ?? 0;
}

function compareWorkspaceTimes(
  left: WorkspaceSortItem,
  right: WorkspaceSortItem,
  sort: WorkspaceSort,
): number {
  // "created" reads oldest-first so a workspace created now appears last in its project, while
  // "lastPrompt" keeps the most recently used one on top.
  const byTime =
    sort === "created" ? left.sortTime - right.sortTime : right.sortTime - left.sortTime;
  return byTime || left.workspaceKey.localeCompare(right.workspaceKey);
}
