// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as engine from "./soundEngine";

let contexts = 0;
let sources: FakeSource[] = [];

class FakeSource {
  buffer: unknown = null;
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
    contexts += 1;
  }
  resume = vi.fn(() => Promise.resolve());
  decodeAudioData = vi.fn(() => Promise.resolve({ duration: 1 }));
  createBufferSource() {
    const s = new FakeSource();
    sources.push(s);
    return s;
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const okFetch = () => vi.fn(() => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }));

beforeEach(() => {
  contexts = 0;
  sources = [];
  window.localStorage.clear();
  Object.defineProperty(window, "AudioContext", { value: FakeCtx, configurable: true, writable: true });
  vi.stubGlobal("fetch", okFetch());
  engine.resetForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("recorded clips (insert and eject)", () => {
  it("fetches and plays nothing before init()", async () => {
    engine.playOpen();
    engine.playEject();
    await flush();
    expect(contexts).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    expect(sources).toHaveLength(0);
  });

  it("plays the insert clip once after init, and the eject clip once", async () => {
    engine.init();
    engine.playOpen();
    await flush();
    expect(sources).toHaveLength(1);
    expect(sources[0].start).toHaveBeenCalledTimes(1);
    engine.playEject();
    await flush();
    expect(sources).toHaveLength(2);
  });

  it("plays nothing while muted, and muting stops a clip that is playing", async () => {
    engine.init();
    engine.setMuted(true);
    engine.playOpen();
    engine.playEject();
    await flush();
    expect(sources).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();

    engine.setMuted(false);
    engine.playEject();
    await flush();
    engine.setMuted(true);
    expect(sources[0].stop).toHaveBeenCalled();
  });

  it("does not start a clip that finishes loading after mute or unmount", async () => {
    engine.init();
    engine.playOpen();
    engine.setMuted(true);
    await flush();
    expect(sources).toHaveLength(0);
    engine.setMuted(false);
    engine.playEject();
    engine.stopSounds();
    await flush();
    expect(sources).toHaveLength(0);
  });

  it("fails silently when the file cannot be loaded or decoded", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    engine.init();
    expect(() => engine.playEject()).not.toThrow();
    await flush();
    vi.stubGlobal("fetch", okFetch());
    class BadDecode extends FakeCtx {
      decodeAudioData = vi.fn(() => Promise.reject(new Error("bad")));
    }
    Object.defineProperty(window, "AudioContext", { value: BadDecode, configurable: true, writable: true });
    engine.resetForTests();
    engine.init();
    expect(() => engine.playOpen()).not.toThrow();
    await flush();
    expect(sources).toHaveLength(0);
  });

  it("switches back: the synthesized clunk is still exported", () => {
    expect(typeof engine.playOpenSynth).toBe("function");
    expect(engine.OPEN_SOUND).toBe("file");
  });
});
