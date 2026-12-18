import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { View } from "react-native";
import type { GestureType } from "react-native-gesture-handler";
import { StyleSheet } from "react-native-unistyles";
import {
  SidebarListScroll,
  useSidebarListBottomInsets,
} from "@/components/sidebar/sidebar-list-scroll";
import { SidebarToastStage } from "@/components/sidebar/sidebar-toast-region";
import { SidebarFindBar } from "@/components/sidebar/sidebar-find-bar";
import { SidebarFindProvider } from "@/components/sidebar/sidebar-find";
import {
  areSidebarFindRowsEqual,
  buildSidebarFindRowsFromProjection,
} from "@/components/sidebar/sidebar-find-rows";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useSidebarWorkspacePinController } from "@/hooks/use-sidebar-workspace-pin";
import { useAppSettings } from "@/hooks/use-settings";
import { registerSidebarVisibleWorkspaceKeysReader } from "@/sidebar-selection";
import { useSidebarSeparatorsStore } from "@/stores/sidebar-separators-store";
import { persistRowReorder, persistSectionReorder, toggleSidebarFold } from "./actions";
import {
  useSidebarEntriesMap,
  useSidebarModelStores,
  useSidebarVisualSnapshot,
} from "./model-provider";
import { collectVisibleKeys } from "./projection";
import { SidebarSectionView, type SidebarSectionCallbacks } from "./sidebar-section";
import { SidebarWorkspaceSwitchProvider } from "./sidebar-workspace-switch-context";
import type { Fold, RowOrder, SectionOrder } from "./types";

export interface SidebarWorkspaceListProps {
  /** Called before navigating to a new-workspace creation route (never for workspace switching). */
  onBeforeCreateNavigate?: () => void;
  onAddProject?: () => void;
  onImportSession?: () => void;
  /** Gesture ref for coordinating with parent gestures (e.g., sidebar close). */
  parentGestureRef?: MutableRefObject<GestureType | undefined>;
  dragGestureHostActive?: boolean;
  /** Scrolls ahead of the first section. */
  leading?: ReactNode;
}

/**
 * The single generic sidebar workspace list. Renders `SidebarSection[]` from the unified
 * projection strictly from section data and declared capabilities.
 */
export function SidebarWorkspaceList({
  onBeforeCreateNavigate,
  onAddProject,
  onImportSession,
  parentGestureRef,
  dragGestureHostActive,
  leading,
}: SidebarWorkspaceListProps) {
  const stores = useSidebarModelStores();
  const { projection, scrollResetVersion } = useSidebarVisualSnapshot();
  const { toasts: toastsEnd } = useSidebarListBottomInsets();
  const toastAreaStyle = useMemo(() => [styles.toastArea, { bottom: toastsEnd }], [toastsEnd]);
  const onToggleWorkspacePin = useSidebarWorkspacePinController();
  const isCompact = useIsCompactFormFactor();
  const workspaceEntriesByKey = useSidebarEntriesMap(stores.entriesStore);
  const workspaceTitleSource = useAppSettings().settings.workspaceTitleSource;
  const computedFindRows = useMemo(
    () =>
      buildSidebarFindRowsFromProjection({
        sections: projection.sections,
        workspaceEntriesByKey,
        workspaceTitleSource,
      }),
    [projection.sections, workspaceEntriesByKey, workspaceTitleSource],
  );
  const findRowsRef = useRef(computedFindRows);
  if (!areSidebarFindRowsEqual(findRowsRef.current, computedFindRows)) {
    findRowsRef.current = computedFindRows;
  }
  const findRows = findRowsRef.current;
  const listLeading = useMemo(
    () =>
      isCompact ? (
        <>
          {leading}
          <SidebarFindBar />
        </>
      ) : (
        leading
      ),
    [isCompact, leading],
  );
  const renameSeparator = useSidebarSeparatorsStore((state) => state.renameSeparator);
  const removeSeparator = useSidebarSeparatorsStore((state) => state.removeSeparator);

  // Supply committed visible keys directly from the external snapshot stores (zero render-time refs).
  useEffect(() => {
    return registerSidebarVisibleWorkspaceKeysReader(() =>
      collectVisibleKeys(
        stores.visualStore.getSnapshot().projection.sections,
        stores.selectionStore.getEffectiveKey(),
      ),
    );
  }, [stores]);

  const onToggleFold = useCallback((fold: Fold) => {
    toggleSidebarFold(fold);
  }, []);

  const onToggleMore = useCallback(
    (expandKey: string) => {
      stores.toggleExpanded(expandKey);
    },
    [stores],
  );

  const onReorderRows = useCallback((order: RowOrder, reorderedVisibleKeys: string[]) => {
    persistRowReorder(order, reorderedVisibleKeys);
  }, []);

  const onReorderSections = useCallback((order: SectionOrder, reorderedVisibleKeys: string[]) => {
    persistSectionReorder(order, reorderedVisibleKeys);
  }, []);

  const callbacks = useMemo<SidebarSectionCallbacks>(
    () => ({
      onToggleFold,
      onToggleMore,
      onReorderRows,
      onReorderSections,
      onToggleWorkspacePin,
      onRenameSeparator: renameSeparator,
      onRemoveSeparator: removeSeparator,
      onBeforeCreateNavigate,
      onAddProject,
      onImportSession,
      parentGestureRef,
      dragGestureHostActive,
    }),
    [
      dragGestureHostActive,
      onAddProject,
      onBeforeCreateNavigate,
      onImportSession,
      onReorderRows,
      onReorderSections,
      onToggleFold,
      onToggleMore,
      onToggleWorkspacePin,
      parentGestureRef,
      removeSeparator,
      renameSeparator,
    ],
  );

  return (
    <SidebarFindProvider rows={findRows}>
      <SidebarWorkspaceSwitchProvider>
        <View style={styles.container}>
          {isCompact ? null : <SidebarFindBar />}
          <View style={styles.listArea}>
            <SidebarListScroll
              leading={listLeading}
              testID={projection.scrollTestID}
              scrollResetKey={scrollResetVersion}
            >
              {projection.sections.map((section) => (
                <SidebarSectionView key={section.key} section={section} callbacks={callbacks} />
              ))}
            </SidebarListScroll>
          </View>
          <View style={toastAreaStyle} pointerEvents="box-none">
            <SidebarToastStage />
          </View>
        </View>
      </SidebarWorkspaceSwitchProvider>
    </SidebarFindProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listArea: {
    flex: 1,
    minHeight: 0,
  },
  toastArea: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
});
