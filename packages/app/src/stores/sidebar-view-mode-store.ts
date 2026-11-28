import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

/**
 * How the desktop sidebar shows projects: the linear list, or the 2D map where separators become
 * sections and projects sit inside them as a tag cloud. See docs/fork/workspace-map-and-filter.md.
 */
export type SidebarViewMode = "list" | "map";

const STORAGE_KEY = "sidebar-view-mode";
const STORE_VERSION = 1;

const PersistedStateSchema = z.strictObject({
  mode: z.enum(["list", "map"]),
});

interface SidebarViewModeStoreState {
  mode: SidebarViewMode;
  toggleMode: () => void;
}

export const useSidebarViewModeStore = create<SidebarViewModeStoreState>()(
  persist(
    (set) => ({
      mode: "list",
      toggleMode: () => set((state) => ({ mode: state.mode === "list" ? "map" : "list" })),
    }),
    {
      name: STORAGE_KEY,
      version: STORE_VERSION,
      storage: createValidatedPersistStorage(AsyncStorage, PersistedStateSchema),
      partialize: (state) => ({ mode: state.mode }),
    },
  ),
);
