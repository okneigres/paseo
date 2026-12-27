import { sidebarMetrics, SIDEBAR_CONTENT_END_INSET } from "@/components/sidebar/sidebar-metrics";
import { useWorkspaceRowPress } from "../../../../../modules/paseo-press-feedback";
import { memo, useCallback, useMemo, useState, type ReactNode } from "react";
import { View, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import {
  getSidebarBackdropStyle,
  useSidebarSurface,
  useSidebarSurfaceStyles,
} from "@/components/sidebar-surface";
import { sidebarFindRowStyle, useSidebarFindRow } from "@/components/sidebar/sidebar-find";
import { projectFindKey, workspaceFindKey } from "@/components/sidebar/sidebar-find-rows";
import {
  ProjectHeaderActionsFromHeader,
  ProjectHeaderContextItems,
} from "@/components/sidebar/project-row-actions";
import { getSidebarRowBackdrop } from "@/components/sidebar/sidebar-row-backdrop";
import {
  SidebarWorkspaceContextMenu,
  SidebarWorkspaceMenu,
} from "@/components/sidebar/sidebar-workspace-menu";
import { useSidebarWorkspaceRowActions } from "@/components/sidebar/use-sidebar-workspace-row-actions";
import {
  resolveTrailingActionVisibility,
  SidebarWorkspaceRowContent,
  SidebarWorkspaceRowFrame,
  SidebarWorkspaceTrailingActionBase,
  SidebarWorkspaceTrailingActionOverlay,
  SidebarWorkspaceTrailingActionSlot,
  type SidebarWorkspaceTrailingPresentation,
} from "@/components/sidebar/sidebar-workspace-row-content";
import { useLongPressDragInteraction } from "@/components/sidebar/use-long-press-drag-interaction";
import { useOpenKebabMenuVisibility } from "@/components/ui/use-open-kebab-menu-visibility";
import { selectWorkspaceServiceSummary } from "@/components/sidebar/workspace-meta-row";
import {
  SidebarWorkspaceTrailingContent,
  useSidebarWorkspaceTrailing,
  type SidebarWorkspaceTrailing,
} from "@/components/sidebar/workspace-trailing";
import type { DraggableListDragHandleProps } from "@/components/draggable-list.types";
import { useIsCompactFormFactor } from "@/constants/layout";
import { showsSidebarServiceStatus } from "@/constants/presentation";
import { useRevealsWithoutHover } from "@/hooks/hover-reveal";
import type { ToggleSidebarWorkspacePin } from "@/hooks/use-sidebar-workspace-pin";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import type { HostBadgeModel } from "@/hosts/appearance";
import {
  useIsSidebarSelectionMode,
  useIsWorkspaceBulkSelected,
  useWorkspaceSelectionPress,
} from "@/sidebar-selection";
import type { SidebarSurfaceBackdrop } from "@/styles/surface-backdrop";
import type { ShortcutKey } from "@/utils/format-shortcut";
import { useSidebarWorkspaceRename } from "@/workspace-rename";
import {
  useIsSidebarRowSelected,
  useSidebarRowShortcut,
  useSidebarWorkspaceEntry,
} from "./model-provider";
import { useSidebarWorkspaceSwitch } from "./sidebar-workspace-switch-context";
import type { Fold, Header, SidebarRowPlacement } from "./types";

export interface SidebarWorkspaceRowProps {
  row: SidebarRowPlacement;
  showHost?: boolean;
  /** Set on the workspace row that stands in for its project row. */
  projectHeader?: {
    header: Header;
    onToggleFold: (fold: Fold) => void;
    onBeforeCreateNavigate?: () => void;
  };
  onToggleWorkspacePin: ToggleSidebarWorkspacePin;
  reserveIdleStatusIndicatorSpace?: boolean;
  drag?: () => void;
  isDragging?: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}

/**
 * The one live sidebar workspace row used across every placement (pinned, project, no-project,
 * status, flat, promoted overflow leaders, and collapsed peeks). Subscribes to its own entry via
 * `entriesStore` and keeps active selection / shortcut badge subscriptions inside
 * `SidebarWorkspaceRowInner` so selection switches never re-run outer row action hooks.
 */
export const SidebarWorkspaceRow = memo(function SidebarWorkspaceRow({
  row,
  showHost,
  projectHeader,
  onToggleWorkspacePin,
  reserveIdleStatusIndicatorSpace = true,
  drag,
  isDragging = false,
  dragHandleProps,
}: SidebarWorkspaceRowProps) {
  const workspace = useSidebarWorkspaceEntry(row.key);
  if (!workspace) return null;
  return (
    <SidebarWorkspaceRowBound
      row={row}
      showHost={showHost}
      projectHeader={projectHeader}
      workspace={workspace}
      onToggleWorkspacePin={onToggleWorkspacePin}
      reserveIdleStatusIndicatorSpace={reserveIdleStatusIndicatorSpace}
      drag={drag}
      isDragging={isDragging}
      dragHandleProps={dragHandleProps}
    />
  );
});

function SidebarWorkspaceRowBound({
  row,
  showHost,
  projectHeader,
  workspace,
  onToggleWorkspacePin,
  reserveIdleStatusIndicatorSpace,
  drag,
  isDragging,
  dragHandleProps,
}: SidebarWorkspaceRowProps & {
  workspace: SidebarWorkspaceEntry;
  reserveIdleStatusIndicatorSpace: boolean;
  isDragging: boolean;
}) {
  const { hostBadge, project, canPin } = row;
  const leadingProjectName = project?.name ?? null;
  const leadingProjectIconDataUri = project?.icon ?? null;

  const { openWorkspace } = useSidebarWorkspaceSwitch();
  const rename = useSidebarWorkspaceRename(workspace);
  const actions = useSidebarWorkspaceRowActions({
    workspace,
    canPin,
    onToggleWorkspacePin,
  });

  const handleOpen = useCallback(() => {
    openWorkspace({ serverId: workspace.serverId, workspaceId: workspace.workspaceId });
  }, [openWorkspace, workspace.serverId, workspace.workspaceId]);

  return (
    <>
      <SidebarWorkspaceRowInner
        workspace={workspace}
        hostBadge={hostBadge}
        showHost={showHost}
        projectHeader={projectHeader}
        leadingProjectName={leadingProjectName}
        leadingProjectIconDataUri={leadingProjectIconDataUri}
        onPress={handleOpen}
        isArchiving={actions.isArchiving}
        showArchiveIndicator={actions.showArchiveIndicator}
        archiveLabel={actions.archiveLabel}
        archiveStatus={actions.archiveStatus}
        archivePendingLabel={actions.archivePendingLabel}
        onSelectWorkspace={actions.onSelectWorkspace}
        onArchive={actions.onArchive}
        onCopyBranchName={actions.onCopyBranchName}
        onCopyPath={actions.onCopyPath}
        onRename={rename.begin}
        titleEditor={rename.titleEditor}
        onMarkAsRead={actions.onMarkAsRead}
        onMarkAsUnread={actions.onMarkAsUnread}
        archiveShortcutKeys={actions.archiveShortcutKeys}
        isPinned={actions.isPinned}
        onTogglePin={actions.onTogglePin}
        reserveIdleStatusIndicatorSpace={reserveIdleStatusIndicatorSpace}
        drag={drag}
        isDragging={isDragging}
        dragHandleProps={dragHandleProps}
      />
      {rename.modal}
    </>
  );
}

interface SidebarWorkspaceRowInnerProps {
  workspace: SidebarWorkspaceEntry;
  hostBadge: HostBadgeModel | null;
  showHost?: boolean;
  projectHeader?: SidebarWorkspaceRowProps["projectHeader"];
  leadingProjectName: string | null;
  leadingProjectIconDataUri: string | null;
  onPress: () => void;
  isArchiving: boolean;
  showArchiveIndicator: boolean;
  archiveLabel?: string;
  archiveStatus?: "idle" | "pending" | "success";
  archivePendingLabel?: string;
  onSelectWorkspace?: () => void;
  onArchive?: () => void;
  onCopyBranchName?: () => void;
  onCopyPath?: () => void;
  onRename?: () => void;
  titleEditor?: ReactNode;
  onMarkAsRead?: () => void;
  onMarkAsUnread?: () => void;
  archiveShortcutKeys?: ShortcutKey[][] | null;
  isPinned?: boolean;
  onTogglePin?: () => void;
  reserveIdleStatusIndicatorSpace?: boolean;
  drag?: () => void;
  isDragging: boolean;
  dragHandleProps?: DraggableListDragHandleProps;
}

function SidebarWorkspaceRowInner({
  workspace,
  hostBadge,
  showHost,
  projectHeader,
  leadingProjectName,
  leadingProjectIconDataUri,
  onPress,
  isArchiving,
  showArchiveIndicator,
  archiveLabel,
  archiveStatus = "idle",
  archivePendingLabel,
  onSelectWorkspace,
  onArchive,
  onCopyBranchName,
  onCopyPath,
  onRename,
  titleEditor = null,
  onMarkAsRead,
  onMarkAsUnread,
  archiveShortcutKeys,
  isPinned,
  onTogglePin,
  reserveIdleStatusIndicatorSpace = true,
  drag,
  isDragging,
  dragHandleProps,
}: SidebarWorkspaceRowInnerProps) {
  const selected = useIsSidebarRowSelected(workspace.workspaceKey);
  const shortcutNumber = useSidebarRowShortcut(workspace.workspaceKey);
  const showShortcutBadge = shortcutNumber !== null;
  const effectiveArchiveShortcutKeys = selected ? archiveShortcutKeys : null;
  const isTouchPlatform = useRevealsWithoutHover();
  const isCompact = useIsCompactFormFactor();
  const showsServiceStatus = showsSidebarServiceStatus && !isCompact;
  const [isHighlighted, setIsHighlighted] = useState(false);
  const isSelectionMode = useIsSidebarSelectionMode();
  const isBulkSelected = useIsWorkspaceBulkSelected(workspace.workspaceKey);
  const trailing = useSidebarWorkspaceTrailing();
  const isEditingTitle = titleEditor !== null;
  const disableDrag = isEditingTitle || isSelectionMode;
  const revealsWithoutHover = useRevealsWithoutHover();
  const projectViewKey =
    projectHeader?.header.fold.kind === "project"
      ? projectHeader.header.fold.viewKey
      : workspace.projectViewKey;
  const findRow = useSidebarFindRow(
    useMemo(() => {
      const keys = [workspaceFindKey(workspace.workspaceKey)];
      if (projectHeader && projectViewKey) {
        keys.push(projectFindKey(projectViewKey));
      }
      return keys;
    }, [projectHeader, projectViewKey, workspace.workspaceKey]),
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
  const projectHeaderName = projectHeader ? projectHeader.header.title : null;
  const projectCollapse = useMemo(
    () =>
      projectHeader
        ? {
            collapsed: projectHeader.header.collapsed,
            onToggle: () => projectHeader.onToggleFold(projectHeader.header.fold),
          }
        : null,
    [projectHeader],
  );
  const projectMenu = projectHeader?.header.menu ?? null;
  const extraContextItems = useMemo(
    () => (projectMenu ? <ProjectHeaderContextItems menu={projectMenu} /> : null),
    [projectMenu],
  );

  const interaction = useLongPressDragInteraction({
    drag: disableDrag ? undefined : drag,
    menuController: null,
  });
  const {
    role: _dragRole,
    tabIndex: _dragTabIndex,
    "aria-roledescription": _dragRoleDescription,
    ...dragAttributes
  } = dragHandleProps?.attributes ?? {};

  const {
    onPress: handleNavigatePress,
    onPressIn: handleNavigatePressIn,
    delayPressIn,
    feedback,
  } = useWorkspaceRowPress({
    didLongPressRef: interaction.didLongPressRef,
    onPress,
    selected,
  });

  const { onPress: handleRowPress, onPressIn: handleRowPressIn } = useWorkspaceSelectionPress({
    workspaceKey: workspace.workspaceKey,
    onNavigate: handleNavigatePress,
    onNavigatePressIn: handleNavigatePressIn,
    onPressIn: interaction.handlePressIn,
  });

  const serviceSummary = showsServiceStatus
    ? selectWorkspaceServiceSummary(workspace.scripts)
    : null;
  const sidebarSurface = useSidebarSurface();
  const surfaceStyles = useSidebarSurfaceStyles();
  const rowSelected = isSelectionMode ? isBulkSelected : selected;
  const accessibilityState = useMemo(
    () => (isSelectionMode ? { checked: isBulkSelected } : { selected }),
    [isSelectionMode, isBulkSelected, selected],
  );
  const dropdownOpenInFileManagerPath = workspace.workspaceDirectory ?? workspace.projectRootPath;

  return (
    <SidebarWorkspaceRowFrame
      workspace={workspace}
      isDragging={isDragging}
      isEditingTitle={isEditingTitle}
      isSelectionMode={isSelectionMode}
      showArchiveIndicator={showArchiveIndicator}
    >
      {({ isHovered, contextMenuOpen, onContextMenuOpenChange, hoverHandlers }) => {
        const showShortcut = showShortcutBadge && shortcutNumber !== null;
        const {
          trailingPresentation,
          showKebab: showKebabInSlot,
          showArchiveButton,
          showArchivingSpinner,
          showScrim,
          renderSlot,
          reserveSlotWidth,
        } = resolveTrailingActionVisibility({
          workspace,
          trailing,
          hasArchiveAction: Boolean(onArchive),
          isHovered,
          isTouchPlatform,
          showShortcut,
          isSelectionMode,
          showArchiveIndicator,
        });
        const restingBackdrop = getSidebarRowBackdrop({
          surface: sidebarSurface,
          isDragging,
          selected: rowSelected,
          isHovered,
        });
        const workspaceRowStyle = [
          sidebarFindRowStyle(findRow),
          getSidebarWorkspaceRowStyle({
            isDragging,
            fillStyle:
              restingBackdrop === sidebarSurface
                ? undefined
                : getSidebarBackdropStyle(restingBackdrop),
          }),
          rowSelected && styles.sidebarRowSelected,
        ];
        const backdrop = getSidebarRowBackdrop({
          surface: sidebarSurface,
          isDragging,
          isHighlighted,
          selected: rowSelected,
          isHovered,
        });
        return (
          <View
            {...dragAttributes}
            {...(disableDrag ? null : dragHandleProps?.listeners)}
            ref={setRowRef}
            style={styles.workspaceRowContainer}
            {...hoverHandlers}
          >
            <SidebarWorkspaceContextMenu
              contextMenuOpen={contextMenuOpen}
              onContextMenuOpenChange={onContextMenuOpenChange}
              workspace={workspace}
              leadingProjectName={leadingProjectName}
              hostBadgeLabel={hostBadge?.label}
              serviceSummary={serviceSummary}
              workspaceKey={workspace.workspaceKey}
              onCopyPath={onCopyPath}
              onCopyBranchName={onCopyBranchName}
              onRename={onRename}
              onMarkAsRead={onMarkAsRead}
              onMarkAsUnread={onMarkAsUnread}
              onSelectWorkspace={onSelectWorkspace}
              onArchive={onArchive}
              archiveLabel={archiveLabel}
              archiveStatus={archiveStatus}
              archivePendingLabel={archivePendingLabel}
              archiveShortcutKeys={effectiveArchiveShortcutKeys}
              isPinned={isPinned}
              onTogglePin={onTogglePin}
              openInFileManagerPath={workspace.workspaceDirectory}
              extraContextItems={extraContextItems}
              disabled={isArchiving}
              enabled={!isEditingTitle && !isSelectionMode}
              aria-selected={isSelectionMode ? undefined : selected}
              aria-checked={isSelectionMode ? isBulkSelected : undefined}
              accessibilityRole={isSelectionMode ? "checkbox" : "button"}
              accessibilityState={accessibilityState}
              style={workspaceRowStyle}
              highlightStyle={isEditingTitle ? undefined : surfaceStyles.selected}
              onHighlightChange={setIsHighlighted}
              delayPressIn={delayPressIn}
              onPressIn={isEditingTitle ? undefined : handleRowPressIn}
              onTouchMove={isEditingTitle ? undefined : interaction.handleTouchMove}
              onPressOut={isEditingTitle ? undefined : interaction.handlePressOut}
              onPress={isEditingTitle ? undefined : handleRowPress}
              testID={`sidebar-workspace-row-${workspace.workspaceKey}`}
            >
              <SidebarWorkspaceRowContent
                workspace={workspace}
                hostBadge={hostBadge}
                showHost={showHost}
                leadingProjectName={projectHeaderName ?? leadingProjectName}
                leadingProjectIconDataUri={leadingProjectIconDataUri}
                projectCollapse={projectCollapse}
                projectNamePrefix={projectHeaderName}
                serviceSummary={serviceSummary}
                backdrop={backdrop}
                isHovered={isHovered}
                isLoading={false}
                showArchiveIndicator={showArchiveIndicator}
                isSelectionMode={isSelectionMode}
                isBulkSelected={isBulkSelected}
                shortcutNumber={shortcutNumber}
                showShortcutBadge={showShortcutBadge}
                reserveIdleStatusIndicatorSpace={reserveIdleStatusIndicatorSpace}
                titleEditor={titleEditor}
              >
                {projectHeader ? (
                  <ProjectHeaderActionsFromHeader
                    header={projectHeader.header}
                    visible={isHovered || revealsWithoutHover}
                    onBeforeCreateNavigate={projectHeader.onBeforeCreateNavigate}
                  />
                ) : null}
                {renderSlot ? (
                  <SidebarWorkspaceActionSlot
                    workspace={workspace}
                    backdrop={backdrop}
                    trailing={trailing}
                    trailingPresentation={trailingPresentation}
                    showKebab={showKebabInSlot}
                    showArchiveButton={showArchiveButton}
                    showArchivingSpinner={showArchivingSpinner}
                    showScrim={showScrim}
                    reserveSlotWidth={reserveSlotWidth}
                    isPinned={isPinned}
                    onTogglePin={onTogglePin}
                    onCopyPath={onCopyPath}
                    onCopyBranchName={onCopyBranchName}
                    onRename={onRename}
                    onMarkAsRead={onMarkAsRead}
                    onMarkAsUnread={onMarkAsUnread}
                    onSelectWorkspace={onSelectWorkspace}
                    onArchive={onArchive}
                    archiveLabel={archiveLabel}
                    archiveStatus={archiveStatus}
                    archivePendingLabel={archivePendingLabel}
                    archiveShortcutKeys={effectiveArchiveShortcutKeys}
                    openInFileManagerPath={dropdownOpenInFileManagerPath}
                  />
                ) : null}
              </SidebarWorkspaceRowContent>
              {feedback}
            </SidebarWorkspaceContextMenu>
          </View>
        );
      }}
    </SidebarWorkspaceRowFrame>
  );
}

function SidebarWorkspaceActionSlot({
  workspace,
  backdrop,
  trailing,
  trailingPresentation,
  showKebab,
  showArchiveButton,
  showArchivingSpinner,
  showScrim,
  reserveSlotWidth,
  isPinned,
  onTogglePin,
  onCopyPath,
  onCopyBranchName,
  onRename,
  onMarkAsRead,
  onMarkAsUnread,
  onSelectWorkspace,
  onArchive,
  archiveLabel,
  archiveStatus,
  archivePendingLabel,
  archiveShortcutKeys,
  openInFileManagerPath,
}: {
  workspace: SidebarWorkspaceEntry;
  backdrop: SidebarSurfaceBackdrop;
  trailing: SidebarWorkspaceTrailing;
  trailingPresentation: SidebarWorkspaceTrailingPresentation;
  showKebab: boolean;
  showArchiveButton: boolean;
  showArchivingSpinner: boolean;
  showScrim: boolean;
  reserveSlotWidth: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  onCopyPath?: () => void;
  onCopyBranchName?: () => void;
  onRename?: () => void;
  onMarkAsRead?: () => void;
  onMarkAsUnread?: () => void;
  onSelectWorkspace?: () => void;
  onArchive?: () => void;
  archiveLabel?: string;
  archiveStatus?: "idle" | "pending" | "success";
  archivePendingLabel?: string;
  archiveShortcutKeys?: ShortcutKey[][] | null;
  openInFileManagerPath?: string | null;
}) {
  const kebab = useOpenKebabMenuVisibility(showKebab);
  return (
    <SidebarWorkspaceTrailingActionSlot reserveWidth={reserveSlotWidth}>
      <SidebarWorkspaceTrailingActionBase presentation={trailingPresentation}>
        <SidebarWorkspaceTrailingContent
          workspace={workspace}
          trailing={trailing}
          backdrop={backdrop}
        />
      </SidebarWorkspaceTrailingActionBase>
      <SidebarWorkspaceTrailingActionOverlay
        visible={kebab.showKebab}
        scrimBackdrop={showScrim ? backdrop : undefined}
        workspaceKey={workspace.workspaceKey}
        onArchiveButtonPress={showArchiveButton ? onArchive : undefined}
        showArchiveIndicator={showArchivingSpinner}
      >
        {kebab.showKebab && onArchive ? (
          <SidebarWorkspaceMenu
            {...kebab.menuProps}
            workspaceKey={workspace.workspaceKey}
            projectViewKey={workspace.projectViewKey}
            serverId={workspace.serverId}
            workspaceId={workspace.workspaceId}
            workspaceLabels={workspace.labels}
            onCopyPath={onCopyPath}
            onCopyBranchName={onCopyBranchName}
            onRename={onRename}
            onMarkAsRead={onMarkAsRead}
            onMarkAsUnread={onMarkAsUnread}
            onSelectWorkspace={onSelectWorkspace}
            onArchive={onArchive}
            archiveLabel={archiveLabel}
            archiveStatus={archiveStatus}
            archivePendingLabel={archivePendingLabel}
            archiveShortcutKeys={archiveShortcutKeys}
            isPinned={isPinned}
            onTogglePin={onTogglePin}
            openInFileManagerPath={openInFileManagerPath}
          />
        ) : null}
      </SidebarWorkspaceTrailingActionOverlay>
    </SidebarWorkspaceTrailingActionSlot>
  );
}

function getSidebarWorkspaceRowStyle({
  isDragging,
  fillStyle,
}: {
  isDragging: boolean;
  fillStyle: ViewStyle | undefined;
}) {
  return [styles.workspaceRow, fillStyle, isDragging && styles.workspaceRowDragging];
}

const styles = StyleSheet.create((theme) => {
  const metrics = sidebarMetrics(theme.fontSize.base);
  return {
    workspaceRowContainer: {
      position: "relative",
    },
    workspaceRow: {
      minHeight: metrics.rowHeight,
      marginBottom: metrics.itemGap,
      paddingVertical: metrics.rowPadding,
      paddingLeft: theme.spacing[2],
      paddingRight: SIDEBAR_CONTENT_END_INSET,
      borderRadius: theme.borderRadius.lg,
      flexDirection: "column",
      alignItems: "stretch",
      justifyContent: "center",
      gap: theme.spacing[1],
      userSelect: "none",
    },
    workspaceRowDragging: {
      borderWidth: 1,
      borderColor: theme.colors.border,
      transform: [{ scale: 1.02 }],
      zIndex: 3,
      ...theme.shadow.md,
    },
    sidebarRowSelected: {
      borderWidth: theme.borderWidth[1],
      borderColor: theme.colors.primary,
    },
  };
});
