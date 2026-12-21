import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

/**
 * Agents whose OS notifications are muted. The agent still shows its attention state (the green
 * dot); only the system notification is suppressed.
 */
const STORAGE_KEY = "agent-notification-mute";
const STORE_VERSION = 1;

const PersistedStateSchema = z.strictObject({
  mutedAgentKeys: z.array(z.string().min(1)),
});

interface AgentNotificationMuteStoreState {
  mutedAgentKeys: string[];
  toggleMuted: (serverId: string, agentId: string) => void;
}

export function agentNotificationMuteKey(serverId: string, agentId: string): string {
  return `${serverId}:${agentId}`;
}

export const useAgentNotificationMuteStore = create<AgentNotificationMuteStoreState>()(
  persist(
    (set) => ({
      mutedAgentKeys: [],
      toggleMuted: (serverId, agentId) =>
        set((state) => {
          const key = agentNotificationMuteKey(serverId, agentId);
          return {
            mutedAgentKeys: state.mutedAgentKeys.includes(key)
              ? state.mutedAgentKeys.filter((entry) => entry !== key)
              : [...state.mutedAgentKeys, key],
          };
        }),
    }),
    {
      name: STORAGE_KEY,
      version: STORE_VERSION,
      storage: createValidatedPersistStorage(AsyncStorage, PersistedStateSchema),
      partialize: (state) => ({ mutedAgentKeys: state.mutedAgentKeys }),
    },
  ),
);

export function isAgentNotificationMuted(serverId: string, agentId: string): boolean {
  return useAgentNotificationMuteStore
    .getState()
    .mutedAgentKeys.includes(agentNotificationMuteKey(serverId, agentId));
}
