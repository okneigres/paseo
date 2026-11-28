import { useEffect, useRef, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { isWeb } from "@/constants/platform";
import { useEdgePushStore } from "@/stores/edge-push-store";

// Active zones, as fractions of the window width measured from each edge: the push starts at
// START and is complete at FULL; nearer the edge is a safe strip, and the middle never moves.
const ZONE_START = 1 / 4;
const ZONE_FULL = 1 / 8;

/**
 * Shifts everything inside it with `transform: translateX` (web only). The offset changes only while
 * the cursor moves toward an edge inside that edge's active zone, counted from the offset it entered
 * the zone with; moving back toward the middle moves nothing. No animation, no inertia.
 * The left zone reveals `leftWidth` (the parked part of the 2D map); the right zone pushes the
 * content back to 0. The Explorer stays docked in the window. Plan: docs/fork/workspace-map-and-filter.md.
 */
export function EdgePushStage({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const ref = useRef<View>(null);

  useEffect(() => {
    if (!isWeb) return undefined;
    let zoneSide: "L" | "R" | null = null;
    let zoneBase = 0;
    const onMove = (event: MouseEvent) => {
      if (event.buttons !== 0) return; // never push mid-drag
      const { offset, leftWidth, setOffset } = useEdgePushStore.getState();
      const width = window.innerWidth;
      const start = width * ZONE_START;
      const full = width * ZONE_FULL;
      const lin = (d: number) => Math.min(1, Math.max(0, (start - d) / (start - full)));
      const x = event.clientX;
      let side: "L" | "R" | null = null;
      if (x < start) side = "L";
      else if (width - x < start) side = "R";
      if (side !== zoneSide) {
        zoneSide = side;
        zoneBase = offset;
      }
      if (side === "L" && leftWidth > 0) {
        setOffset(Math.max(offset, zoneBase + (leftWidth - zoneBase) * lin(x)));
      } else if (side === "R") {
        setOffset(Math.min(offset, zoneBase - zoneBase * lin(width - x)));
      }
    };
    window.addEventListener("mousemove", onMove);
    const element = ref.current as unknown as HTMLElement | null;
    const apply = (offset: number) => {
      // always set, even at 0, so the stage stays the containing block of fixed layers inside it
      if (element) element.style.transform = `translateX(${offset}px)`;
    };
    apply(useEdgePushStore.getState().offset);
    const unsubscribe = useEdgePushStore.subscribe((state) => apply(state.offset));
    return () => {
      window.removeEventListener("mousemove", onMove);
      unsubscribe();
    };
  }, []);

  return (
    <View ref={ref} style={style ?? stageStyle} id={EDGE_PUSH_STAGE_ID}>
      {children}
    </View>
  );
}

const stageStyle = { flex: 1 } as const;

/** DOM id of the stage. A `position: fixed` layer appended inside it is laid out relative to the
 * stage (a transformed element is the containing block of its fixed descendants), so it moves with
 * the offset without listening to it. */
export const EDGE_PUSH_STAGE_ID = "edge-push-stage";
