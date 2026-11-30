import { useState } from "react";
import { ApiError } from "../api/client";
import {
  createDisk,
  deleteDisk,
  getDisk,
  listDisks,
  saveDisk,
  updateDisk,
  type DiskMetadataInput,
} from "../api/disks";
import FilesDevSection from "./FilesDevSection";

// Mirrors backend/src/lib/diskOptions.ts. Dev tool only; kept local so the
// frontend does not import backend source.
const COLORS = [
  "classic-gray",
  "sunset-orange",
  "midnight-purple",
  "mint-green",
  "cherry-red",
  "ocean-blue",
  "ghost-white",
  "pumpkin",
];
const LABEL_STYLES = ["handwritten", "typewriter", "label-maker", "neon"];

function shortId(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}

/**
 * Plain dev-only page for exercising the disk endpoints in a browser.
 * The management token lives in component state only: never persisted,
 * never placed in a URL, never logged.
 */
export default function DisksDevTestPage() {
  const [token, setToken] = useState("");
  const [name, setName] = useState("My test disk");
  const [creatorLabel, setCreatorLabel] = useState("Me");
  const [colors, setColors] = useState<string[]>([COLORS[0]]);
  const [labelStyle, setLabelStyle] = useState(LABEL_STYLES[0]);
  const [diskId, setDiskId] = useState("");
  const [expectedGeneration, setExpectedGeneration] = useState("0");
  const [output, setOutput] = useState("No request yet.");
  const [announcement, setAnnouncement] = useState("");

  const input = (): DiskMetadataInput => ({ name, creatorLabel, colors, labelStyle });

  // Clear first, then set on the next tick, so a repeated identical message
  // (for example two "Listed 0 disks") is still announced.
  function announce(message: string) {
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(message), 50);
  }

  function toggleColor(color: string) {
    setColors((current) =>
      current.includes(color) ? current.filter((c) => c !== color) : [...current, color],
    );
  }

  async function run<T>(
    label: string,
    successStatus: number,
    call: () => Promise<T>,
    summarize: (result: T) => string,
    onResult?: (result: T) => void,
  ) {
    try {
      const result = await call();
      onResult?.(result);
      // The token is shown in the field when issued, but is kept out of the output.
      const shown =
        typeof result === "object" && result !== null && "managementToken" in result
          ? { ...result, managementToken: "[stored in token field]" }
          : result;
      setOutput(`Status: ${successStatus}\n${JSON.stringify(shown, null, 2)}`);
      announce(`${summarize(result)} — ${successStatus}`);
    } catch (error) {
      if (error instanceof ApiError) {
        setOutput(`Status: ${error.status}\nCode: ${error.code}\nMessage: ${error.message}`);
        announce(`${label} failed: ${error.code} — ${error.status}`);
      } else {
        setOutput("Request failed before a response was received (network or CORS error).");
        announce(`${label} failed: network error`);
      }
    }
  }

  const handleCreate = () =>
    run(
      "Create",
      201,
      () => createDisk(input(), token || undefined),
      (d) => `Created disk ${shortId(d.diskId)}`,
      (d) => {
        if (d.managementToken) setToken(d.managementToken);
        setDiskId(d.diskId);
        setExpectedGeneration(String(d.publishedGeneration));
      },
    );

  const handleList = () =>
    run("List", 200, () => listDisks(token), (r) => `Listed ${r.disks.length} disks`);

  const handleGet = () =>
    run(
      "Get",
      200,
      () => getDisk(diskId, token),
      (d) => `Got disk ${shortId(d.diskId)}`,
      (d) => setExpectedGeneration(String(d.publishedGeneration)),
    );

  const handleUpdate = () =>
    run("Update", 200, () => updateDisk(diskId, input(), token), (d) => `Updated disk ${shortId(d.diskId)}`);

  const handleSave = () =>
    run(
      "Save",
      200,
      () => saveDisk(diskId, Number(expectedGeneration), token),
      (d) => `Saved disk ${shortId(d.diskId)}`,
      (d) => setExpectedGeneration(String(d.publishedGeneration)),
    );

  // Delete sweeps files first; while another operation holds the disk the backend answers
  // OPERATION_IN_PROGRESS with Retry-After. Repeat the request after that delay.
  async function handleDelete() {
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      try {
        const result = await deleteDisk(diskId, token);
        setOutput(`Status: 200\n${JSON.stringify(result, null, 2)}`);
        announce(`Deleted disk ${shortId(result.diskId)} — 200`);
        return;
      } catch (error) {
        if (error instanceof ApiError && error.code === "OPERATION_IN_PROGRESS" && attempt < 10) {
          const seconds = error.retryAfterSeconds ?? 1;
          setOutput(`Status: ${error.status}\nCode: ${error.code}\nRetrying in ${seconds}s (attempt ${attempt})`);
          announce(`Delete in progress; retrying in ${seconds} seconds`);
          await new Promise((resolve) => window.setTimeout(resolve, seconds * 1000));
          continue;
        }
        if (error instanceof ApiError) {
          setOutput(`Status: ${error.status}\nCode: ${error.code}\nMessage: ${error.message}`);
          announce(`Delete failed: ${error.code} — ${error.status}`);
        } else {
          setOutput("Request failed before a response was received (network or CORS error).");
          announce("Delete failed: network error");
        }
        return;
      }
    }
  }

  return (
    <section aria-labelledby="dev-test-heading">
      <p role="note">
        <strong>Development tool — not part of the product</strong>
      </p>
      <h2 id="dev-test-heading">Disks API test page</h2>

      <div>
        <label htmlFor="dev-token">Management token</label>{" "}
        <input
          id="dev-token"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </div>

      <fieldset>
        <legend>Disk metadata (create and update)</legend>
        <div>
          <label htmlFor="dev-name">Name</label>{" "}
          <input id="dev-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="dev-creator">Creator label</label>{" "}
          <input
            id="dev-creator"
            type="text"
            value={creatorLabel}
            onChange={(e) => setCreatorLabel(e.target.value)}
          />
        </div>
        <fieldset>
          <legend>Colors</legend>
          {COLORS.map((color) => (
            <label key={color} style={{ marginRight: "1em" }}>
              <input
                type="checkbox"
                checked={colors.includes(color)}
                onChange={() => toggleColor(color)}
              />{" "}
              {color}
            </label>
          ))}
        </fieldset>
        <div>
          <label htmlFor="dev-label-style">Label style</label>{" "}
          <select
            id="dev-label-style"
            value={labelStyle}
            onChange={(e) => setLabelStyle(e.target.value)}
          >
            {LABEL_STYLES.map((style) => (
              <option key={style} value={style}>
                {style}
              </option>
            ))}
          </select>
        </div>
        <button type="button" onClick={handleCreate}>
          Create disk
        </button>
      </fieldset>

      <fieldset>
        <legend>Existing disk</legend>
        <div>
          <label htmlFor="dev-disk-id">Disk ID</label>{" "}
          <input
            id="dev-disk-id"
            type="text"
            value={diskId}
            onChange={(e) => setDiskId(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="dev-expected-generation">Expected generation</label>{" "}
          <input
            id="dev-expected-generation"
            type="number"
            min={0}
            step={1}
            value={expectedGeneration}
            onChange={(e) => setExpectedGeneration(e.target.value)}
          />
        </div>
        <button type="button" onClick={handleList}>
          List disks
        </button>{" "}
        <button type="button" onClick={handleGet}>
          Get disk
        </button>{" "}
        <button type="button" onClick={handleUpdate}>
          Update disk
        </button>{" "}
        <button type="button" onClick={handleSave}>
          Save disk
        </button>{" "}
        <button type="button" onClick={handleDelete}>
          Delete disk
        </button>
      </fieldset>

      <FilesDevSection diskId={diskId} token={token} />

      <h3 id="dev-output-heading">Latest response</h3>
      {/* A named, focusable region so screen readers announce its name and
          keyboard users can scroll long responses. */}
      <div role="region" aria-labelledby="dev-output-heading" tabIndex={0}>
        <pre>{output}</pre>
      </div>

      <div aria-live="polite" role="status">
        {announcement}
      </div>
    </section>
  );
}
