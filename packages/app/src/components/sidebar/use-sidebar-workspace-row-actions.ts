import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "@/contexts/toast-context";
import type { ToggleSidebarWorkspacePin } from "@/hooks/use-sidebar-workspace-pin";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import { useWorkspaceClipboardActions } from "@/hooks/use-workspace-clipboard-actions";
import { useWorkspaceReadState } from "@/hooks/use-workspace-read-state";
import { useShortcutKeys } from "@/keyboard";
import { useSidebarSelectionStore } from "@/sidebar-selection";
import { redirectIfArchivingActiveWorkspace } from "@/utils/sidebar-workspace-archive-redirect";
import { useWorkspaceArchive } from "@/workspace/use-workspace-archive";
import { useSidebarModelStores } from "./workspaces/internal/model-provider";

export interface SidebarWorkspaceRowActionsOptions {
  workspace: SidebarWorkspaceEntry;
  canPin: boolean;
  onToggleWorkspacePin: ToggleSidebarWorkspacePin;
}

/**
 * The actions shared by every sidebar workspace surface (rows and the 2D map's workspace list).
 * Rename stays with the caller because it also owns the inline title editor.
 */
export function useSidebarWorkspaceRowActions({
  workspace,
  canPin,
  onToggleWorkspacePin,
}: SidebarWorkspaceRowActionsOptions) {
  const stores = useSidebarModelStores();
  const { t } = useTranslation();
  const toast = useToast();
  const [isHidingWorkspace, setIsHidingWorkspace] = useState(false);

  const redirectAfterArchive = useCallback(() => {
    redirectIfArchivingActiveWorkspace({
      serverId: workspace.serverId,
      workspaceId: workspace.workspaceId,
      activeWorkspaceSelection: stores.selectionStore.getEffectiveSelection(),
    });
  }, [stores, workspace.serverId, workspace.workspaceId]);

  const archiveController = useWorkspaceArchive({
    serverId: workspace.serverId,
    workspaceId: workspace.workspaceId,
    workspaceKind: workspace.workspaceKind,
    workspaceDirectory: workspace.workspaceDirectory,
    name: workspace.name,
    diffStat: workspace.diffStat,
    onArchiveStarted: redirectAfterArchive,
    onSetHiding: setIsHidingWorkspace,
  });
  const isArchiving =
    workspace.archivingAt !== null || isHidingWorkspace || archiveController.isConfirming;
  const showArchiveIndicator =
    workspace.archivingAt !== null || archiveController.isShowingArchiveIndicator;

  const handleArchive = useCallback(() => {
    if (isArchiving) return;
    archiveController.archive();
  }, [archiveController, isArchiving]);

  const handleSelectWorkspace = useCallback(() => {
    useSidebarSelectionStore.getState().enter(workspace.workspaceKey);
  }, [workspace.workspaceKey]);

  const clipboard = useWorkspaceClipboardActions();
  const handleCopyPath = useCallback(() => {
    clipboard.copyPath(workspace);
  }, [clipboard, workspace]);

  const handleCopyBranchName = useCallback(() => {
    clipboard.copyBranchName(workspace);
  }, [clipboard, workspace]);

  const isPinned = workspace.pinnedAt != null;
  const handleTogglePin = useCallback(() => {
    onToggleWorkspacePin(workspace);
  }, [onToggleWorkspacePin, workspace]);
  const onTogglePin = canPin ? handleTogglePin : undefined;

  const archiveShortcutKeys = useShortcutKeys("paseo/workspace.archive");
  const { hasClearableAttention, canMarkUnread, clearAttention, markUnread } =
    useWorkspaceReadState({
      serverId: workspace.serverId,
      workspaceId: workspace.workspaceId,
      statusBucket: workspace.statusBucket,
    });
  const handleMarkAsRead = useCallback(() => {
    void clearAttention().catch((error) => {
      toast.error(error instanceof Error ? error.message : "Failed to mark workspace as read");
    });
  }, [clearAttention, toast]);
  const handleMarkAsUnread = useCallback(() => {
    void markUnread().catch((error) => {
      toast.error(error instanceof Error ? error.message : "Failed to mark workspace as unread");
    });
  }, [markUnread, toast]);

  return {
    isArchiving,
    showArchiveIndicator,
    archiveLabel: t("sidebar.workspace.actions.archive"),
    archiveStatus: showArchiveIndicator ? ("pending" as const) : ("idle" as const),
    archivePendingLabel: t("sidebar.workspace.actions.archiving"),
    onSelectWorkspace: handleSelectWorkspace,
    onArchive: handleArchive,
    onCopyBranchName: workspace.currentBranch ? handleCopyBranchName : undefined,
    onCopyPath: handleCopyPath,
    onMarkAsRead: hasClearableAttention ? handleMarkAsRead : undefined,
    onMarkAsUnread: canMarkUnread ? handleMarkAsUnread : undefined,
    archiveShortcutKeys,
    isPinned,
    onTogglePin,
  };
}
