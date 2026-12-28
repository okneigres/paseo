import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { AudioCaptureStartError, type AudioCaptureStartFailure } from "@/audio";
import { outputMute as defaultOutputMute } from "@/audio/output-mute";
import type { DictationAudioSourceConfig, DictationAudioSourceController } from "@/dictation";
import { createDictationAudioSource } from "@/dictation/audio-source";
import type { DictationAudioSourceStopOptions } from "@/dictation/audio-source.types";
import { i18n } from "@/i18n/i18next";
import { encodePcm16Wav } from "@/utils/pcm16-wav";

const DURATION_TICK_MS = 1000;

function toError(error: unknown): Error {
  if (error instanceof Error) {
    return error;
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return new Error(error);
  }
  return new Error(i18n.t("common.errors.unexpectedDictationError"));
}

interface DictationCaptureSource {
  start: () => Promise<void>;
  stop: (options?: DictationAudioSourceStopOptions) => Promise<void>;
  volume: number;
}

function useDictationCaptureSource(config: DictationAudioSourceConfig): DictationCaptureSource {
  const [volume, setVolume] = useState(0);
  const configRef = useRef(config);
  useLayoutEffect(() => {
    configRef.current = config;
  });

  const controllerRef = useRef<DictationAudioSourceController | null>(null);
  const getController = useCallback((): DictationAudioSourceController => {
    controllerRef.current ??= createDictationAudioSource({
      onPcmSegment: (pcm16) => configRef.current.onPcmSegment(pcm16),
      onVolumeChange: (nextVolume) => {
        setVolume(nextVolume);
        configRef.current.onVolumeChange?.(nextVolume);
      },
      onPausedChange: (nextPaused) => configRef.current.onPausedChange?.(nextPaused),
      onError: (error) => configRef.current.onError?.(error),
      onInterruption: () => configRef.current.onInterruption?.(),
      onCaptureLive: () => configRef.current.onCaptureLive?.(),
    });
    return controllerRef.current;
  }, []);

  useEffect(
    () => () => {
      const controller = controllerRef.current;
      controllerRef.current = null;
      void controller?.destroy().catch((err) => {
        configRef.current.onError?.(toError(err));
      });
    },
    [],
  );

  const start = useCallback(async () => {
    await getController().start();
  }, [getController]);
  const stop = useCallback(async (options?: DictationAudioSourceStopOptions) => {
    await controllerRef.current?.stop(options);
  }, []);

  return { start, stop, volume };
}

export type DictationRecordingStatus = "idle" | "recording" | "failed";

export interface DictationRecording {
  bytes: Uint8Array;
  durationMs: number;
}

export interface UseDictationRecordingOptions {
  /** What is being dictated to. Changing it abandons the recording in flight. */
  targetKey?: string;
  /** Silence assistant output while the microphone is capturing. */
  muteAudioWhileDictating?: boolean;
  onError?: (error: Error) => void;
}

export interface UseDictationRecordingResult {
  isRecording: boolean;
  isRecordingActive: () => boolean;
  volume: number;
  duration: number;
  error: string | null;
  /** Why capture could not start, so the composer can name the cause instead of a generic error. */
  startError: AudioCaptureStartFailure | null;
  clearStartError: () => void;
  status: DictationRecordingStatus;
  start: () => Promise<void>;
  cancel: () => Promise<void>;
  confirm: () => Promise<DictationRecording | null>;
}

/** The audio source emits mono 16-bit PCM at this rate, so the WAV header must match. */
const DICTATION_SAMPLE_RATE = 16000;

/** Segments arrive as little-endian 16-bit PCM bytes. */
function decodePcm16Segment(bytes: Uint8Array): Int16Array {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const samples = new Int16Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i += 1) {
    samples[i] = view.getInt16(i * 2, true);
  }
  return samples;
}

/**
 * Records the microphone and hands back a WAV file when the user confirms.
 *
 * Unlike `useDictation`, nothing is streamed to the daemon: the capture stays
 * in memory until `confirm()` encodes it as a 16 kHz mono WAV.
 */
export function useDictationRecording(
  options: UseDictationRecordingOptions = {},
): UseDictationRecordingResult {
  const { targetKey, muteAudioWhileDictating = false, onError } = options;
  const muteAudioWhileDictatingRef = useRef(muteAudioWhileDictating);
  muteAudioWhileDictatingRef.current = muteAudioWhileDictating;
  const [isRecording, setIsRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [startError, setStartError] = useState<AudioCaptureStartFailure | null>(null);
  const [status, setStatus] = useState<DictationRecordingStatus>("idle");

  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const isRecordingRef = useRef(isRecording);
  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);
  const isRecordingActive = useCallback(() => isRecordingRef.current, []);

  const segmentsRef = useRef<Int16Array[]>([]);
  const durationIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const actionGateRef = useRef(false);
  // A stop, cancel or target change invalidates an in-flight start or confirm.
  const generationRef = useRef(0);

  const stopDurationTracking = useCallback(() => {
    if (durationIntervalRef.current) {
      clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }
  }, []);

  const startDurationTracking = useCallback(() => {
    if (durationIntervalRef.current) {
      return;
    }
    durationIntervalRef.current = setInterval(() => {
      setDuration((prev) => prev + 1);
    }, DURATION_TICK_MS);
  }, []);

  const clearSegments = useCallback(() => {
    segmentsRef.current = [];
  }, []);

  const stopRecording = useCallback(() => {
    stopDurationTracking();
    isRecordingRef.current = false;
    setIsRecording(false);
  }, [stopDurationTracking]);

  const finishFailedRecording = useCallback(
    (failure: unknown, context: string) => {
      const normalized = toError(failure);
      const hadAudio = segmentsRef.current.length > 0;
      clearSegments();
      stopRecording();
      setStatus(hadAudio ? "failed" : "idle");
      setError(normalized.message);
      onErrorRef.current?.(normalized);
      console.error(`[useDictationRecording] ${context}`, normalized);
    },
    [clearSegments, stopRecording],
  );

  const audio = useDictationCaptureSource({
    onPcmSegment: (segment) => {
      const samples = decodePcm16Segment(segment);
      if (samples.length === 0) {
        return;
      }
      segmentsRef.current.push(samples);
    },
    onError: (err) => {
      onErrorRef.current?.(err);
    },
    onInterruption: () => {
      finishFailedRecording(
        new Error("Dictation was interrupted by another audio source."),
        "Recording interrupted",
      );
    },
    onCaptureLive: () => {
      if (!muteAudioWhileDictatingRef.current || !defaultOutputMute.isSupported) {
        return undefined;
      }
      const lease = defaultOutputMute.acquire();
      return () => lease.release();
    },
  });
  const startAudio = audio.start;
  const stopAudio = audio.stop;

  const start = useCallback(async () => {
    if (actionGateRef.current || isRecordingRef.current) {
      return;
    }
    actionGateRef.current = true;
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    clearSegments();
    setError(null);
    setStartError(null);
    setDuration(0);
    setStatus("recording");

    try {
      await startAudio();
      if (generationRef.current !== generation) {
        await stopAudio({ discard: true }).catch(() => undefined);
        return;
      }
      isRecordingRef.current = true;
      setIsRecording(true);
      startDurationTracking();
    } catch (err) {
      await stopAudio({ discard: true }).catch(() => undefined);
      if (generationRef.current !== generation) {
        return;
      }
      stopRecording();
      setStatus("idle");
      setStartError(err instanceof AudioCaptureStartError ? err.reason : "startFailed");
      const normalized = toError(err);
      setError(normalized.message);
      onErrorRef.current?.(normalized);
      console.error("[useDictationRecording] Failed to start recording", normalized);
    } finally {
      actionGateRef.current = false;
    }
  }, [clearSegments, startAudio, startDurationTracking, stopAudio, stopRecording]);

  const clearStartError = useCallback(() => {
    setStartError(null);
  }, []);

  const cancel = useCallback(async () => {
    generationRef.current += 1;
    clearSegments();
    stopRecording();
    setDuration(0);
    setError(null);
    setStatus("idle");
    try {
      await stopAudio({ discard: true });
    } catch (err) {
      const normalized = toError(err);
      setError(normalized.message);
      onErrorRef.current?.(normalized);
      console.error("[useDictationRecording] Failed to stop recording", normalized);
    }
  }, [clearSegments, stopAudio, stopRecording]);

  const confirm = useCallback(async (): Promise<DictationRecording | null> => {
    const generation = generationRef.current;
    stopDurationTracking();
    try {
      // `stop()` flushes the trailing PCM segment, so read the buffer afterwards.
      await stopAudio();
    } catch (err) {
      if (generationRef.current === generation) {
        finishFailedRecording(err, "Failed to stop recording");
      }
      return null;
    } finally {
      isRecordingRef.current = false;
      setIsRecording(false);
    }
    if (generationRef.current !== generation) {
      return null;
    }

    const segments = segmentsRef.current;
    if (segments.length === 0) {
      clearSegments();
      setDuration(0);
      setStatus("idle");
      return null;
    }

    const sampleCount = segments.reduce((total, segment) => total + segment.length, 0);
    const samples = new Int16Array(sampleCount);
    let offset = 0;
    for (const segment of segments) {
      samples.set(segment, offset);
      offset += segment.length;
    }
    clearSegments();
    setDuration(0);
    setStatus("idle");

    return {
      bytes: encodePcm16Wav({ sampleRate: DICTATION_SAMPLE_RATE, samples }),
      durationMs: Math.round((samples.length / DICTATION_SAMPLE_RATE) * 1000),
    };
  }, [clearSegments, finishFailedRecording, stopAudio, stopDurationTracking]);

  // A recording belongs to the conversation it was started in, so a target change drops it.
  const previousTargetKeyRef = useRef(targetKey);
  useLayoutEffect(() => {
    if (previousTargetKeyRef.current === targetKey) {
      return;
    }
    previousTargetKeyRef.current = targetKey;
    void cancel();
  }, [cancel, targetKey]);

  return {
    isRecording,
    isRecordingActive,
    volume: audio.volume,
    duration,
    error,
    startError,
    clearStartError,
    status,
    start,
    cancel,
    confirm,
  };
}
