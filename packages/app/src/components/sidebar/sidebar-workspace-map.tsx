import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ScrollView, Text, View, type LayoutChangeEvent } from "react-native";
import { EditingTextInput } from "@/components/ui/text-input";
import Pencil from "lucide-react-native/icons/pencil";
import { useSidebarWorkspaceRename } from "@/workspace-rename";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { PressHighlight as Pressable } from "@/components/ui/press-highlight";
import { isWeb } from "@/constants/platform";
import type {
  SidebarProjectEntry,
  SidebarWorkspaceEntry,
} from "@/hooks/use-sidebar-workspaces-list";
import { useHosts } from "@/runtime/host-runtime";
import {
  navigateToWorkspace,
  useActiveWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import { useSidebarOrderStore } from "@/stores/sidebar-order-store";
import {
  useSidebarMapLayoutStore,
  type SidebarMapPosition,
} from "@/stores/sidebar-map-layout-store";
import { useEdgePushStore } from "@/stores/edge-push-store";
import { EDGE_PUSH_STAGE_ID } from "@/components/edge-push-stage";
import { useSidebarProjectMarksStore } from "@/stores/sidebar-project-marks-store";
import { useSidebarSeparatorsStore } from "@/stores/sidebar-separators-store";
import { buildSidebarProjectRows } from "@/utils/sidebar-project-rows";
import { mergeWithRemainder } from "@/utils/sidebar-reorder";
import { ProjectHeaderContextItems } from "@/components/sidebar/project-row-actions";
import { SidebarWorkspaceContextMenu } from "@/components/sidebar/sidebar-workspace-menu";
import { useSidebarWorkspaceRowActions } from "@/components/sidebar/use-sidebar-workspace-row-actions";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { useSidebarWorkspacePinController } from "@/hooks/use-sidebar-workspace-pin";
import { useHostFeature } from "@/runtime/host-features";
import { StatusRing } from "@/components/status-ring";

/**
 * The 2D view of the sidebar: every separator is a section, projects sit inside it as a tag cloud,
 * and clicking a project opens its workspaces in a block to the right of all sections, joined to
 * the project by an arrow. Dragging a project into another section rewrites the same order the
 * list uses. Desktop (web) only: the drag and the arrow read DOM geometry.
 * Plan and scenarios: docs/fork/workspace-map-and-filter.md.
 */

// Sizes from the prototype (me/prototypes/workspace-map.html), in pixels, independent of the window.
const GRID = 24; // sections snap to this grid, as in the prototype
const snap = (v: number) => Math.round(v / GRID) * GRID;
// The whole map is this wide; what does not fit in the sidebar is parked off-screen left and
// revealed by the left edge zone (components/edge-push-stage.tsx).
const MAP_WIDTH = 672;
const UNCATEGORIZED_KEY = "__uncategorized";

// failed, needs input, running, finished-unread; `done` carries no dot
const STATUS_ORDER = ["failed", "needs_input", "running", "attention"] as const;
type DotBucket = (typeof STATUS_ORDER)[number];

interface MapSection {
  key: string;
  label: string | null;
  projects: SidebarProjectEntry[];
}

interface DragState {
  projectKey: string;
  startX: number;
  startY: number;
  moved: boolean;
  x: number;
  y: number;
  overSection: string | null;
  beforeProject: string | null;
}

/**
 * Records, for every project, the workspace last opened in the main window, so the map can reopen
 * it. Mounted with the sidebar in both modes: workspaces opened from the list count too.
 */
export function useRememberSidebarMapWorkspace(projects: readonly SidebarProjectEntry[]): void {
  const activeSelection = useActiveWorkspaceSelection();
  const rememberWorkspace = useSidebarMapLayoutStore((state) => state.rememberWorkspace);
  useEffect(() => {
    if (!activeSelection) return;
    for (const project of projects) {
      const placement = project.workspaces.find(
        (w) =>
          w.serverId === activeSelection.serverId && w.workspaceId === activeSelection.workspaceId,
      );
      if (placement) {
        rememberWorkspace(project.viewKey, placement.workspaceKey);
        return;
      }
    }
  }, [activeSelection, projects, rememberWorkspace]);
}

export function SidebarWorkspaceMap({
  projects,
  workspaceEntriesByKey,
}: {
  projects: SidebarProjectEntry[];
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
}) {
  const projectOrder = useSidebarOrderStore((state) => state.projectOrder);
  const setProjectOrder = useSidebarOrderStore((state) => state.setProjectOrder);
  const separators = useSidebarSeparatorsStore((state) => state.separators);
  const markedKeys = useSidebarProjectMarksStore((state) => state.markedProjectViewKeys);
  const hosts = useHosts();
  const activeSelection = useActiveWorkspaceSelection();

  const [query, setQuery] = useState("");
  const [openProjectKey, setOpenProjectKey] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [arrow, setArrow] = useState<{ x0: number; y: number; width: number } | null>(null);
  const canvasRef = useRef<View>(null);
  const tagRefs = useRef(new Map<string, View>());

  const rows = useMemo(
    () => buildSidebarProjectRows({ projects, separators, projectOrder }),
    [projects, separators, projectOrder],
  );

  // Rows before the first separator form their own section at the top.
  const sections = useMemo(() => {
    const result: MapSection[] = [{ key: UNCATEGORIZED_KEY, label: null, projects: [] }];
    for (const row of rows) {
      if (row.kind === "separator") {
        result.push({ key: row.key, label: row.separator.label, projects: [] });
      } else {
        result[result.length - 1].projects.push(row.project);
      }
    }
    return result.filter(
      (section) => section.key !== UNCATEGORIZED_KEY || section.projects.length > 0,
    );
  }, [rows]);

  // ---- section layout: saved positions, else packed into columns; never overlapping ----
  const savedPositions = useSidebarMapLayoutStore((state) => state.positions);
  const setSavedPositions = useSidebarMapLayoutStore((state) => state.setPositions);
  const [canvasWidth, setCanvasWidth] = useState(0);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [sectionDrag, setSectionDrag] = useState<{ key: string; x: number; y: number } | null>(
    null,
  );
  // The map is split into three equal columns: two for sections, the right one for the open
  // project's workspaces.
  const columns = 2;
  const columnWidth = Math.max(120, Math.floor((canvasWidth - 2 * GRID) / 3));
  const wideWidth = 2 * columnWidth + GRID;
  const flyX = 2 * (columnWidth + GRID);
  const columnX = useCallback((i: number) => i * (columnWidth + GRID), [columnWidth]);
  const layout = useMemo(() => {
    const result = new Map<string, SidebarMapPosition & { width: number }>();
    const colY = Array.from({ length: columns }, () => 0);
    for (const section of sections) {
      const height = heights[section.key] ?? 0;
      const isTop = section.key === UNCATEGORIZED_KEY;
      const width = isTop ? wideWidth : columnWidth;
      const saved = savedPositions[section.key];
      let pos = saved
        ? {
            x: isTop
              ? 0
              : columnX(
                  Math.min(columns - 1, Math.max(0, Math.round(saved.x / (columnWidth + GRID)))),
                ),
            y: saved.y,
          }
        : undefined;
      if (!pos) {
        if (isTop) pos = { x: 0, y: 0 };
        else {
          const i = colY.indexOf(Math.min(...colY));
          pos = { x: columnX(i), y: colY[i] };
        }
      }
      if (isTop) colY.fill(snap(pos.y + height + GRID));
      else {
        const i = Math.min(columns - 1, Math.max(0, Math.round(pos.x / (columnWidth + GRID))));
        colY[i] = Math.max(colY[i], snap(pos.y + height + GRID));
      }
      result.set(section.key, { ...pos, width });
    }
    if (sectionDrag) {
      const current = result.get(sectionDrag.key);
      if (current) result.set(sectionDrag.key, { ...current, x: sectionDrag.x, y: sectionDrag.y });
    }
    // push lower sections down so that nothing overlaps
    const placed = [...result.entries()].sort((a, b) => a[1].y - b[1].y);
    for (let i = 0; i < placed.length; i++) {
      const [key, a] = placed[i];
      if (key === sectionDrag?.key) continue;
      for (let j = 0; j < i; j++) {
        const [otherKey, b] = placed[j];
        const bh = heights[otherKey] ?? 0;
        const overlapX = a.x < b.x + b.width && b.x < a.x + a.width;
        if (overlapX && a.y < b.y + bh + GRID) a.y = snap(b.y + bh + GRID);
      }
    }
    return result;
  }, [columnWidth, columnX, heights, savedPositions, sectionDrag, sections, wideWidth]);
  const canvasHeight = useMemo(() => {
    let bottom = 0;
    for (const [key, pos] of layout) bottom = Math.max(bottom, pos.y + (heights[key] ?? 0));
    return bottom + GRID;
  }, [heights, layout]);

  const handleSectionLayout = useCallback((key: string, height: number) => {
    setHeights((current) => (current[key] === height ? current : { ...current, [key]: height }));
  }, []);

  const handleSectionPointerDown = useCallback(
    (
      key: string,
      event: { nativeEvent: { clientX: number; clientY: number; button?: number } },
    ) => {
      if (!isWeb || (event.nativeEvent.button ?? 0) !== 0) return;
      const start = layout.get(key);
      if (!start) return;
      const { clientX, clientY } = event.nativeEvent;
      const lastColumn = start.width > columnWidth ? 0 : columns - 1;
      let last = { key, x: start.x, y: start.y };
      const onMove = (e: PointerEvent) => {
        last = {
          key,
          x: columnX(
            Math.min(
              lastColumn,
              Math.max(0, Math.round((start.x + e.clientX - clientX) / (columnWidth + GRID))),
            ),
          ),
          y: Math.max(0, snap(start.y + e.clientY - clientY)),
        };
        setSectionDrag(last);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        // freeze the whole layout once the user arranges anything
        const next: Record<string, SidebarMapPosition> = {};
        for (const [k, pos] of layout) next[k] = { x: pos.x, y: pos.y };
        next[key] = { x: last.x, y: last.y };
        setSavedPositions(next);
        setSectionDrag(null);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [columnWidth, columnX, layout, setSavedPositions],
  );

  const hostLabelById = useMemo(
    () => new Map(hosts.map((host) => [host.serverId, host.label.trim()])),
    [hosts],
  );
  const markedSet = useMemo(() => new Set(markedKeys), [markedKeys]);

  const searchHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return new Set<string>();
    const hits = new Set<string>();
    for (const project of projects) {
      const inWorkspaces = project.workspaces.some((placement) => {
        const entry = workspaceEntriesByKey.get(placement.workspaceKey);
        return [placement.name, entry?.currentBranch ?? ""].some((s) =>
          s.toLowerCase().includes(q),
        );
      });
      if (inWorkspaces || project.projectName.toLowerCase().includes(q)) hits.add(project.viewKey);
    }
    return hits;
  }, [projects, query, workspaceEntriesByKey]);

  const dotsFor = useCallback(
    (project: SidebarProjectEntry): DotBucket[] =>
      STATUS_ORDER.filter((bucket) =>
        project.workspaces.some(
          (placement) => workspaceEntriesByKey.get(placement.workspaceKey)?.statusBucket === bucket,
        ),
      ),
    [workspaceEntriesByKey],
  );

  // The workspace open in the main window opens its project here. Only a change of the active
  // workspace does it, so a project opened by hand stays open until the selection moves.
  const activeProjectKey = useMemo(() => {
    if (!activeSelection) return null;
    const project = projects.find((p) =>
      p.workspaces.some(
        (w) =>
          w.serverId === activeSelection.serverId && w.workspaceId === activeSelection.workspaceId,
      ),
    );
    return project?.viewKey ?? null;
  }, [activeSelection, projects]);
  useEffect(() => {
    if (!activeProjectKey) return;
    setOpenProjectKey(activeProjectKey);
    if (!isWeb) return;
    const tag = tagRefs.current.get(activeProjectKey) as unknown as HTMLElement | undefined;
    tag?.scrollIntoView?.({ block: "nearest" });
  }, [activeProjectKey]);

  const openProject = projects.find((project) => project.viewKey === openProjectKey) ?? null;

  // The arrow runs from the open project's tag to the block just right of the map (over the chat).
  const measureArrow = useCallback(() => {
    if (!isWeb || !openProjectKey) {
      setArrow(null);
      return;
    }
    const canvas = canvasRef.current as unknown as HTMLElement | null;
    const tag = tagRefs.current.get(openProjectKey) as unknown as HTMLElement | undefined;
    if (!canvas || !tag) {
      setArrow(null);
      return;
    }
    // canvas coordinates: the block sits in the third column and scrolls with the sections
    const c = canvas.getBoundingClientRect();
    const t = tag.getBoundingClientRect();
    const x0 = t.right - c.left + 2;
    setArrow({ x0, y: t.top - c.top + t.height / 2, width: Math.max(6, flyX - x0) });
  }, [flyX, openProjectKey]);
  useLayoutEffect(measureArrow, [measureArrow, sections, query, layout]);
  const handleCanvasLayout = useCallback(
    (event: LayoutChangeEvent) => {
      setCanvasWidth(event.nativeEvent.layout.width);
      measureArrow();
    },
    [measureArrow],
  );

  // ---- drag a project into another section (web pointer events) ----
  const dragRef = useRef<DragState | null>(null);
  const moveProject = useCallback(
    (projectKey: string, sectionKey: string, beforeProject: string | null) => {
      const keys = rows.map((row) => row.key).filter((key) => key !== projectKey);
      let index: number;
      if (beforeProject) {
        index = keys.indexOf(beforeProject);
      } else {
        // end of the section: right before the next separator, or the end of the list
        const start = sectionKey === UNCATEGORIZED_KEY ? -1 : keys.indexOf(sectionKey);
        const next = keys.findIndex((key, i) => i > start && key.startsWith("separator:"));
        index = next === -1 ? keys.length : next;
      }
      keys.splice(index < 0 ? keys.length : index, 0, projectKey);
      setProjectOrder(
        mergeWithRemainder({ currentOrder: projectOrder, reorderedVisibleKeys: keys }),
      );
    },
    [projectOrder, rows, setProjectOrder],
  );

  // A click on a project opens it right away: a running workspace first, then the one last opened
  // in that project, then one with a status mark (needs input, finished, failed), else the first.
  const lastWorkspaceByProject = useSidebarMapLayoutStore((state) => state.lastWorkspaceByProject);
  const openBestWorkspace = useCallback(
    (projectKey: string) => {
      const project = projects.find((p) => p.viewKey === projectKey);
      if (!project || project.workspaces.length === 0) return;
      const bucketOf = (w: (typeof project.workspaces)[number]) =>
        workspaceEntriesByKey.get(w.workspaceKey)?.statusBucket;
      const lastKey = lastWorkspaceByProject[projectKey];
      const target =
        project.workspaces.find((w) => bucketOf(w) === "running") ??
        project.workspaces.find((w) => w.workspaceKey === lastKey) ??
        project.workspaces.find((w) => {
          const bucket = bucketOf(w);
          return bucket === "needs_input" || bucket === "attention" || bucket === "failed";
        }) ??
        project.workspaces[0];
      navigateToWorkspace({ serverId: target.serverId, workspaceId: target.workspaceId });
    },
    [lastWorkspaceByProject, projects, workspaceEntriesByKey],
  );

  const handleTagPointerDown = useCallback(
    (
      projectKey: string,
      event: { nativeEvent: { clientX: number; clientY: number; button?: number } },
    ) => {
      if (!isWeb || (event.nativeEvent.button ?? 0) !== 0) return;
      const { clientX, clientY } = event.nativeEvent;
      const state: DragState = {
        projectKey,
        startX: clientX,
        startY: clientY,
        moved: false,
        x: clientX,
        y: clientY,
        overSection: null,
        beforeProject: null,
      };
      dragRef.current = state;

      const onMove = (e: PointerEvent) => {
        const current = dragRef.current;
        if (!current) return;
        const moved =
          current.moved ||
          Math.abs(e.clientX - current.startX) + Math.abs(e.clientY - current.startY) > 4;
        if (!moved) return;
        const hit = document.elementFromPoint(e.clientX, e.clientY);
        const sectionEl = hit?.closest("[data-map-section]") as HTMLElement | null;
        const tagEl = hit?.closest("[data-map-project]") as HTMLElement | null;
        const before = tagEl?.dataset.mapProject;
        const next: DragState = {
          ...current,
          moved: true,
          x: e.clientX,
          y: e.clientY,
          overSection: sectionEl?.dataset.mapSection ?? null,
          beforeProject: before && before !== current.projectKey ? before : null,
        };
        dragRef.current = next;
        setDrag(next);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        const current = dragRef.current;
        dragRef.current = null;
        setDrag(null);
        if (!current) return;
        if (!current.moved) {
          setOpenProjectKey(current.projectKey);
          openBestWorkspace(current.projectKey);
          return;
        }
        if (current.overSection)
          moveProject(current.projectKey, current.overSection, current.beforeProject);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [moveProject, openBestWorkspace],
  );

  // ---- web: the map lives in a fixed layer spanning the sidebar slot plus the parked part ----
  const placeholderRef = useRef<View>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const setLeftWidth = useEdgePushStore((state) => state.setLeftWidth);
  const placeLayer = useCallback(() => {
    const slot = placeholderRef.current as unknown as HTMLElement | null;
    if (!slot || !layer) return;
    // the layer sits inside the stage, so place it in stage coordinates
    const stage = layer.parentElement ?? document.body;
    const s = stage === document.body ? { left: 0, top: 0 } : stage.getBoundingClientRect();
    const sr = slot.getBoundingClientRect();
    const r = { left: sr.left - s.left, top: sr.top - s.top, width: sr.width, height: sr.height };
    const total = Math.max(r.width, MAP_WIDTH);
    const extra = total - r.width;
    setLeftWidth(extra);
    Object.assign(layer.style, {
      position: "fixed",
      left: `${r.left - extra}px`,
      top: `${r.top}px`,
      width: `${total}px`,
      height: `${r.height}px`,
      zIndex: "20",
      display: "flex",
    });
  }, [layer, setLeftWidth]);
  useEffect(() => {
    if (!isWeb) return undefined;
    const el = document.createElement("div");
    (document.getElementById(EDGE_PUSH_STAGE_ID) ?? document.body).appendChild(el);
    setLayer(el);
    return () => {
      el.remove();
      useEdgePushStore.getState().setLeftWidth(0);
    };
  }, []);
  useEffect(() => {
    if (!layer) return undefined;
    placeLayer();
    window.addEventListener("resize", placeLayer);
    return () => {
      window.removeEventListener("resize", placeLayer);
    };
  }, [layer, placeLayer]);

  const content = (
    <View style={styles.root}>
      <EditingTextInput
        initialValue=""
        onChangeText={setQuery}
        placeholder="Search"
        style={styles.search}
        testID="sidebar-map-search"
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onScroll={measureArrow}
        scrollEventThrottle={16}
      >
        <View
          ref={canvasRef}
          style={[styles.canvas, { height: canvasHeight }]}
          onLayout={handleCanvasLayout}
        >
          {sections.map((section) => (
            <MapSectionCard
              key={section.key}
              section={section}
              position={layout.get(section.key)}
              fallbackWidth={columnWidth}
              isDragging={sectionDrag?.key === section.key}
              isDropTarget={Boolean(drag?.moved && drag.overSection === section.key)}
              onHeight={handleSectionLayout}
              onHeadPointerDown={handleSectionPointerDown}
            >
              {section.projects.map((project) => (
                <MapTag
                  key={project.viewKey}
                  project={project}
                  isOpen={openProjectKey === project.viewKey}
                  isHit={searchHits.has(project.viewKey)}
                  isDragging={Boolean(drag?.moved && drag.projectKey === project.viewKey)}
                  isBefore={Boolean(drag?.moved && drag.beforeProject === project.viewKey)}
                  isMarked={markedSet.has(project.viewKey)}
                  dots={dotsFor(project)}
                  tagRefs={tagRefs}
                  onPointerDown={handleTagPointerDown}
                />
              ))}
            </MapSectionCard>
          ))}
          {openProject && arrow ? (
            <>
              <View style={[styles.arrow, { left: arrow.x0, top: arrow.y, width: arrow.width }]} />
              <View
                style={[
                  styles.fly,
                  { left: flyX, top: Math.max(0, arrow.y - 14), width: columnWidth },
                ]}
              >
                {openProject.workspaces.map((placement) => (
                  <FlyRow
                    key={placement.workspaceKey}
                    placement={placement}
                    entry={workspaceEntriesByKey.get(placement.workspaceKey)}
                    hostLabel={hostLabelById.get(placement.serverId) ?? ""}
                    isActive={
                      activeSelection?.serverId === placement.serverId &&
                      activeSelection?.workspaceId === placement.workspaceId
                    }
                    projectName={openProject.projectName}
                  />
                ))}
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>
      {drag?.moved ? (
        <View style={[styles.ghost, { left: drag.x + 8, top: drag.y + 8 }]} pointerEvents="none">
          <Text style={styles.tagText}>
            {projects.find((project) => project.viewKey === drag.projectKey)?.projectName ?? ""}
          </Text>
        </View>
      ) : null}
    </View>
  );

  if (!isWeb) return content;
  return (
    <>
      <View ref={placeholderRef} style={styles.root} onLayout={placeLayer} />
      {layer ? createPortal(<View style={styles.layer}>{content}</View>, layer) : null}
    </>
  );
}

interface PointerDownEvent {
  nativeEvent: { clientX: number; clientY: number; button?: number };
}

function MapSectionCard({
  section,
  position,
  fallbackWidth,
  isDragging,
  isDropTarget,
  onHeight,
  onHeadPointerDown,
  children,
}: {
  section: MapSection;
  position: (SidebarMapPosition & { width: number }) | undefined;
  fallbackWidth: number;
  isDragging: boolean;
  isDropTarget: boolean;
  onHeight: (key: string, height: number) => void;
  onHeadPointerDown: (key: string, event: PointerDownEvent) => void;
  children: ReactNode;
}) {
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => onHeight(section.key, event.nativeEvent.layout.height),
    [onHeight, section.key],
  );
  const handleHeadPointerDown = useCallback(
    (event: PointerDownEvent) => onHeadPointerDown(section.key, event),
    [onHeadPointerDown, section.key],
  );
  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.section,
        { left: position?.x ?? 0, top: position?.y ?? 0, width: position?.width ?? fallbackWidth },
        isDragging && styles.sectionDragging,
        isDropTarget && styles.sectionDrop,
      ]}
      {...({ dataSet: { mapSection: section.key } } as object)}
    >
      <View style={styles.sectionHead} onPointerDown={handleHeadPointerDown}>
        <Text style={styles.sectionTitle} numberOfLines={1}>
          {section.label ?? "Без категории"}
        </Text>
      </View>
      <View style={styles.cloud}>{children}</View>
    </View>
  );
}

function MapTag(props: {
  project: SidebarProjectEntry;
  isOpen: boolean;
  isHit: boolean;
  isDragging: boolean;
  isBefore: boolean;
  isMarked: boolean;
  dots: DotBucket[];
  tagRefs: MutableRefObject<Map<string, View>>;
  onPointerDown: (key: string, event: PointerDownEvent) => void;
}) {
  return (
    <ContextMenu enabledOnMobile={false}>
      <ContextMenuTrigger contextOnly style={styles.tagContextTrigger}>
        <MapTagBody {...props} />
      </ContextMenuTrigger>
      <ContextMenuContent
        align="start"
        width={220}
        testID={`sidebar-project-context-menu-${props.project.viewKey}`}
      >
        <ProjectHeaderContextItems menu={props.project} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function MapTagBody({
  project,
  isOpen,
  isHit,
  isDragging,
  isBefore,
  isMarked,
  dots,
  tagRefs,
  onPointerDown,
}: {
  project: SidebarProjectEntry;
  isOpen: boolean;
  isHit: boolean;
  isDragging: boolean;
  isBefore: boolean;
  isMarked: boolean;
  dots: DotBucket[];
  tagRefs: MutableRefObject<Map<string, View>>;
  onPointerDown: (key: string, event: PointerDownEvent) => void;
}) {
  const key = project.viewKey;
  const setRef = useCallback(
    (node: View | null) => {
      if (node) tagRefs.current.set(key, node);
      else tagRefs.current.delete(key);
    },
    [key, tagRefs],
  );
  const handlePointerDown = useCallback(
    (event: PointerDownEvent) => onPointerDown(key, event),
    [key, onPointerDown],
  );
  return (
    <View
      ref={setRef}
      style={[
        styles.tag,
        isOpen && styles.tagOpen,
        isHit && styles.tagHit,
        isDragging && styles.tagDragging,
        isBefore && styles.tagBefore,
      ]}
      onPointerDown={handlePointerDown}
      {...({ dataSet: { mapProject: key } } as object)}
    >
      <Text style={styles.tagText} numberOfLines={1}>
        {project.projectName}
      </Text>
      {isMarked ? <View style={[styles.dot, styles.dotMarked]} /> : null}
      {dots.map((bucket) => (
        <MapStatusDot key={bucket} bucket={bucket} />
      ))}
    </View>
  );
}

function FlyRow({
  placement,
  entry,
  hostLabel,
  isActive,
  projectName,
}: {
  placement: SidebarProjectEntry["workspaces"][number];
  entry: SidebarWorkspaceEntry | undefined;
  hostLabel: string;
  isActive: boolean;
  projectName: string;
}) {
  const handlePress = useCallback(
    () => navigateToWorkspace({ serverId: placement.serverId, workspaceId: placement.workspaceId }),
    [placement.serverId, placement.workspaceId],
  );
  // Rename the same way the list does: in place on wide pointer layouts, in the modal otherwise.
  const rename = useSidebarWorkspaceRename({
    serverId: placement.serverId,
    workspaceId: placement.workspaceId,
    workspaceKey: placement.workspaceKey,
    name: entry?.name ?? placement.name,
    title: entry?.title ?? null,
  });
  return (
    <>
      {entry ? (
        <FlyRowWithContextMenu
          placement={placement}
          entry={entry}
          hostLabel={hostLabel}
          isActive={isActive}
          projectName={projectName}
          onPress={handlePress}
          onRename={rename.begin}
          titleEditor={rename.titleEditor}
        />
      ) : (
        <Pressable style={[styles.flyRow, isActive && styles.flyRowActive]} onPress={handlePress}>
          <FlyRowContent
            entry={undefined}
            fallbackName={placement.name}
            workspaceKey={placement.workspaceKey}
            hostLabel={hostLabel}
            titleEditor={rename.titleEditor}
            onRename={rename.begin}
          />
        </Pressable>
      )}
      {rename.modal}
    </>
  );
}

function FlyRowWithContextMenu({
  placement,
  entry,
  hostLabel,
  isActive,
  projectName,
  onPress,
  onRename,
  titleEditor,
}: {
  placement: SidebarProjectEntry["workspaces"][number];
  entry: SidebarWorkspaceEntry;
  hostLabel: string;
  isActive: boolean;
  projectName: string;
  onPress: () => void;
  onRename: () => void;
  titleEditor: ReactNode;
}) {
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const canPin = useHostFeature(placement.serverId, "workspacePinning");
  const onToggleWorkspacePin = useSidebarWorkspacePinController();
  const actions = useSidebarWorkspaceRowActions({
    workspace: entry,
    canPin,
    onToggleWorkspacePin,
  });
  return (
    <SidebarWorkspaceContextMenu
      contextMenuOpen={contextMenuOpen}
      onContextMenuOpenChange={setContextMenuOpen}
      workspace={entry}
      leadingProjectName={projectName}
      hostBadgeLabel={hostLabel}
      workspaceKey={entry.workspaceKey}
      onCopyPath={actions.onCopyPath}
      onCopyBranchName={actions.onCopyBranchName}
      onRename={onRename}
      onMarkAsRead={actions.onMarkAsRead}
      onMarkAsUnread={actions.onMarkAsUnread}
      onSelectWorkspace={actions.onSelectWorkspace}
      onArchive={actions.onArchive}
      archiveLabel={actions.archiveLabel}
      archiveStatus={actions.archiveStatus}
      archivePendingLabel={actions.archivePendingLabel}
      archiveShortcutKeys={actions.archiveShortcutKeys}
      isPinned={actions.isPinned}
      onTogglePin={actions.onTogglePin}
      openInFileManagerPath={entry.workspaceDirectory}
      disabled={actions.isArchiving}
      style={[styles.flyRow, isActive && styles.flyRowActive]}
      highlightStyle={styles.flyRowPressed}
      onPress={onPress}
      testID={`sidebar-map-workspace-${entry.workspaceKey}`}
    >
      <FlyRowContent
        entry={entry}
        fallbackName={placement.name}
        workspaceKey={placement.workspaceKey}
        hostLabel={hostLabel}
        titleEditor={titleEditor}
        onRename={onRename}
      />
    </SidebarWorkspaceContextMenu>
  );
}

function FlyRowContent({
  entry,
  fallbackName,
  workspaceKey,
  hostLabel,
  titleEditor,
  onRename,
}: {
  entry: SidebarWorkspaceEntry | undefined;
  fallbackName: string;
  workspaceKey: string;
  hostLabel: string;
  titleEditor: ReactNode;
  onRename: () => void;
}) {
  const bucket = entry?.statusBucket;
  const dot = bucket && bucket !== "done" ? dotStyle(bucket as DotBucket) : styles.dotIdle;
  return (
    <>
      {bucket === "running" ? <StatusRing /> : <View style={[styles.dot, dot]} />}
      {titleEditor ?? (
        <Text style={styles.flyName} numberOfLines={1}>
          {entry?.name ?? fallbackName}
        </Text>
      )}
      <Text style={styles.flyHost} numberOfLines={1}>
        {hostLabel}
      </Text>
      <Pressable
        onPress={onRename}
        style={styles.flyRename}
        accessibilityLabel="Rename workspace"
        testID={`sidebar-map-rename-${workspaceKey}`}
      >
        <ThemedPencil size={12} uniProps={foregroundMutedColorMapping} />
      </Pressable>
    </>
  );
}

const ThemedPencil = withUnistyles(Pencil);
const foregroundMutedColorMapping = (theme: { colors: { foregroundMuted: string } }) => ({
  color: theme.colors.foregroundMuted,
});

function dotStyle(bucket: DotBucket) {
  switch (bucket) {
    case "failed":
      return styles.dotFailed;
    case "needs_input":
      return styles.dotNeedsInput;
    case "running":
      return styles.dotRunning;
    case "attention":
      return styles.dotAttention;
  }
}

/**
 * A project's status dot in the 2D map. A running workspace gets the same spinning ring the
 * sidebar rows and project badges use; the other buckets stay flat dots.
 */
function MapStatusDot({ bucket }: { bucket: DotBucket }) {
  if (bucket === "running") {
    return <StatusRing />;
  }
  return <View style={[styles.dot, dotStyle(bucket)]} />;
}

const styles = StyleSheet.create((theme) => ({
  root: { flex: 1, minHeight: 0 },
  layer: {
    flex: 1,
    backgroundColor: theme.colors.surfaceSidebar,
    borderRightWidth: 1,
    borderRightColor: theme.colors.border,
    paddingTop: theme.spacing[1],
  },
  search: {
    marginHorizontal: theme.spacing[2],
    marginBottom: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: theme.spacing[2], paddingBottom: theme.spacing[4] },
  canvas: { position: "relative" },
  section: {
    position: "absolute",
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface0,
    padding: theme.spacing[2],
    gap: theme.spacing[1],
  },
  sectionDrop: { borderColor: theme.colors.primary },
  sectionHead: { cursor: "pointer", userSelect: "none" },
  sectionDragging: { zIndex: 5 },
  sectionTitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: "600",
  },
  cloud: { flexDirection: "row", flexWrap: "wrap", columnGap: theme.spacing[2], rowGap: 2 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: theme.borderRadius.sm,
    cursor: "pointer",
    userSelect: "none",
  },
  tagOpen: { backgroundColor: theme.colors.surfaceSidebarSelected },
  tagHit: { backgroundColor: "rgba(251, 191, 36, 0.45)" },
  tagDragging: { opacity: 0.35 },
  tagBefore: { borderLeftWidth: 2, borderLeftColor: theme.colors.primary },
  tagText: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotFailed: { backgroundColor: theme.colors.statusDotDanger },
  dotNeedsInput: { backgroundColor: theme.colors.statusDotWarning },
  dotRunning: { backgroundColor: theme.colors.statusDotRunning },
  dotAttention: { backgroundColor: theme.colors.statusDotSuccess },
  dotMarked: { backgroundColor: theme.colors.statusDotMarked },
  dotIdle: { backgroundColor: theme.colors.border },
  arrow: {
    position: "absolute",
    zIndex: 30,
    height: 0,
    borderTopWidth: 1,
    borderTopColor: theme.colors.primary,
  },
  fly: {
    position: "absolute",
    zIndex: 30,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface0,
    paddingVertical: theme.spacing[1],
  },
  flyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    paddingVertical: 3,
  },
  flyRowActive: { backgroundColor: theme.colors.surfaceSidebarSelected },
  flyRowPressed: { backgroundColor: theme.colors.surfaceSidebarSelected },
  tagContextTrigger: { flexDirection: "row" },
  flyName: { flex: 1, color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  flyRename: { paddingHorizontal: 2, paddingVertical: 1 },
  flyHost: { color: theme.colors.foregroundMuted, fontSize: 11 },
  ghost: {
    position: "fixed" as "absolute",
    zIndex: 50,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.surface0,
  },
}));
