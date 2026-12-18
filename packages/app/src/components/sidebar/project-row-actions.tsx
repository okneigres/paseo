import { useCallback, type ComponentProps, type PropsWithChildren } from "react";
import { useTranslation } from "react-i18next";
import {
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import { router } from "expo-router";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import ExternalLink from "lucide-react-native/icons/external-link";
import MoreVertical from "lucide-react-native/icons/ellipsis-vertical";
import Plus from "lucide-react-native/icons/plus";
import Settings from "lucide-react-native/icons/settings";
import Target from "lucide-react-native/icons/target";
import Trash2 from "lucide-react-native/icons/trash";
import { PressHighlight as Pressable } from "@/components/ui/press-highlight";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ContextMenuItem } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { bySizing, TOUCH_TARGET } from "@/components/ui/control-geometry";
import { TRAILING_GLYPH_INSET } from "@/components/sidebar/sidebar-metrics";
import { getDesktopHost } from "@/desktop/host";
import { getIsElectron, isWeb as platformIsWeb } from "@/constants/platform";
import { useToast } from "@/contexts/toast-context";
import { useLocalDaemonServerId } from "@/hooks/use-is-local-daemon";
import { useRemoveProject } from "@/projects/use-remove-project";
import {
  useSidebarProjectMarksStore,
  useIsSidebarProjectMarked,
} from "@/stores/sidebar-project-marks-store";
import type { Theme } from "@/styles/theme";
import { buildNewWorkspaceRoute, buildProjectSettingsRoute } from "@/utils/host-routes";
import { resolveProjectCreateHost } from "@/utils/sidebar-project-row-model";
import { OpenInFileManagerMenuItem } from "@/workspace/open-in-file-manager/menu-item";
import type { CreateTarget, Header, ProjectHeaderMenu } from "@/components/sidebar/workspaces";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";

const foregroundColorMapping = (theme: Theme) => ({ color: theme.colors.foreground });
const foregroundMutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

const ThemedMoreVertical = withUnistyles(MoreVertical);
const ThemedPlus = withUnistyles(Plus);
const ThemedLoadingSpinner = withUnistyles(LoadingSpinner);
const ThemedTrash2 = withUnistyles(Trash2);
const ThemedSettings = withUnistyles(Settings);
const ThemedTarget = withUnistyles(Target);
const ThemedExternalLink = withUnistyles(ExternalLink);

const trash2LeadingIcon = <ThemedTrash2 size={14} uniProps={foregroundMutedColorMapping} />;
const settingsLeadingIcon = <ThemedSettings size={14} uniProps={foregroundMutedColorMapping} />;
const markLeadingIcon = <ThemedTarget size={14} uniProps={foregroundMutedColorMapping} />;
const openInNewWindowLeadingIcon = (
  <ThemedExternalLink size={14} uniProps={foregroundMutedColorMapping} />
);

function renderKebabTriggerIcon({ hovered }: { hovered?: boolean }) {
  return (
    <ThemedMoreVertical
      size={14}
      uniProps={hovered ? foregroundColorMapping : foregroundMutedColorMapping}
    />
  );
}

function projectKebabStyle({
  hovered = false,
}: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.projectKebabButton, hovered && styles.projectKebabButtonHovered];
}

type ProjectMenuSurface = "context" | "dropdown";

function ProjectMenuItem({
  surface,
  children,
  ...props
}: PropsWithChildren<
  Omit<ComponentProps<typeof DropdownMenuItem>, "children"> & { surface: ProjectMenuSurface }
>) {
  if (surface === "context") {
    return <ContextMenuItem {...props}>{children}</ContextMenuItem>;
  }
  return <DropdownMenuItem {...props}>{children}</DropdownMenuItem>;
}

function resolveProjectLocalPath(menu: ProjectHeaderMenu, localServerId: string | null): string {
  if (!localServerId) return "";
  return menu.hosts.find((host) => host.serverId === localServerId)?.iconWorkingDir.trim() ?? "";
}

export function ProjectMenuItems({
  surface,
  projectViewKey,
  settingsTarget,
  projectPath,
  onRemoveProject,
  removeProjectStatus,
}: {
  surface: ProjectMenuSurface;
  projectViewKey: string;
  settingsTarget: { serverId: string; projectId: string } | null;
  projectPath: string;
  onRemoveProject: () => void;
  removeProjectStatus: "idle" | "pending" | "success";
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const localDaemonServerId = useLocalDaemonServerId();
  const handleOpenProjectSettings = useCallback(() => {
    if (!settingsTarget) return;
    router.navigate(buildProjectSettingsRoute(settingsTarget.serverId, settingsTarget.projectId));
  }, [settingsTarget]);
  const isProjectMarked = useIsSidebarProjectMarked(projectViewKey);
  const toggleProjectMark = useSidebarProjectMarksStore((state) => state.toggleMark);
  const handleToggleProjectMark = useCallback(() => {
    toggleProjectMark(projectViewKey);
  }, [projectViewKey, toggleProjectMark]);

  const canOpenInNewWindow = getIsElectron() && projectPath.trim().length > 0;
  const handleOpenInNewWindow = useCallback(() => {
    const trimmedPath = projectPath.trim();
    if (trimmedPath.length === 0) return;
    void getDesktopHost()
      ?.window?.openNew?.({ pendingOpenProjectPath: trimmedPath })
      ?.catch((error) => {
        console.warn("[sidebar] openNew failed", error);
        toast.error(t("sidebar.project.actions.openNewWindowFailed"));
      });
  }, [projectPath, t, toast]);

  return (
    <>
      {settingsTarget ? (
        <ProjectMenuItem
          surface={surface}
          testID={`sidebar-project-menu-open-settings-${projectViewKey}`}
          leading={settingsLeadingIcon}
          onSelect={handleOpenProjectSettings}
        >
          {t("sidebar.project.actions.openSettings")}
        </ProjectMenuItem>
      ) : null}
      {canOpenInNewWindow ? (
        <ProjectMenuItem
          surface={surface}
          testID={`sidebar-project-menu-open-new-window-${projectViewKey}`}
          leading={openInNewWindowLeadingIcon}
          onSelect={handleOpenInNewWindow}
        >
          {t("sidebar.project.actions.openNewWindow")}
        </ProjectMenuItem>
      ) : null}
      <OpenInFileManagerMenuItem
        serverId={localDaemonServerId}
        surface={surface}
        path={projectPath}
        testID={`sidebar-project-menu-open-folder-${projectViewKey}`}
      />
      <ProjectMenuItem
        surface={surface}
        testID={`sidebar-project-menu-mark-${projectViewKey}`}
        leading={markLeadingIcon}
        onSelect={handleToggleProjectMark}
      >
        {isProjectMarked ? t("sidebar.project.actions.unmark") : t("sidebar.project.actions.mark")}
      </ProjectMenuItem>
      <ProjectMenuItem
        surface={surface}
        testID={`sidebar-project-menu-remove-${projectViewKey}`}
        leading={trash2LeadingIcon}
        status={removeProjectStatus}
        pendingLabel={t("sidebar.project.actions.removing")}
        onSelect={onRemoveProject}
      >
        {t("sidebar.project.actions.remove")}
      </ProjectMenuItem>
    </>
  );
}

/** Project actions used in a header row that stands in for its project row. */
export function ProjectHeaderContextItems({ menu }: { menu: ProjectHeaderMenu }) {
  const localDaemonServerId = useLocalDaemonServerId();
  const projectPath = resolveProjectLocalPath(menu, localDaemonServerId);
  const settingsTarget = menu.hosts[0] ?? null;
  const { isRemoving, removeProject } = useRemoveProject({
    displayName: menu.projectName,
    hosts: menu.hosts,
  });
  return (
    <ProjectMenuItems
      surface="context"
      projectViewKey={menu.viewKey}
      settingsTarget={settingsTarget}
      projectPath={projectPath}
      onRemoveProject={removeProject}
      removeProjectStatus={isRemoving ? "pending" : "idle"}
    />
  );
}

export function ProjectKebabMenu({ menu }: { menu: ProjectHeaderMenu }) {
  const { t } = useTranslation();
  const localDaemonServerId = useLocalDaemonServerId();
  const projectPath = resolveProjectLocalPath(menu, localDaemonServerId);
  const settingsTarget = menu.hosts[0] ?? null;
  const { isRemoving, removeProject } = useRemoveProject({
    displayName: menu.projectName,
    hosts: menu.hosts,
  });
  return (
    <DropdownMenu compactMode="sheet">
      <DropdownMenuTrigger
        hitSlop={8}
        style={projectKebabStyle}
        accessibilityRole={platformIsWeb ? undefined : "button"}
        accessibilityLabel={t("sidebar.project.actions.menu")}
        testID={`sidebar-project-kebab-${menu.viewKey}`}
      >
        {renderKebabTriggerIcon}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" width={220} sheetTitle={t("sidebar.project.actions.menu")}>
        <ProjectMenuItems
          surface="dropdown"
          projectViewKey={menu.viewKey}
          settingsTarget={settingsTarget}
          projectPath={projectPath}
          onRemoveProject={removeProject}
          removeProjectStatus={isRemoving ? "pending" : "idle"}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function NewWorktreeButton({
  displayName,
  onPress,
  visible,
  loading = false,
  testID,
}: {
  displayName: string;
  onPress: () => void;
  visible: boolean;
  loading?: boolean;
  testID: string;
}) {
  const { t } = useTranslation();
  const pressableStyle = useCallback(
    () => [styles.projectIconActionButton, !visible && styles.projectIconActionButtonHidden],
    [visible],
  );
  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      event.stopPropagation();
      onPress();
    },
    [onPress],
  );
  return (
    <View style={styles.projectTrailingControlSlot} pointerEvents={visible ? "auto" : "none"}>
      <Tooltip delayDuration={0} enabledOnDesktop enabledOnMobile={false}>
        <TooltipTrigger asChild disabled={!visible}>
          <Pressable
            style={pressableStyle}
            onPress={handlePress}
            disabled={loading}
            accessibilityRole={platformIsWeb ? undefined : "button"}
            accessibilityLabel={t("sidebar.workspace.actions.createWorkspaceFor", {
              projectName: displayName,
            })}
            testID={testID}
          >
            {({ hovered, pressed }) => (
              <View
                style={[
                  styles.projectIconActionVisual,
                  (Boolean(hovered) || pressed) &&
                    !loading &&
                    styles.projectIconActionButtonHovered,
                ]}
              >
                {loading ? (
                  <ThemedLoadingSpinner size={14} uniProps={foregroundMutedColorMapping} />
                ) : (
                  <ThemedPlus
                    size={15}
                    uniProps={
                      hovered || pressed ? foregroundColorMapping : foregroundMutedColorMapping
                    }
                  />
                )}
              </View>
            )}
          </Pressable>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="center" offset={8}>
          <View style={styles.projectActionTooltipRow}>
            <Text style={styles.projectActionTooltipText}>
              {t("sidebar.workspace.actions.newWorkspace")}
            </Text>
          </View>
        </TooltipContent>
      </Tooltip>
    </View>
  );
}

export function ProjectHeaderTrailingActions({
  menu,
  create,
  onBeforeCreateNavigate,
  visible,
}: {
  menu: ProjectHeaderMenu;
  create: Extract<CreateTarget, { kind: "inProject" }> | null;
  onBeforeCreateNavigate?: () => void;
  visible: boolean;
}) {
  const activeWorkspace = useActiveWorkspaceSelection();
  const handleCreate = useCallback(() => {
    if (!create) return;
    const host = resolveProjectCreateHost(create, activeWorkspace?.serverId ?? null);
    onBeforeCreateNavigate?.();
    router.navigate(
      buildNewWorkspaceRoute({
        serverId: host.serverId,
        sourceDirectory: host.iconWorkingDir,
        displayName: create.displayName,
        projectId: host.projectId,
      }),
    );
  }, [activeWorkspace?.serverId, create, onBeforeCreateNavigate]);
  return (
    <>
      <View
        style={!visible && styles.projectKebabButtonHidden}
        pointerEvents={visible ? "auto" : "none"}
      >
        <ProjectKebabMenu menu={menu} />
      </View>
      {create ? (
        <NewWorktreeButton
          displayName={create.displayName}
          onPress={handleCreate}
          visible={visible}
          testID={create.testID}
        />
      ) : null}
    </>
  );
}

/** A header's project actions, resolved from its menu and create target. */
export function ProjectHeaderActionsFromHeader({
  header,
  visible,
  onBeforeCreateNavigate,
}: {
  header: Header;
  visible: boolean;
  onBeforeCreateNavigate?: () => void;
}) {
  if (!header.menu) return null;
  const create = header.create?.kind === "inProject" ? header.create : null;
  return (
    <ProjectHeaderTrailingActions
      menu={header.menu}
      create={create}
      onBeforeCreateNavigate={onBeforeCreateNavigate}
      visible={visible}
    />
  );
}

export { projectKebabStyle };

const styles = StyleSheet.create((theme) => ({
  projectKebabButton: {
    width: bySizing({ touch: 32, pointer: 24 }),
    height: bySizing({ touch: 32, pointer: 24 }),
    marginRight: bySizing({ touch: -4, pointer: 0 }),
    marginVertical: bySizing({ touch: -4, pointer: 0 }),
    borderRadius: theme.borderRadius.md,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  projectKebabButtonHidden: {
    opacity: 0,
  },
  projectKebabButtonHovered: {
    backgroundColor: theme.colors.interactionHighlight,
  },
  projectIconActionButton: {
    width: bySizing({ touch: TOUCH_TARGET, pointer: 20 }),
    height: bySizing({ touch: TOUCH_TARGET, pointer: 20 }),
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  projectIconActionVisual: {
    width: bySizing({ touch: 28, pointer: 24 }),
    height: bySizing({ touch: 28, pointer: 24 }),
    borderRadius: theme.borderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  projectIconActionButtonHovered: {
    backgroundColor: theme.colors.surfaceSidebarHover,
  },
  projectIconActionButtonHidden: {
    opacity: 0,
  },
  projectTrailingControlSlot: {
    width: bySizing({ touch: TOUCH_TARGET, pointer: 20 }),
    height: bySizing({ touch: TOUCH_TARGET, pointer: 20 }),
    marginRight: bySizing({ touch: TRAILING_GLYPH_INSET - TOUCH_TARGET / 2, pointer: 0 }),
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  projectActionTooltipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  projectActionTooltipText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
}));
