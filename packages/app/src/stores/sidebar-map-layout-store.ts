import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

/**
 * Where the user put each section of the 2D sidebar map (components/sidebar/sidebar-workspace-map.tsx),
 * keyed by the section's order key (`separator:<id>`, or the uncategorized section's key). Sections
 * without a saved position are packed automatically.
 */
const STORAGE_KEY = "sidebar-map-layout";
const STORE_VERSION = 1;

const PositionSchema = z.strictObject({ x: z.number(), y: z.number() });
const PersistedStateSchema = z.strictObject({
  positions: z.record(z.string(), PositionSchema),
  lastWorkspaceByProject: z.record(z.string(), z.string()).optional(),
});

export type SidebarMapPosition = z.infer<typeof PositionSchema>;

interface SidebarMapLayoutState {
  positions: Record<string, SidebarMapPosition>;
  setPositions: (positions: Record<string, SidebarMapPosition>) => void;
  /** The workspace last opened in each project (project view key → workspace key). A click on a
   * project in the map reopens it when nothing in the project is running. */
  lastWorkspaceByProject: Record<string, string>;
  rememberWorkspace: (projectKey: string, workspaceKey: string) => void;
}

export const useSidebarMapLayoutStore = create<SidebarMapLayoutState>()(
  persist(
    (set) => ({
      positions: {},
      setPositions: (positions) => set({ positions }),
      lastWorkspaceByProject: {},
      rememberWorkspace: (projectKey, workspaceKey) =>
        set((state) =>
          state.lastWorkspaceByProject[projectKey] === workspaceKey
            ? state
            : {
                lastWorkspaceByProject: {
                  ...state.lastWorkspaceByProject,
                  [projectKey]: workspaceKey,
                },
              },
        ),
    }),
    {
      name: STORAGE_KEY,
      version: STORE_VERSION,
      storage: createValidatedPersistStorage(AsyncStorage, PersistedStateSchema),
      partialize: (state) => ({
        positions: state.positions,
        lastWorkspaceByProject: state.lastWorkspaceByProject,
      }),
      merge: (persisted, current) => {
        const saved = persisted as Partial<SidebarMapLayoutState> | undefined;
        return {
          ...current,
          positions: saved?.positions ?? current.positions,
          lastWorkspaceByProject: saved?.lastWorkspaceByProject ?? {},
        };
      },
    },
  ),
);
