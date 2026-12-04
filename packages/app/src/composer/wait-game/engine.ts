/**
 * A one-button runner for the time an agent works: a round runner jumps over blocks; speed grows
 * with distance. Pure state + step, so the canvas view only draws and forwards input. The state
 * lives outside React, so a game paused when the agent finishes resumes exactly where it was.
 */

export const GAME_WIDTH = 600;
export const GAME_HEIGHT = 96;
const GROUND = GAME_HEIGHT - 14;
const RUNNER_X = 48;
const RUNNER_R = 9;
const GRAVITY = 2200;
const JUMP_VELOCITY = -640;
const START_SPEED = 260;
const MAX_SPEED = 620;

export interface Obstacle {
  x: number;
  width: number;
  height: number;
}

export interface GameState {
  phase: "ready" | "running" | "over";
  y: number; // runner center
  vy: number;
  speed: number;
  distance: number;
  obstacles: Obstacle[];
  nextGap: number;
  best: number;
}

export function createGame(best: number): GameState {
  return {
    phase: "ready",
    y: GROUND - RUNNER_R,
    vy: 0,
    speed: START_SPEED,
    distance: 0,
    obstacles: [],
    nextGap: 260,
    best,
  };
}

export function score(state: GameState): number {
  return Math.floor(state.distance / 10);
}

/** The one button: start, jump, or restart after a crash. */
export function press(state: GameState): void {
  if (state.phase === "over") {
    Object.assign(state, createGame(state.best), { phase: "running" });
    return;
  }
  if (state.phase === "ready") state.phase = "running";
  if (state.y >= GROUND - RUNNER_R - 0.5) state.vy = JUMP_VELOCITY;
}

export function step(state: GameState, dtSeconds: number, random: () => number): void {
  if (state.phase !== "running") return;
  const dt = Math.min(dtSeconds, 0.05);
  state.speed = Math.min(MAX_SPEED, state.speed + 6 * dt);
  state.distance += state.speed * dt;

  state.vy += GRAVITY * dt;
  state.y = Math.min(GROUND - RUNNER_R, state.y + state.vy * dt);
  if (state.y === GROUND - RUNNER_R) state.vy = 0;

  for (const obstacle of state.obstacles) obstacle.x -= state.speed * dt;
  state.obstacles = state.obstacles.filter((obstacle) => obstacle.x + obstacle.width > -10);

  state.nextGap -= state.speed * dt;
  if (state.nextGap <= 0) {
    const tall = random() < 0.35;
    state.obstacles.push({
      x: GAME_WIDTH + 10,
      width: tall ? 12 : 10 + Math.floor(random() * 3) * 10,
      height: tall ? 30 : 16 + Math.floor(random() * 8),
    });
    state.nextGap = 220 + random() * 260 + state.speed * 0.35;
  }

  for (const obstacle of state.obstacles) {
    const top = GROUND - obstacle.height;
    const nearestX = Math.max(obstacle.x, Math.min(RUNNER_X, obstacle.x + obstacle.width));
    const nearestY = Math.max(top, Math.min(state.y, GROUND));
    const dx = RUNNER_X - nearestX;
    const dy = state.y - nearestY;
    if (dx * dx + dy * dy < (RUNNER_R - 1) * (RUNNER_R - 1)) {
      state.phase = "over";
      state.best = Math.max(state.best, score(state));
      return;
    }
  }
}

export const GEOMETRY = { GROUND, RUNNER_X, RUNNER_R };
