/**
 * Sound engine: four short cues synthesized with the Web Audio API.
 * No audio files, no network, no dependency. Every public function is safe to
 * call anywhere: failures are swallowed and never reach UI code.
 */

export const MUTE_STORAGE_KEY = "floppygram:muted";

type Ctx = AudioContext;

let ctx: Ctx | null = null;
let muted = readStoredMuted();
const active = new Set<OscillatorNode>();

/** The persisted Mute_Preference. A harmless boolean; false when unreadable. */
export function readStoredMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function isMuted(): boolean {
  return muted;
}

/** Updates and persists the preference, and silences anything playing right now. */
export function setMuted(next: boolean): void {
  muted = next;
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, String(next));
  } catch {
    /* storage unavailable: keep the in-memory value */
  }
  if (next) stopAll();
}

/** Creates the AudioContext. Call only from a user gesture ("Open it" / "Skip the intro"). */
export function init(): void {
  try {
    if (!ctx) {
      const Ctor: typeof AudioContext | undefined =
        typeof window !== "undefined" ? window.AudioContext : undefined;
      if (!Ctor) return;
      ctx = new Ctor();
    }
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  } catch {
    ctx = null;
  }
}

function stopAll(): void {
  for (const osc of active) {
    try {
      osc.stop();
    } catch {
      /* already stopped */
    }
  }
  active.clear();
}

interface Tone {
  /** Start offset in seconds. */
  at: number;
  /** Duration in seconds. */
  dur: number;
  freq: number;
  /** Optional end frequency for a glide. */
  freqEnd?: number;
  type?: OscillatorType;
  gain?: number;
}

function play(tones: Tone[]): void {
  try {
    if (muted || !ctx) return;
    const c = ctx;
    const t0 = c.currentTime;
    for (const t of tones) {
      const osc = c.createOscillator();
      const g = c.createGain();
      const peak = t.gain ?? 0.08;
      const start = t0 + t.at;
      const end = start + t.dur;
      osc.type = t.type ?? "sine";
      osc.frequency.setValueAtTime(t.freq, start);
      if (t.freqEnd) osc.frequency.linearRampToValueAtTime(t.freqEnd, end);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(peak, start + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(g);
      g.connect(c.destination);
      active.add(osc);
      osc.onended = () => active.delete(osc);
      osc.start(start);
      osc.stop(end + 0.02);
    }
  } catch {
    /* silent by design */
  }
}

/** Disk opened: a soft low clunk. */
export function playOpen(): void {
  play([
    { at: 0, dur: 0.12, freq: 140, freqEnd: 60, type: "triangle", gain: 0.15 },
    { at: 0.09, dur: 0.06, freq: 900, type: "square", gain: 0.03 },
  ]);
}

/** Disk being read: a short drive whirr with a few ticks. */
export function playReading(): void {
  play([
    { at: 0, dur: 0.5, freq: 90, freqEnd: 150, type: "sawtooth", gain: 0.04 },
    { at: 0.1, dur: 0.03, freq: 1200, type: "square", gain: 0.025 },
    { at: 0.25, dur: 0.03, freq: 1000, type: "square", gain: 0.025 },
    { at: 0.4, dur: 0.03, freq: 1300, type: "square", gain: 0.025 },
  ]);
}

/** A photo upload finished: two quick rising notes. */
export function playUploadComplete(): void {
  play([
    { at: 0, dur: 0.09, freq: 660 },
    { at: 0.09, dur: 0.12, freq: 880 },
  ]);
}

/** Save succeeded: a short, friendly three-note beep. */
export function playSaveSuccess(): void {
  play([
    { at: 0, dur: 0.09, freq: 523 },
    { at: 0.09, dur: 0.09, freq: 659 },
    { at: 0.18, dur: 0.16, freq: 784 },
  ]);
}

/** Test hook: forget the context and reload the stored preference. */
export function resetForTests(): void {
  stopAll();
  ctx = null;
  muted = readStoredMuted();
}
