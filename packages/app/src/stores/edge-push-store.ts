import { create } from "zustand";

/**
 * Horizontal offset of the whole desktop window content, driven by the cursor in the edge zones
 * (see components/edge-push-stage.tsx). `leftWidth` is how much there is to reveal on the left —
 * the part of the 2D map wider than the sidebar; 0 means the left zone does nothing.
 */
interface EdgePushState {
  offset: number;
  leftWidth: number;
  setOffset: (offset: number) => void;
  setLeftWidth: (width: number) => void;
}

export const useEdgePushStore = create<EdgePushState>()((set) => ({
  offset: 0,
  leftWidth: 0,
  setOffset: (offset) => set({ offset }),
  setLeftWidth: (leftWidth) =>
    set((state) =>
      state.leftWidth === leftWidth
        ? state
        : { leftWidth, offset: Math.min(state.offset, leftWidth) },
    ),
}));
