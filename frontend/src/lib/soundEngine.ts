/**
 * Sound engine: short cues synthesized with the Web Audio API, plus two recorded clips
 * (disk inserted, disk ejected) that play through the same AudioContext.
 * No dependency. Every public function is safe to call anywhere: failures are swallowed
 * and never reach UI code.
 */

import insertingDiscUrl from "../assets/sounds/inserting-disc.mp3";
import ejectingDiscUrl from "../assets/sounds/ejecting-disc.mp3";

/**
 * Which sound "Open it" plays. One-line switch: set to "synth" to go back to the
 * original synthesized clunk (`playOpenSynth`), or leave "file" for inserting-disc.mp3.
 */
export const OPEN_SOUND: "file" | "synth" = "file";

export const MUTE_STORAGE_KEY = "floppygram:muted";

type Ctx = AudioContext;

let ctx: Ctx | null = null;
let muted = readStoredMuted();
const active = new Set<OscillatorNode>();
const activeClips = new Set<AudioBufferSourceNode>();
const clipCache = new Map<string, Promise<AudioBuffer | null>>();
/** Bumped by stopAll so a clip that finishes decoding after a stop never starts. */
let epoch = 0;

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
  epoch += 1;
  for (const src of activeClips) {
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
  }
  activeClips.clear();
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

/** Stops every sound that is playing or still loading (used when the recipient flow unmounts). */
export function stopSounds(): void {
  stopAll();
}

/**
 * Plays a recorded clip. Needs the context that init() creates after the user's click, so
 * nothing is fetched or played before it. Fails silently on any load or decode error.
 */
function playClip(url: string): void {
  try {
    if (muted || !ctx) return;
    const c = ctx;
    const myEpoch = epoch;
    let buffer = clipCache.get(url);
    if (!buffer) {
      buffer = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("load"))))
        .then((bytes) => c.decodeAudioData(bytes))
        .catch(() => {
          clipCache.delete(url);
          return null;
        });
      clipCache.set(url, buffer);
    }
    void buffer.then((buf) => {
      try {
        if (!buf || muted || ctx !== c || epoch !== myEpoch) return;
        const src = c.createBufferSource();
        src.buffer = buf;
        src.connect(c.destination);
        activeClips.add(src);
        src.onended = () => activeClips.delete(src);
        src.start();
      } catch {
        /* silent by design */
      }
    });
  } catch {
    /* silent by design */
  }
}

/** Disk opened: the recorded insert sound, or the synthesized clunk (see OPEN_SOUND). */
export function playOpen(): void {
  if (OPEN_SOUND === "file") playClip(insertingDiscUrl);
  else playOpenSynth();
}

/** Disk ejected from the desk: the recorded eject sound. */
export function playEject(): void {
  playClip(ejectingDiscUrl);
}

/** The original synthesized open tone: a soft low clunk. Kept so OPEN_SOUND can switch back. */
export function playOpenSynth(): void {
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
  clipCache.clear();
  ctx = null;
  muted = readStoredMuted();
}
