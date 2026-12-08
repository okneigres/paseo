import { useCallback, useRef } from "react";
import type { GestureResponderEvent } from "react-native";
import { readPressModifiers } from "@/keyboard";

/**
 * Fork: the press routing of upstream's useWorkspaceSelectionPress without select mode (the fork's
 * sidebar has no multi-select UI, so Shift+click must not enter it). A plain press-in may open
 * the row on mouse-down (#12323); the release of a press that already opened it does nothing,
 * except a Cmd/Ctrl release, which still navigates (react-native-web gives Ctrl+click no
 * press-in). The drag gesture's press-in always runs.
 */
export function useWorkspaceRowOpenPress({
  onNavigate,
  onNavigatePressIn,
  onPressIn,
}: {
  onNavigate: () => void;
  onNavigatePressIn?: (event: GestureResponderEvent) => boolean;
  onPressIn?: (event: GestureResponderEvent) => void;
}) {
  const openedOnPressDown = useRef(false);

  const onPress = useCallback(
    (event: GestureResponderEvent) => {
      const alreadyOpened = openedOnPressDown.current;
      openedOnPressDown.current = false;
      if (alreadyOpened && !readPressModifiers(event).mod) return;
      onNavigate();
    },
    [onNavigate],
  );

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      const { mod } = readPressModifiers(event);
      openedOnPressDown.current = !mod && (onNavigatePressIn?.(event) ?? false);
      onPressIn?.(event);
    },
    [onNavigatePressIn, onPressIn],
  );

  return { onPress, onPressIn: handlePressIn };
}
