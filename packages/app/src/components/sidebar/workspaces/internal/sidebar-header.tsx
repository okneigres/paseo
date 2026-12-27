import { memo, useCallback, useMemo, useState } from "react";
import { router, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View, type PointerEvent } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CircleCheck from "lucide-react-native/icons/circle-check";
import CircleX from "lucide-react-native/icons/circle-x";
import type { DraggableListDragHandleProps } from "@/components/draggable-list.types";
import { NoProjectFolderIcon } from "@/components/icons/no-project-folder-icon";
import { PieCircleIcon } from "@/components/icons/pie-circle-icon";
import {
  SIDEBAR_DISPLAY_MENU_TRIGGER_SIZE,
  SidebarDisplayPreferencesMenu,
} from "@/components/sidebar/display-preferences/menu";
import { ProjectLeadingVisual } from "@/components/sidebar/project-leading-visual";
import {
  SidebarGroupChevron,
  SidebarGroupNewWorkspaceButton,
  SidebarInlineChevron,
  sidebarGroupStyles,
} from "@/components/sidebar/sidebar-group-header";
import { sectionActionSlot } from "@/components/sidebar/sidebar-metrics";
import {
  getSidebarBackdropStyle,
  useSidebarSurface,
  useSidebarSurfaceStyles,
} from "@/components/sidebar-surface";
import { getSidebarRowBackdrop } from "@/components/sidebar/sidebar-row-backdrop";
import { SidebarSectionHeader } from "@/components/sidebar/sidebar-section-header";
import { sidebarFindRowStyle, useSidebarFindRow } from "@/components/sidebar/sidebar-find";
import { projectFindKey } from "@/components/sidebar/sidebar-find-rows";
import { ProjectKebabMenu, ProjectMenuItems } from "@/components/sidebar/project-row-actions";
import { useLongPressDragInteraction } from "@/components/sidebar/use-long-press-drag-interaction";
import { WaitingRingIcon } from "@/components/status-ring/waiting";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { controlSizingForLayout } from "@/components/ui/control-geometry";
import { DensityIcon } from "@/components/ui/density-icon";
import { isHoverPointer } from "@/components/ui/menu/menu-pointer";
import { PressHighlight } from "@/components/ui/press-highlight";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isWeb as platformIsWeb } from "@/constants/platform";
import { useRevealsWithoutHover } from "@/hooks/hover-reveal";
import type { StatusBucket } from "@/hooks/sidebar-status-view-model";
import { useLocalDaemonServerId } from "@/hooks/use-is-local-daemon";
import { useRemoveProject } from "@/projects/use-remove-project";
import { useSidebarViewModeStore } from "@/stores/sidebar-view-mode-store";
import { densityIconBox, densityIconProps } from "@/styles/density";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { resolveProjectCreateHost } from "@/utils/sidebar-project-row-model";
import { getStatusDotColor } from "@/utils/status-dot-color";
import { useSidebarModelStores } from "./model-provider";
import { resolveNoProjectCreateServerId } from "./projection";
import type { CreateTarget, Fold, Header, Mark, ProjectHeaderMenu } from "./types";

const ThemedCircleAlert = withUnistyles(CircleAlert);
const ThemedCircleCheck = withUnistyles(CircleCheck);
const ThemedWaitingRingIcon = withUnistyles(WaitingRingIcon);
const ThemedHalfCircle = withUnistyles(function HalfCircle(props: { size: number; color: string }) {
  return <PieCircleIcon {...props} fraction={0.5} />;
});
const ThemedCircleX = withUnistyles(CircleX);

const mutedGroupIconProps = densityIconProps("sm", (theme) => ({
  color: theme.colors.foregroundMuted,
}));
const needsInputGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "needs_input" }) ?? undefined,
}));
const failedGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "failed" }) ?? undefined,
}));
const attentionGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "attention" }) ?? undefined,
}));
const runningGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "running" }) ?? undefined,
}));
const waitingGroupIconProps = densityIconProps("sm", (theme) => ({
  color: getStatusDotColor({ theme, bucket: "waiting" }) ?? undefined,
}));

function DisplayMenuAction() {
  const { t } = useTranslation();
  return (
    <View style={styles.actionsRow}>
      {platformIsWeb ? <SidebarViewModeToggle /> : null}
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          <View style={styles.displayMenuRailSlot}>
            <SidebarDisplayPreferencesMenu />
          </View>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="center" offset={8}>
          <Text style={styles.tooltipText}>{t("sidebar.display.trigger")}</Text>
        </TooltipContent>
      </Tooltip>
    </View>
  );
}

/** Fork: switches the desktop sidebar between the list and the 2D map. */
function SidebarViewModeToggle() {
  const mode = useSidebarViewModeStore((state) => state.mode);
  const toggleMode = useSidebarViewModeStore((state) => state.toggleMode);
  return (
    <PressHighlight
      onPress={toggleMode}
      testID="sidebar-view-mode-toggle"
      accessibilityLabel="Switch view"
    >
      <Text style={styles.viewModeToggleText}>{mode === "map" ? "List" : "2D"}</Text>
    </PressHighlight>
  );
}

// One element for every render, so SidebarSectionHeader's `actions` prop keeps its identity.
const displayMenuAction = <DisplayMenuAction />;

function navigateToCreateTarget(
  target: CreateTarget,
  activeServerId: string | null,
  onBeforeCreateNavigate?: () => void,
): void {
  onBeforeCreateNavigate?.();
  if (target.kind === "inProject") {
    const host = resolveProjectCreateHost(target, activeServerId);
    router.navigate(
      buildNewWorkspaceRoute({
        serverId: host.serverId,
        sourceDirectory: host.iconWorkingDir,
        displayName: target.displayName,
        projectId: host.projectId,
      }) as Href,
    );
    return;
  }
  const serverId = resolveNoProjectCreateServerId(target, activeServerId);
  router.navigate(buildNewWorkspaceRoute({ serverId, noProject: true }) as Href);
}

export interface SidebarHeaderProps {
  header: Header;
  peek?: boolean;
  onToggleFold: (fold: Fold) => void;
  onExpand?: () => void;
  onBeforeCreateNavigate?: () => void;
  drag?: () => void;
  isDragging?: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}

/**
 * Generic header renderer for both section-level and group-level sidebar headers.
 * Switches solely on `header.level`, `header.mark`, `header.chevron`, `header.create`,
 * `header.displayMenu`, and `header.menu`.
 */
export const SidebarHeader = memo(function SidebarHeader({
  header,
  peek = false,
  onToggleFold,
  onExpand,
  onBeforeCreateNavigate,
  drag,
  isDragging = false,
  dragHandleProps,
}: SidebarHeaderProps) {
  if (header.level === "section") {
    return <SectionLevelHeader header={header} peek={peek} onToggleFold={onToggleFold} />;
  }
  return (
    <GroupLevelHeader
      header={header}
      onToggleFold={onToggleFold}
      onExpand={onExpand}
      onBeforeCreateNavigate={onBeforeCreateNavigate}
      drag={drag}
      isDragging={isDragging}
      dragHandleProps={dragHandleProps}
    />
  );
});

function SectionLevelHeader({
  header,
  peek,
  onToggleFold,
}: {
  header: Header;
  peek: boolean;
  onToggleFold: (fold: Fold) => void;
}) {
  const isCompact = useIsCompactFormFactor();
  const handleToggle = useCallback(() => {
    onToggleFold(header.fold);
  }, [header.fold, onToggleFold]);

  return (
    <SidebarSectionHeader
      title={header.title}
      collapsed={header.collapsed}
      onToggle={handleToggle}
      ruled={header.ruled ?? true}
      showRule={header.showRule ?? true}
      peek={peek}
      chevron={header.chevron === "trailing" ? "trailing" : "afterTitle"}
      actions={header.displayMenu && !isCompact ? displayMenuAction : undefined}
      testID={header.testID}
    />
  );
}

function GroupLevelHeader({
  header,
  onToggleFold,
  onExpand,
  onBeforeCreateNavigate,
  drag,
  isDragging,
  dragHandleProps,
}: {
  header: Header;
  onToggleFold: (fold: Fold) => void;
  onExpand?: () => void;
  onBeforeCreateNavigate?: () => void;
  drag?: () => void;
  isDragging: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}) {
  if (header.menu) {
    return (
      <GroupHeaderWithMenu
        header={header}
        menu={header.menu}
        onToggleFold={onToggleFold}
        onExpand={onExpand}
        onBeforeCreateNavigate={onBeforeCreateNavigate}
        drag={drag}
        isDragging={isDragging}
        dragHandleProps={dragHandleProps}
      />
    );
  }
  return (
    <PlainGroupHeader
      header={header}
      onToggleFold={onToggleFold}
      onExpand={onExpand}
      onBeforeCreateNavigate={onBeforeCreateNavigate}
      drag={drag}
      isDragging={isDragging}
      dragHandleProps={dragHandleProps}
    />
  );
}

function resolveProjectLocalPath(menu: ProjectHeaderMenu, localServerId: string | null): string {
  if (!localServerId) return "";
  return menu.hosts.find((host) => host.serverId === localServerId)?.iconWorkingDir.trim() ?? "";
}

function GroupHeaderWithMenu({
  header,
  menu,
  onToggleFold,
  onExpand,
  onBeforeCreateNavigate,
  drag,
  isDragging,
  dragHandleProps,
}: {
  header: Header;
  menu: ProjectHeaderMenu;
  onToggleFold: (fold: Fold) => void;
  onExpand?: () => void;
  onBeforeCreateNavigate?: () => void;
  drag?: () => void;
  isDragging: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const sidebarSurface = useSidebarSurface();
  const surfaceStyles = useSidebarSurfaceStyles();
  const localDaemonServerId = useLocalDaemonServerId();
  const projectPath = resolveProjectLocalPath(menu, localDaemonServerId);
  const settingsTarget = menu.hosts[0] ?? null;
  const { isRemoving, removeProject } = useRemoveProject({
    displayName: menu.projectName,
    hosts: menu.hosts,
  });

  const interaction = useLongPressDragInteraction({
    drag,
    menuController: null,
  });
  const {
    role: _dragRole,
    tabIndex: _dragTabIndex,
    "aria-roledescription": _dragRoleDescription,
    ...dragAttributes
  } = dragHandleProps?.attributes ?? {};

  const handlePress = useCallback(() => {
    if (interaction.didLongPressRef.current) {
      interaction.didLongPressRef.current = false;
      return;
    }
    if (header.collapsed) onExpand?.();
    onToggleFold(header.fold);
  }, [header.collapsed, header.fold, interaction.didLongPressRef, onExpand, onToggleFold]);

  const handlePointerEnter = useCallback(
    (event: PointerEvent) => {
      if (!isHoverPointer(event)) return;
      if (!contextMenuOpen) setIsHovered(true);
    },
    [contextMenuOpen],
  );
  const handlePointerLeave = useCallback((event: PointerEvent) => {
    if (!isHoverPointer(event)) return;
    setIsHovered(false);
  }, []);
  const handleContextMenuOpenChange = useCallback((open: boolean) => {
    setContextMenuOpen(open);
    if (open) setIsHovered(false);
  }, []);
  const findRow = useSidebarFindRow(
    useMemo(
      () => (header.fold.kind === "project" ? [projectFindKey(header.fold.viewKey)] : []),
      [header.fold],
    ),
  );
  const setRowRef = useCallback(
    (node: View | null) => {
      (
        dragHandleProps?.setActivatorNodeRef as unknown as ((node: View | null) => void) | undefined
      )?.(node);
      findRow.ref(node);
    },
    [dragHandleProps, findRow],
  );

  const restingBackdrop = getSidebarRowBackdrop({
    surface: sidebarSurface,
    isDragging,
    selected: false,
    isHovered,
  });
  const fillStyle =
    restingBackdrop === sidebarSurface ? undefined : getSidebarBackdropStyle(restingBackdrop);
  const rowStyle = useMemo(
    () => [
      sidebarGroupStyles.header,
      styles.groupHeaderWithMenu,
      sidebarFindRowStyle(findRow),
      isDragging && styles.groupHeaderDragging,
      fillStyle,
    ],
    [fillStyle, findRow, isDragging],
  );
  return (
    <ContextMenu open={contextMenuOpen} onOpenChange={handleContextMenuOpenChange}>
      <View
        {...dragAttributes}
        {...dragHandleProps?.listeners}
        ref={setRowRef}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
      >
        <ContextMenuTrigger
          enabledOnMobile={false}
          accessibilityRole="button"
          aria-expanded={!header.collapsed}
          style={rowStyle}
          highlightStyle={surfaceStyles.selected}
          onPressIn={interaction.handlePressIn}
          onTouchMove={interaction.handleTouchMove}
          onPressOut={interaction.handlePressOut}
          onPress={handlePress}
          testID={header.testID}
        >
          <GroupHeaderBody
            header={header}
            isHovered={isHovered}
            onBeforeCreateNavigate={onBeforeCreateNavigate}
          />
        </ContextMenuTrigger>
      </View>
      <ContextMenuContent
        align="start"
        width={220}
        testID={`sidebar-project-context-menu-${menu.viewKey}`}
      >
        <ProjectMenuItems
          surface="context"
          projectViewKey={menu.viewKey}
          settingsTarget={settingsTarget}
          projectPath={projectPath}
          onRemoveProject={removeProject}
          removeProjectStatus={isRemoving ? "pending" : "idle"}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function PlainGroupHeader({
  header,
  onToggleFold,
  onExpand,
  onBeforeCreateNavigate,
  drag,
  isDragging,
  dragHandleProps,
}: {
  header: Header;
  onToggleFold: (fold: Fold) => void;
  onExpand?: () => void;
  onBeforeCreateNavigate?: () => void;
  drag?: () => void;
  isDragging: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const sidebarSurface = useSidebarSurface();
  const surfaceStyles = useSidebarSurfaceStyles();

  const interaction = useLongPressDragInteraction({
    drag,
    menuController: null,
  });
  const {
    role: _dragRole,
    tabIndex: _dragTabIndex,
    "aria-roledescription": _dragRoleDescription,
    ...dragAttributes
  } = dragHandleProps?.attributes ?? {};

  const handlePress = useCallback(() => {
    if (interaction.didLongPressRef.current) {
      interaction.didLongPressRef.current = false;
      return;
    }
    if (header.collapsed) onExpand?.();
    onToggleFold(header.fold);
  }, [header.collapsed, header.fold, interaction.didLongPressRef, onExpand, onToggleFold]);

  const handlePointerEnter = useCallback((event: PointerEvent) => {
    if (isHoverPointer(event)) setIsHovered(true);
  }, []);
  const handlePointerLeave = useCallback((event: PointerEvent) => {
    if (isHoverPointer(event)) setIsHovered(false);
  }, []);

  const findRow = useSidebarFindRow(
    useMemo(
      () => (header.fold.kind === "project" ? [projectFindKey(header.fold.viewKey)] : []),
      [header.fold],
    ),
  );
  const setRowRef = useCallback(
    (node: View | null) => {
      (
        dragHandleProps?.setActivatorNodeRef as unknown as ((node: View | null) => void) | undefined
      )?.(node);
      findRow.ref(node);
    },
    [dragHandleProps, findRow],
  );

  const restingBackdrop = getSidebarRowBackdrop({
    surface: sidebarSurface,
    isDragging,
    selected: false,
    isHovered,
  });
  const fillStyle =
    restingBackdrop === sidebarSurface ? undefined : getSidebarBackdropStyle(restingBackdrop);
  const rowStyle = useMemo(
    () => [
      sidebarGroupStyles.header,
      sidebarFindRowStyle(findRow),
      isDragging && styles.groupHeaderDragging,
      fillStyle,
    ],
    [fillStyle, findRow, isDragging],
  );
  const hasExplicitLabel = header.label !== header.title;
  const accessibilityState = useMemo(
    () => (hasExplicitLabel ? { expanded: !header.collapsed } : undefined),
    [hasExplicitLabel, header.collapsed],
  );

  return (
    <View
      {...dragAttributes}
      {...dragHandleProps?.listeners}
      ref={setRowRef}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <PressHighlight
        accessibilityRole={hasExplicitLabel && platformIsWeb ? undefined : "button"}
        accessibilityLabel={hasExplicitLabel ? header.label : undefined}
        accessibilityState={accessibilityState}
        aria-expanded={!header.collapsed}
        style={rowStyle}
        highlightStyle={surfaceStyles.selected}
        onPressIn={drag ? interaction.handlePressIn : undefined}
        onTouchMove={drag ? interaction.handleTouchMove : undefined}
        onPressOut={drag ? interaction.handlePressOut : undefined}
        onPress={handlePress}
        testID={header.testID}
      >
        <GroupHeaderBody
          header={header}
          isHovered={isHovered}
          onBeforeCreateNavigate={onBeforeCreateNavigate}
        />
      </PressHighlight>
    </View>
  );
}

function GroupHeaderBody({
  header,
  isHovered,
  onBeforeCreateNavigate,
}: {
  header: Header;
  isHovered: boolean;
  onBeforeCreateNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const revealsWithoutHover = useRevealsWithoutHover();
  const isTouchSizing = controlSizingForLayout(useIsCompactFormFactor()) === "touch";

  const stores = useSidebarModelStores();
  const create = header.create;
  const handleCreate = useCallback(() => {
    if (!create) return;
    navigateToCreateTarget(create, stores.selectionStore.getRawServerId(), onBeforeCreateNavigate);
  }, [create, onBeforeCreateNavigate, stores]);

  const showInlineChevron =
    header.chevron === "afterTitle" || (header.chevron === "adaptive" && isTouchSizing);
  const showTrailingChevron =
    header.chevron === "trailing" || (header.chevron === "adaptive" && !isTouchSizing);
  const hasTrailingActions = create !== null || showTrailingChevron;

  let createAccessibilityLabel = "";
  if (create) {
    createAccessibilityLabel =
      create.kind === "inProject"
        ? t("sidebar.workspace.actions.createWorkspaceFor", { projectName: create.displayName })
        : t("sidebar.noProject.createWorkspace");
  }

  return (
    <>
      <View style={styles.groupHeaderLeft}>
        {header.mark ? <GroupHeaderMark mark={header.mark} /> : null}
        <View style={styles.titleGroup}>
          <Text style={sidebarGroupStyles.name} numberOfLines={1}>
            {header.title}
          </Text>
          {showInlineChevron ? (
            <SidebarInlineChevron
              collapsed={header.collapsed}
              testID={header.inlineChevronTestID}
            />
          ) : null}
        </View>
      </View>
      {hasTrailingActions || header.menu ? (
        <View style={sidebarGroupStyles.trailingActions}>
          {header.menu ? (
            <View
              style={[
                styles.projectKebabSlot,
                !(isHovered || revealsWithoutHover) && styles.projectKebabSlotHidden,
              ]}
              pointerEvents={isHovered || revealsWithoutHover ? "auto" : "none"}
            >
              <ProjectKebabMenu menu={header.menu} />
            </View>
          ) : null}
          {create ? (
            <SidebarGroupNewWorkspaceButton
              accessibilityLabel={createAccessibilityLabel}
              onPress={handleCreate}
              visible={isHovered || revealsWithoutHover}
              testID={create.testID}
            />
          ) : null}
          {showTrailingChevron ? <SidebarGroupChevron collapsed={header.collapsed} /> : null}
        </View>
      ) : null}
    </>
  );
}

function GroupHeaderMark({ mark }: { mark: Mark }) {
  switch (mark.kind) {
    case "icon":
      return <ProjectLeadingVisual />;
    case "folder":
      return (
        <View style={styles.leadingVisualSlot}>
          <DensityIcon icon={NoProjectFolderIcon} size="md" color="foregroundMuted" />
        </View>
      );
    case "bucket":
      return (
        <View style={styles.leadingVisualSlot}>
          <StatusBucketIcon bucket={mark.bucket} />
        </View>
      );
  }
}

function StatusBucketIcon({ bucket }: { bucket: StatusBucket }) {
  switch (bucket) {
    case "needs_input":
      return <ThemedCircleAlert uniProps={needsInputGroupIconProps} />;
    case "failed":
      return <ThemedCircleX uniProps={failedGroupIconProps} />;
    case "attention":
      return <ThemedCircleCheck uniProps={attentionGroupIconProps} />;
    case "running":
      return <ThemedHalfCircle uniProps={runningGroupIconProps} />;
    case "waiting":
      return <ThemedWaitingRingIcon uniProps={waitingGroupIconProps} />;
    case "done":
      return <ThemedCircleCheck uniProps={mutedGroupIconProps} />;
  }
}

const styles = StyleSheet.create((theme) => ({
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  viewModeToggleText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    paddingHorizontal: theme.spacing[1],
  },
  projectKebabSlot: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  projectKebabSlotHidden: {
    opacity: 0,
  },
  displayMenuRailSlot: sectionActionSlot(SIDEBAR_DISPLAY_MENU_TRIGGER_SIZE),
  tooltipText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.popoverForeground,
  },
  groupHeaderWithMenu: {
    position: "relative",
    justifyContent: "space-between",
  },
  groupHeaderDragging: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    transform: [{ scale: 1.02 }],
    zIndex: 3,
    ...theme.shadow.md,
  },
  groupHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flex: 1,
    minWidth: 0,
  },
  titleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flex: 1,
    minWidth: 0,
  },
  leadingVisualSlot: {
    position: "relative",
    width: densityIconBox("md"),
    height: densityIconBox("md"),
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
}));
