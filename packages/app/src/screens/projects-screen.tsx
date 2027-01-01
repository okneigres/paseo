import { useCallback, useMemo, useState } from "react";
import { Text, View, type GestureResponderEvent } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import Trash2 from "lucide-react-native/icons/trash";
import { useTranslation } from "react-i18next";
import type { Theme } from "@/styles/theme";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useToast } from "@/contexts/toast-context";
import { PressHighlight } from "@/components/ui/press-highlight";
import {
  getCurrentProjectRemoveReadiness,
  removeProjectFromHosts,
} from "@/projects/project-remove";
import { formatProjectRemoveConfirmationMessage } from "@/projects/use-remove-project";
import { confirmDialog } from "@/utils/confirm-dialog";
import { getCurrentProjectRemoveImpact } from "@/workspace/archive-impact";
import { ProjectIconView } from "@/components/project-icon-view";
import { SettingsCard, SettingsItemRow, SettingsSection } from "@/components/settings";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useProjects, type ProjectHostError } from "@/hooks/use-projects";
import { useProjectIcons } from "@/projects/icons";
import { createProjectIconTarget } from "@/projects/icon-target";
import type { ProjectHostEntry, ProjectSummary } from "@/utils/projects";

const ThemedTrash2 = withUnistyles(Trash2);
const ThemedLoadingSpinner = withUnistyles(LoadingSpinner);
const mutedIconProps = (theme: Theme) => ({
  size: theme.iconSize.sm,
  color: theme.colors.foregroundMuted,
});
const mutedSpinnerColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

interface ProjectsScreenProps {
  serverId: string;
  /** The project whose page is open beside this list, or null. */
  selectedProjectId: string | null;
  onOpenProject: (projectId: string) => void;
}

interface HostProject {
  project: ProjectSummary;
  host: ProjectHostEntry;
}

export default function ProjectsScreen({
  serverId,
  selectedProjectId,
  onOpenProject,
}: ProjectsScreenProps) {
  const { t } = useTranslation();
  const { projects, hostErrors, isLoading, refetch } = useProjects();
  const hostProjects = useMemo<HostProject[]>(
    () =>
      projects.flatMap((project) =>
        project.hosts
          .filter((host) => host.serverId === serverId)
          .map((host) => ({ project, host })),
      ),
    [projects, serverId],
  );
  const scopedErrors = hostErrors.filter((error) => error.serverId === serverId);
  const iconTargets = useMemo(
    () =>
      hostProjects.flatMap(({ project, host }) => {
        const target = createProjectIconTarget({
          projectViewKey: project.viewKey,
          placement: { ...host, iconWorkingDir: host.repoRoot },
        });
        return target ? [target] : [];
      }),
    [hostProjects],
  );
  const iconDataByProjectViewKey = useProjectIcons({
    projects: iconTargets,
  });

  if (isLoading && hostProjects.length === 0) {
    return (
      <View style={styles.centered} testID="projects-list">
        <LoadingSpinner size="large" color={styles.spinnerColor.color} />
      </View>
    );
  }

  if (hostProjects.length === 0) {
    return (
      <View style={styles.centered} testID="projects-list">
        <Text style={styles.emptyText}>{t("sidebar.project.empty.title")}</Text>
      </View>
    );
  }

  return (
    <View testID="projects-list">
      {scopedErrors.length > 0 ? <HostErrorsBanner errors={scopedErrors} /> : null}
      <SettingsCard>
        {hostProjects.map(({ project, host }) => (
          <ProjectRow
            key={host.projectId}
            project={project}
            host={host}
            iconDataUri={iconDataByProjectViewKey.get(project.viewKey) ?? null}
            selected={host.projectId === selectedProjectId}
            onOpenProject={onOpenProject}
            onRemoved={refetch}
          />
        ))}
      </SettingsCard>
    </View>
  );
}

function HostErrorsBanner({ errors }: { errors: ProjectHostError[] }) {
  const { t } = useTranslation();
  return (
    <SettingsSection>
      <View style={styles.errorsBanner} testID="projects-host-errors">
        {errors.map((error) => (
          <Text key={error.serverId} style={styles.errorsBannerText}>
            {t("settings.projectList.hostLoadFailed", {
              hostName: error.serverName,
              message: error.message,
            })}
          </Text>
        ))}
      </View>
    </SettingsSection>
  );
}

interface ProjectRowProps {
  project: ProjectSummary;
  host: ProjectHostEntry;
  iconDataUri: string | null;
  selected: boolean;
  onOpenProject: (projectId: string) => void;
  onRemoved: () => void;
}

function ProjectRow({
  project,
  host,
  iconDataUri,
  selected,
  onOpenProject,
  onRemoved,
}: ProjectRowProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const { viewKey } = project;
  const { projectName } = host;
  const [isRemoving, setIsRemoving] = useState(false);
  const handleNavigate = useCallback(() => {
    onOpenProject(host.projectId);
  }, [host.projectId, onOpenProject]);

  const handleRemove = useCallback(
    (event: GestureResponderEvent) => {
      // The row itself opens settings; the trash must not also navigate.
      event.stopPropagation();
      if (isRemoving || !host.projectId) return;
      void (async () => {
        // Agents that would be stopped are spelled out; otherwise the message says files stay.
        const impact = getCurrentProjectRemoveImpact([
          { serverId: host.serverId, projectId: host.projectId },
        ]);
        const confirmed = await confirmDialog({
          title: t("settings.projectList.removeTitle"),
          message:
            impact.activeAgentCount > 0
              ? formatProjectRemoveConfirmationMessage(t, { projectName, impact })
              : t("settings.projectList.removeMessage", { projectName }),
          confirmLabel: t("settings.projectList.removeConfirm"),
          cancelLabel: t("sidebar.project.confirmations.cancel"),
          destructive: true,
        });
        if (!confirmed) return;

        setIsRemoving(true);
        const readiness = getCurrentProjectRemoveReadiness({
          hosts: [{ serverId: host.serverId, projectId: host.projectId }],
        });
        if (readiness.kind === "needs_host_update") {
          toast.error(t("sidebar.project.toasts.updateHostToRemove"));
          setIsRemoving(false);
          return;
        }
        const outcome = await removeProjectFromHosts({
          targets: readiness.targets,
          getClient: (serverId) => getHostRuntimeStore().getClient(serverId),
        });
        setIsRemoving(false);
        if (outcome.kind === "host_disconnected") {
          toast.error(t("sidebar.project.toasts.hostDisconnected"));
          return;
        }
        if (outcome.kind === "failed") {
          toast.error(t("sidebar.project.toasts.removeFailed"));
          return;
        }
        toast.show(t("settings.projectList.removed", { projectName }));
        onRemoved();
      })();
    },
    [host.projectId, host.serverId, isRemoving, onRemoved, projectName, t, toast],
  );

  const leading = useMemo(
    () => (
      <View style={styles.leading}>
        <ProjectRowIcon
          iconDataUri={iconDataUri}
          projectName={projectName}
          projectViewKey={viewKey}
        />
      </View>
    ),
    [iconDataUri, projectName, viewKey],
  );

  // Fork: remove the project from the list (its files stay) without opening it.
  const removeControl = useMemo(
    () =>
      isRemoving ? (
        <ThemedLoadingSpinner size="small" uniProps={mutedSpinnerColor} />
      ) : (
        <PressHighlight
          style={styles.removeButton}
          accessibilityRole="button"
          accessibilityLabel={t("settings.projectList.remove", { projectName })}
          testID={`project-remove-${viewKey}`}
          onPress={handleRemove}
        >
          <ThemedTrash2 uniProps={mutedIconProps} />
        </PressHighlight>
      ),
    [handleRemove, isRemoving, projectName, t, viewKey],
  );

  return (
    <SettingsItemRow
      leading={leading}
      label={projectName}
      onPress={handleNavigate}
      selected={selected}
      accessibilityLabel={t("settings.projectList.editProject", { projectName })}
      testID={`project-row-${viewKey}`}
      control={removeControl}
    />
  );
}

function ProjectRowIcon({
  iconDataUri,
  projectName,
  projectViewKey,
}: {
  iconDataUri: string | null;
  projectName: string;
  projectViewKey: string;
}) {
  const initial = projectName.trim().charAt(0).toUpperCase() || "?";
  return (
    <ProjectIconView
      iconDataUri={iconDataUri}
      initial={initial}
      projectViewKey={projectViewKey}
      size={16}
      textStyle={styles.iconFallbackText}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing[6],
  },
  emptyText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  errorsBanner: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[3],
    gap: theme.spacing[1],
  },
  errorsBannerText: {
    color: theme.colors.palette.red[300],
    fontSize: theme.fontSize.sm,
  },
  removeButton: {
    padding: theme.spacing[1],
    borderRadius: theme.borderRadius.sm,
  },
  leading: {
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  iconFallbackText: {
    fontSize: theme.fontSize.sm,
  },
  spinnerColor: {
    color: theme.colors.foregroundMuted,
  },
}));
