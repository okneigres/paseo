import { describe, expect, it, vi } from "vitest";
import pino from "pino";

import { SherpaParakeetRealtimeTranscriptionSession } from "./sherpa-parakeet-realtime-session.js";
import { SHERPA_ONNX_MODEL_CATALOG } from "./model-catalog.js";
import { SherpaOfflineRecognizerEngine } from "./sherpa-offline-recognizer.js";

const SAMPLE_RATE = 16000;

// An engine that answers "read N seconds" for whatever it is given, and records each read.
function createFakeEngine() {
  const reads: number[] = [];
  let lastSeconds = 0;
  const engine = {
    sampleRate: SAMPLE_RATE,
    createStream: () => ({ free() {} }),
    acceptWaveform: (_stream: unknown, _rate: number, samples: Float32Array) => {
      lastSeconds = samples.length / SAMPLE_RATE;
    },
    recognizer: {
      decode: () => {
        reads.push(lastSeconds);
      },
      getResult: () => ({ text: `read ${Math.round(lastSeconds)}s` }),
    },
  } as unknown as SherpaOfflineRecognizerEngine;
  return { engine, reads };
}

function loud(seconds: number): Buffer {
  const samples = new Int16Array(seconds * SAMPLE_RATE);
  for (let i = 0; i < samples.length; i += 1) samples[i] = i % 2 === 0 ? 5000 : -5000;
  return Buffer.from(samples.buffer);
}

async function settle() {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

describe("realtime transcription session", () => {
  it("never reads more than the limit at once, however long the speech is", async () => {
    const { engine, reads } = createFakeEngine();
    const session = new SherpaParakeetRealtimeTranscriptionSession({
      engine,
      minDecodeIntervalMs: 60_000,
    });
    const finals: string[] = [];
    session.on("transcript", (event: { transcript: string; isFinal: boolean }) => {
      if (event.isFinal) finals.push(event.transcript);
    });
    await session.connect();

    for (let i = 0; i < 4; i += 1) {
      session.appendPcm16(loud(30));
      await settle();
    }
    session.commit();
    await settle();

    expect(finals).toHaveLength(1);
    expect(reads.length).toBeGreaterThanOrEqual(5);
    for (const seconds of reads) {
      expect(seconds).toBeLessThanOrEqual(25.5);
    }
    // 120 s of speech came back as the pieces, in order, with nothing missing.
    const covered = finals[0]
      .split(" read ")
      .join("|")
      .match(/\d+/g)
      ?.reduce((sum, value) => sum + Number(value), 0);
    expect(covered).toBeGreaterThanOrEqual(115);
    expect(covered).toBeLessThanOrEqual(125);
  });

  it("answers a short utterance with a read of just that audio", async () => {
    const { engine, reads } = createFakeEngine();
    const session = new SherpaParakeetRealtimeTranscriptionSession({
      engine,
      minDecodeIntervalMs: 60_000,
    });
    const finals: string[] = [];
    session.on("transcript", (event: { transcript: string; isFinal: boolean }) => {
      if (event.isFinal) finals.push(event.transcript);
    });
    await session.connect();

    session.appendPcm16(loud(5));
    session.commit();
    await settle();

    expect(finals).toEqual(["read 5s"]);
    // A first look while speaking, then the final; both are of the same five seconds.
    expect(reads.every((seconds) => seconds === 5)).toBe(true);
  });
});

function pcm16(value: number): Buffer {
  const samples = new Int16Array([value]);
  return Buffer.from(samples.buffer);
}

function createEngine(onDecode = () => {}): SherpaOfflineRecognizerEngine {
  class OfflineRecognizer {
    createStream() {
      return {
        samples: new Float32Array(0) as Float32Array,
        acceptWaveform({ samples }: { samples: Float32Array }) {
          this.samples = samples;
        },
      };
    }
    decode = onDecode;
    getResult(stream: { samples: Float32Array }) {
      return {
        text: Math.abs(stream.samples[0] ?? 0) > 0.4 ? "second" : "first",
      };
    }
  }
  return new SherpaOfflineRecognizerEngine(
    {
      modelDir: "models",
      engine: SHERPA_ONNX_MODEL_CATALOG["parakeet-tdt-0.6b-v2-int8"].engine,
      fileExists: () => true,
      loadNative: () => ({ OfflineRecognizer }),
    },
    pino({ level: "silent" }),
  );
}

describe("SherpaParakeetRealtimeTranscriptionSession", () => {
  it("waits a full partial decode interval after a final decode", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      let decodes = 0;
      const session = new SherpaParakeetRealtimeTranscriptionSession({
        engine: createEngine(() => {
          decodes += 1;
        }),
        minDecodeIntervalMs: 350,
      });
      const partial = Promise.withResolvers<void>();
      const final = Promise.withResolvers<void>();
      session.on("transcript", ({ isFinal }) => (isFinal ? final : partial).resolve());
      await session.connect();
      session.appendPcm16(pcm16(24000));
      await partial.promise;
      vi.setSystemTime(Date.now() + 400);
      session.commit();
      await final.promise;
      session.appendPcm16(pcm16(24000));
      expect(decodes).toBe(2);
      vi.setSystemTime(Date.now() + 349);
      session.appendPcm16(pcm16(24000));
      expect(decodes).toBe(2);
      vi.setSystemTime(Date.now() + 1);
      session.appendPcm16(pcm16(24000));
      expect(decodes).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards a partial decode that finishes after commit", async () => {
    const session = new SherpaParakeetRealtimeTranscriptionSession({
      engine: createEngine(),
      minDecodeIntervalMs: 0,
    });
    const finals: boolean[] = [];
    session.on("transcript", ({ isFinal }) => finals.push(isFinal));
    await session.connect();
    session.appendPcm16(pcm16(24000));
    session.commit();
    await expect.poll(() => finals.includes(true), { timeout: 10_000 }).toBe(true);
    expect(finals).toEqual([true]);
  });

  it("keeps audio appended after commit for the next segment", async () => {
    const session = new SherpaParakeetRealtimeTranscriptionSession({
      engine: createEngine(),
      minDecodeIntervalMs: Number.MAX_SAFE_INTEGER,
    });
    const transcripts: Array<{ transcript: string; isFinal: boolean }> = [];
    const isFinalTranscript = (event: { isFinal: boolean }) => event.isFinal;
    session.on("transcript", ({ transcript, isFinal }) =>
      transcripts.push({ transcript, isFinal }),
    );

    await session.connect();
    session.appendPcm16(pcm16(0));
    session.commit();
    session.appendPcm16(pcm16(24000));

    await expect
      .poll(() => transcripts.filter(isFinalTranscript).length, { timeout: 10_000 })
      .toBe(1);

    session.commit();

    await expect
      .poll(() => transcripts.filter(isFinalTranscript).length, { timeout: 10_000 })
      .toBe(2);

    expect(transcripts).toEqual([
      { transcript: "first", isFinal: true },
      { transcript: "second", isFinal: true },
    ]);
  });
});
