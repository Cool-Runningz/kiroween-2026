// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import MuteToggle from "../components/MuteToggle";
import { useStore } from "../store";
import * as engine from "./soundEngine";
import { startSound } from "./startSound";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

class FakeOsc {
  type = "";
  frequency = { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
  onended: (() => void) | null = null;
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}
let oscs: FakeOsc[] = [];
let contexts = 0;

class FakeAudioContext {
  currentTime = 0;
  state = "running";
  destination = {};
  constructor() {
    contexts += 1;
  }
  resume = vi.fn(() => Promise.resolve());
  createOscillator() {
    const o = new FakeOsc();
    oscs.push(o);
    return o;
  }
  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    };
  }
}

beforeEach(() => {
  oscs = [];
  contexts = 0;
  window.localStorage.clear();
  vi.stubGlobal("AudioContext", FakeAudioContext);
  Object.defineProperty(window, "AudioContext", { value: FakeAudioContext, configurable: true, writable: true });
  engine.resetForTests();
  useStore.setState({ muted: false });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MuteToggle", () => {
  it("states the current state, toggles the engine at once and stops playing sound", async () => {
    const user = userEvent.setup();
    const { container } = render(<MuteToggle />);
    engine.init();
    engine.playSaveSuccess();
    const playing = [...oscs];
    expect(playing.length).toBeGreaterThan(0);

    const button = screen.getByRole("button", { name: "Mute sounds" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await user.click(button);

    expect(screen.getByRole("button", { name: "Mute sounds" }).getAttribute("aria-pressed")).toBe("true");
    expect(engine.isMuted()).toBe(true);
    playing.forEach((o) => expect(o.stop).toHaveBeenCalled());
    const n = oscs.length;
    engine.playOpen();
    expect(oscs.length).toBe(n);
    expect(window.localStorage.getItem(engine.MUTE_STORAGE_KEY)).toBe("true");

    await user.click(screen.getByRole("button", { name: "Mute sounds" }));
    expect(engine.isMuted()).toBe(false);
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
  });
});

describe("startSound (sleeve gesture)", () => {
  it("creates no context before the gesture, then starts the open sound (a recorded clip, not a tone)", () => {
    engine.playOpen();
    expect(contexts).toBe(0);
    expect(oscs.length).toBe(0);
    startSound({ choice: "open", playSounds: true });
    expect(contexts).toBe(1);
    expect(oscs.length).toBe(0); // the clip loads asynchronously; the synth clunk is playOpenSynth
    engine.playOpenSynth();
    expect(oscs.length).toBeGreaterThan(0);
  });

  it("stays muted and persists the choice when Play sounds is cleared", () => {
    startSound({ choice: "open", playSounds: false });
    expect(engine.isMuted()).toBe(true);
    expect(useStore.getState().muted).toBe(true);
    expect(window.localStorage.getItem(engine.MUTE_STORAGE_KEY)).toBe("true");
    expect(oscs.length).toBe(0);
  });

  it("skip starts the engine without the open cue", () => {
    startSound({ choice: "skip", playSounds: true });
    expect(contexts).toBe(1);
    expect(oscs.length).toBe(0);
    engine.playSaveSuccess();
    expect(oscs.length).toBeGreaterThan(0);
  });
});
