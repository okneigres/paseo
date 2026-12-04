import { describe, expect, it } from "vitest";
import { createGame, press, score, step } from "./engine";

describe("wait game engine", () => {
  it("starts on the first press, scores with distance and crashes into an obstacle on the ground", () => {
    const state = createGame(0);
    step(state, 0.016, () => 0.5);
    expect(state.distance).toBe(0);
    press(state);
    expect(state.phase).toBe("running");
    for (let i = 0; i < 2000 && state.phase === "running"; i += 1) step(state, 0.016, () => 0.5);
    expect(state.phase).toBe("over");
    expect(score(state)).toBeGreaterThan(0);
    expect(state.best).toBe(score(state));
  });

  it("restarts after a crash and keeps the best score", () => {
    const state = createGame(0);
    press(state);
    for (let i = 0; i < 2000 && state.phase === "running"; i += 1) step(state, 0.016, () => 0.5);
    const best = state.best;
    press(state);
    expect(state.phase).toBe("running");
    expect(score(state)).toBe(0);
    expect(state.best).toBe(best);
  });
});
