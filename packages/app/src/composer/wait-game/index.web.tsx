import { useCallback, useEffect, useRef } from "react";
import { View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  GAME_HEIGHT,
  GAME_WIDTH,
  GEOMETRY,
  createGame,
  press,
  score,
  step,
  type GameState,
} from "./engine";

const BEST_KEY = "paseo:wait-game-best";

// One game per window, outside React: when the agent finishes the strip hides and the game pauses;
// the next run continues it.
let sharedGame: GameState | null = null;
let lastStepAt = 0;
function game(): GameState {
  if (!sharedGame) {
    const best = Number(globalThis.localStorage?.getItem(BEST_KEY) ?? 0) || 0;
    sharedGame = createGame(best);
  }
  return sharedGame;
}

interface CanvasProps {
  active: boolean;
  foreground: string;
  muted: string;
  accent: string;
}

function WaitGameCanvas({ active, foreground, muted, accent }: CanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const state = game();
    const ratio = globalThis.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    if (canvas.width !== Math.round(width * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(GAME_HEIGHT * ratio);
    }
    const scale = (width / GAME_WIDTH) * ratio;
    ctx.setTransform(scale, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    ctx.strokeStyle = muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, GEOMETRY.GROUND + 0.5);
    ctx.lineTo(GAME_WIDTH, GEOMETRY.GROUND + 0.5);
    ctx.stroke();
    ctx.fillStyle = foreground;
    for (const obstacle of state.obstacles) {
      ctx.fillRect(obstacle.x, GEOMETRY.GROUND - obstacle.height, obstacle.width, obstacle.height);
    }
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(GEOMETRY.RUNNER_X, state.y, GEOMETRY.RUNNER_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = muted;
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(`${score(state)}   best ${state.best}`, GAME_WIDTH - 8, 16);
    ctx.textAlign = "center";
    if (state.phase === "ready") ctx.fillText("click or Space to jump", GAME_WIDTH / 2, 40);
    if (state.phase === "over")
      ctx.fillText("crashed — click or Space to restart", GAME_WIDTH / 2, 40);
  }, [accent, foreground, muted]);

  useEffect(() => {
    if (!active) return undefined;
    let frame = 0;
    const loop = (now: number) => {
      const state = game();
      const wasRunning = state.phase === "running";
      // Every mounted composer of a running agent runs this loop on the one shared game; only the
      // first loop of a frame steps it, otherwise the game runs N times faster with N composers.
      if (now > lastStepAt) {
        step(state, lastStepAt === 0 ? 0 : (now - lastStepAt) / 1000, Math.random);
        lastStepAt = now;
      }
      if (wasRunning && state.phase === "over") {
        globalThis.localStorage?.setItem(BEST_KEY, String(state.best));
      }
      draw();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [active, draw]);

  const jump = useCallback(() => {
    press(game());
  }, []);

  useEffect(() => {
    const node = canvasRef.current;
    if (!active || !node) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      event.preventDefault();
      node.focus();
      jump();
    };
    // Space / ArrowUp only while the game has focus, so typing in the composer is untouched.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === " " || event.key === "ArrowUp") {
        event.preventDefault();
        jump();
      }
    };
    node.addEventListener("pointerdown", onPointerDown);
    node.addEventListener("keydown", onKeyDown);
    return () => {
      node.removeEventListener("pointerdown", onPointerDown);
      node.removeEventListener("keydown", onKeyDown);
    };
  }, [active, jump]);

  const setCanvas = useCallback((node: HTMLCanvasElement | null) => {
    canvasRef.current = node;
  }, []);

  if (!active) return null;
  return (
    <View style={styles.strip} testID="wait-game">
      <canvas
        ref={setCanvas}
        tabIndex={0}
        aria-label="Game while the agent works"
        style={canvasStyle}
      />
    </View>
  );
}

const canvasStyle = {
  display: "block",
  width: "100%",
  height: GAME_HEIGHT,
  cursor: "pointer",
  outline: "none",
} as const;

export const WaitGame = withUnistyles(WaitGameCanvas, (theme) => ({
  foreground: theme.colors.foregroundMuted,
  muted: theme.colors.foregroundExtraMuted,
  accent: theme.colors.primary,
}));

const styles = StyleSheet.create((theme) => ({
  strip: {
    marginBottom: theme.spacing[2],
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface0,
    overflow: "hidden",
  },
}));
