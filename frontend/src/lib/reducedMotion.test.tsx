// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import Btn from "../components/Btn";
import DeskActions from "../components/DeskActions";
import Letter from "../components/Letter";
import ModalShell from "../components/ModalShell";
import { DeskPolaroid } from "../components/Polaroid";
import Sleeve from "../components/Sleeve";
import Tag from "../components/Tag";
import UploadRow from "../components/UploadRow";
import Landing from "../screens/Landing";

/** Task 20.1: under `prefers-reduced-motion: reduce`, no animation or transition class stays active. */
beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Class tokens that move or animate without a `motion-safe:` guard. */
function unguarded(root: HTMLElement): string[] {
  const bad: string[] = [];
  root.querySelectorAll("[class]").forEach((el) => {
    for (const t of (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)) {
      if (t.startsWith("motion-safe:")) continue;
      if (
        t === "rise" ||
        t === "blink" ||
        /(^|:)(transition|duration-|ease-|animate-)/.test(t) ||
        /^(group-)?(hover|focus|focus-visible|enabled:hover):.*(translate|scale|rotate)/.test(t)
      ) {
        bad.push(t);
      }
    }
  });
  return bad;
}

const noop = () => {};
const row = {
  fileId: "f1",
  diskId: "d1",
  fileName: "a.jpg",
  sizeBytes: 10,
  status: "uploading" as const,
  progress: 0.5,
  attempts: 0,
  errorCode: null,
  retryAfterMs: null,
};
const disk = { color: "#d8452a", title: "SUMMER_24", subtitle: "for Maya", labelStyle: "typed" as const, edition: "kiro" as const };

function Modal() {
  const [open] = useState(true);
  return open ? (
    <ModalShell labelledBy="t" onClose={noop}>
      <h2 id="t">Title</h2>
      <button>Ok</button>
    </ModalShell>
  ) : null;
}

describe("reduced motion", () => {
  const cases: Array<[string, () => ReactElement]> = [
    ["Landing", () => <Landing />],
    ["Sleeve", () => <Sleeve disk={disk} />],
    ["Btn variants", () => (
      <div>
        {(["primary", "paper", "ghost", "danger"] as const).map((v) => (
          <Btn key={v} variant={v}>x</Btn>
        ))}
      </div>
    )],
    ["Desk objects", () => (
      <ul>
        <DeskPolaroid fileName="a.jpg" onOpen={noop} onRemove={noop} />
        <Letter fileName="n" text="Hello" onOpen={noop} onEdit={noop} onRemove={noop} />
        <Tag label="x" url="https://example.com" onEdit={noop} onRemove={noop} />
      </ul>
    )],
    ["Desk actions", () => <DeskActions kind="note" title="x" onEdit={noop} onRemove={noop} />],
    ["Upload row", () => <ul><UploadRow row={row} onCancel={noop} onRetry={noop} onRemove={noop} /></ul>],
    ["Modal", () => <Modal />],
  ];
  it.each(cases)("%s has no unguarded animation, transition or hover transform", (_n, ui) => {
    render(ui());
    expect(unguarded(document.body)).toEqual([]);
  });
});
