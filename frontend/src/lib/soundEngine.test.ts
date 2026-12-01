// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as engine from "./soundEngine";

let created: FakeOsc[] = [];
let ctxCount = 0;

class FakeParam {
  setValueAtTime = vi.fn();
  linearRampToValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}
class FakeOsc {
  type = "sine";
  frequency = new FakeParam();
  onended: (() => void) | null = null;
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}
class FakeCtx {
  currentTime = 0;
  state = "running";
  destination = {};
  constructor() {
    ctxCount++;
  }
  createOscillator() {
    const o = new FakeOsc();
    created.push(o);
    return o;
  }
  createGain() {
    return { gain: new FakeParam(), connect: vi.fn() };
  }
  resume = vi.fn(() => Promise.resolve());
}

beforeEach(() => {
  created = [];
  ctxCount = 0;
  window.localStorage.clear();
  vi.stubGlobal("AudioContext", FakeCtx);
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeCtx;
  engine.resetForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as { AudioContext?: unknown }).AudioContext;
});

describe("soundEngine", () => {
  it("makes no sound and creates no context before init()", () => {
    engine.playOpen();
    expect(created).toHaveLength(0);
    expect(ctxCount).toBe(0);
  });

  it("creates the context once on init and plays all four synthesized cues", () => {
    engine.init();
    engine.init();
    expect(ctxCount).toBe(1);
    for (const f of [engine.playOpenSynth, engine.playReading, engine.playUploadComplete, engine.playSaveSuccess]) {
      const before = created.length;
      f();
      expect(created.length).toBeGreaterThan(before);
    }
  });

  it("plays nothing while muted, and muting stops sounds that are playing", () => {
    engine.init();
    engine.playSaveSuccess();
    const playing = [...created];
    engine.setMuted(true);
    playing.forEach((o) => expect(o.stop).toHaveBeenCalledTimes(2));
    const n = created.length;
    engine.playOpen();
    expect(created.length).toBe(n);
  });

  it("persists the mute boolean and applies it on load", () => {
    engine.setMuted(true);
    expect(window.localStorage.getItem(engine.MUTE_STORAGE_KEY)).toBe("true");
    engine.resetForTests();
    expect(engine.isMuted()).toBe(true);
    engine.setMuted(false);
    expect(engine.readStoredMuted()).toBe(false);
  });

  it("is safe without AudioContext", () => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    vi.unstubAllGlobals();
    expect(() => {
      engine.init();
      engine.playOpen();
      engine.playReading();
    }).not.toThrow();
  });

  it("swallows errors thrown by the audio API", () => {
    class Bad extends FakeCtx {
      createOscillator(): FakeOsc {
        throw new Error("boom");
      }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = Bad;
    engine.init();
    expect(() => engine.playUploadComplete()).not.toThrow();
  });
});
