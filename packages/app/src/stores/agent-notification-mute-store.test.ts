import { beforeEach, describe, expect, it } from "vitest";
import {
  agentNotificationMuteKey,
  isAgentNotificationMuted,
  useAgentNotificationMuteStore,
} from "./agent-notification-mute-store";

describe("agent notification mute store", () => {
  beforeEach(() => {
    useAgentNotificationMuteStore.setState({ mutedAgentKeys: [] });
  });

  it("toggles mute per server and agent", () => {
    const store = useAgentNotificationMuteStore.getState();

    store.toggleMuted("srv-1", "agent-a");
    expect(useAgentNotificationMuteStore.getState().mutedAgentKeys).toEqual([
      agentNotificationMuteKey("srv-1", "agent-a"),
    ]);
    expect(isAgentNotificationMuted("srv-1", "agent-a")).toBe(true);
    expect(isAgentNotificationMuted("srv-2", "agent-a")).toBe(false);

    store.toggleMuted("srv-1", "agent-a");
    expect(useAgentNotificationMuteStore.getState().mutedAgentKeys).toEqual([]);
    expect(isAgentNotificationMuted("srv-1", "agent-a")).toBe(false);
  });

  it("toggles one agent without touching another", () => {
    const store = useAgentNotificationMuteStore.getState();
    store.toggleMuted("srv-1", "agent-a");
    store.toggleMuted("srv-1", "agent-b");

    store.toggleMuted("srv-1", "agent-a");

    expect(useAgentNotificationMuteStore.getState().mutedAgentKeys).toEqual([
      agentNotificationMuteKey("srv-1", "agent-b"),
    ]);
  });
});
