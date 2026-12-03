import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ApiError } from "../api/client";
import { createDisk, getDisk, updateDisk, type DiskMetadataInput, type PublicDisk } from "../api/disks";
import Btn from "../components/Btn";
import Capacity from "../components/Capacity";
import Field from "../components/Field";
import FillStep from "../components/FillStep";
import FirstDiskNotice from "../components/FirstDiskNotice";
import Floppy from "../components/Floppy";
import LeaveDialog from "../components/LeaveDialog";
import { saveStatusText, type DeskSaveState } from "../components/DeskBar";
import LiveRegion from "../components/LiveRegion";
import MuteToggle from "../components/MuteToggle";
import StaleBanner from "../components/StaleBanner";
import Wordmark from "../components/Wordmark";
import RadioGroup, { type RadioOption } from "../components/RadioGroup";
import Screen, { ScreenHeading } from "../components/Screen";
import {
  buildColors,
  COLOR_LABELS,
  CURATED_COLORS,
  CURATED_LABEL_STYLES,
  DEFAULT_COLOR,
  DEFAULT_LABEL_STYLE,
  editionOf,
  labelStyleFromBackend,
  PLASTIC_HEX,
  plasticFromColors,
  toBackendLabelStyle,
  type CuratedColor,
  type CuratedLabelStyle,
} from "../lib/diskOptions";
import { bytesToMb } from "../lib/capacity";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { noteStaleWrite, reloadDisk } from "../lib/staleGuard";
import { subscribeDiskRefreshed } from "../lib/uploadController";
import { pendingCount } from "../lib/uploadMachine";
import { useSaveDisk } from "../lib/useSaveDisk";
import { useUploadLifecycle } from "../lib/useUploadLifecycle";
import { CREATOR_LABEL_MAX, DISK_NAME_MAX, validateCreatorLabel, validateDiskName } from "../lib/validation";
import Link from "../router/Link";
import { navigate } from "../router/navigation";
import { routePaths } from "../router/routes";
import { useLeaveGuard } from "../router/useLeaveGuard";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";

// Disk Editor frame (sBtAkRAJiUC7vLncS5dcQs), Look and Fill steps, with the Mobile Editor frame
// (tC6Gn8FPENL1nKu6RJcDyK) as the base for touch sizes. The Send step is Phase 5. The label line
// is omitted (Open Decision 9), and the Fill list has no reorder controls (Open Decision 6, Option A).

/** Steps shown to the creator. Fill needs a saved disk, so it is unavailable on "New disk". */
const STEPS = ["Look", "Fill"] as const;
type Step = (typeof STEPS)[number];

const STYLE_LABELS: Record<CuratedLabelStyle, string> = {
  plain: "Plain",
  handwritten: "Handwritten",
  typed: "Typed",
};
const COLOR_OPTIONS: RadioOption<CuratedColor>[] = CURATED_COLORS.map((c) => ({
  value: c,
  label: COLOR_LABELS[c],
  swatch: PLASTIC_HEX[c],
}));
const STYLE_OPTIONS: RadioOption<CuratedLabelStyle>[] = CURATED_LABEL_STYLES.map((s) => ({
  value: s,
  label: STYLE_LABELS[s],
}));


interface Values {
  name: string;
  creatorLabel: string;
  color: CuratedColor;
  style: CuratedLabelStyle;
}

const BLANK: Values = {
  name: "",
  creatorLabel: "",
  color: DEFAULT_COLOR,
  style: DEFAULT_LABEL_STYLE,
};

function valuesOf(disk: PublicDisk): Values {
  return {
    name: disk.name,
    creatorLabel: disk.creatorLabel,
    color: plasticFromColors(disk.colors),
    style: labelStyleFromBackend(disk.labelStyle),
  };
}

function sameValues(a: Values, b: Values): boolean {
  return (
    a.name === b.name &&
    a.creatorLabel === b.creatorLabel &&
    a.color === b.color &&
    a.style === b.style
  );
}

function errorCodeOf(error: unknown): string {
  return error instanceof ApiError ? error.code : NETWORK_ERROR;
}

const mono = "font-mono text-xs uppercase tracking-widest";

export default function DiskEditor({ diskId: initialDiskId }: { diskId?: string }) {
  const token = useStore((s) => s.managementToken);
  // A token only exists once this browser has made a disk, so My disks has something to show.
  const hasDisks = token !== null;
  const setToken = useStore((s) => s.setToken);

  const diskId = initialDiskId;
  const [values, setValues] = useState<Values>(BLANK);
  /** What the Backend last confirmed, to tell "Saved" from "Not published yet" after edits. */
  const [confirmed, setConfirmed] = useState<Values | null>(null);
  const [loading, setLoading] = useState(initialDiskId !== undefined);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; creatorLabel?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [step, setStep] = useState<Step>("Look");
  const [disk, setDisk] = useState<PublicDisk | null>(null);
  const [fillNote, setFillNote] = useState({ text: "", n: 0 });
  const tabsId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  /** Bumped after each successful Save so the Fill step clears earlier messages. */
  const [savedTick, setSavedTick] = useState(0);
  /** Set after the first createDisk issued a token: show the notice before the Sleeve. */
  const [noticeDiskId, setNoticeDiskId] = useState<string | null>(null);

  const editing = diskId !== undefined;
  const stale = useStore((s) => (diskId !== undefined ? s.staleDisk[diskId] === true : false));
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<string | null>(null);
  const reloadBtnRef = useRef<HTMLButtonElement>(null);

  // "Reload disk": refetch the disk and files, show the server's values, clear the stale flag.
  const reload = async () => {
    if (diskId === undefined || reloading) return;
    setReloading(true);
    setReloadError(null);
    try {
      const fresh = await reloadDisk(diskId);
      const loaded = valuesOf(fresh);
      setDisk(fresh);
      setValues(loaded);
      setConfirmed(loaded);
      setFormError(null);
      setAnnouncement("Disk reloaded. You can keep editing.");
      (step === "Fill" ? document.querySelector<HTMLElement>('[aria-label="Add to the disk"] button:not([disabled])') : formRef.current?.querySelector<HTMLElement>("input"))?.focus();
    } catch (error) {
      if (!handleUnauthorized(error)) setReloadError(errorCodeOf(error));
    } finally {
      setReloading(false);
    }
  };
  useEffect(() => {
    if (!reloading && reloadError) reloadBtnRef.current?.focus();
  }, [reloading, reloadError]);

  // Load an existing disk.
  useEffect(() => {
    if (initialDiskId === undefined || !token) return;
    let cancelled = false;
    setLoading(true);
    setAnnouncement("Loading your disk");
    getDisk(initialDiskId, token)
      .then((loadedDisk) => {
        if (cancelled) return;
        const loaded = valuesOf(loadedDisk);
        setDisk(loadedDisk);
        setValues(loaded);
        setConfirmed(loaded);
        setAnnouncement("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setAnnouncement("");
        if (!handleUnauthorized(error)) setFormError(errorCodeOf(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialDiskId, token]);

  // ---- Fill step: shares the Desk's upload, save and leave behavior through extracted hooks. ----
  const diskDirty = useStore((s) => (diskId !== undefined ? s.dirtyByDisk[diskId] ?? false : false));
  const uploads = useStore((s) => s.uploads);
  const filesLoaded = useStore((s) => (diskId !== undefined ? s.filesByDisk[diskId] !== undefined : false));
  const fillActive = editing && step === "Fill";
  const announceFill = useCallback((text: string) => setFillNote((a) => ({ text, n: a.n + 1 })), []);
  const refreshDisk = useCallback(() => {
    const t = useStore.getState().managementToken;
    if (!t || diskId === undefined) return;
    getDisk(diskId, t).then(setDisk, () => {});
  }, [diskId]);
  useEffect(
    () =>
      subscribeDiskRefreshed((id) => {
        if (id === diskId) refreshDisk();
      }),
    [diskId, refreshDisk],
  );
  useUploadLifecycle(diskId ?? "", filesLoaded, fillActive);
  const uploadingNames = Object.values(uploads)
    .filter((u) => u.diskId === diskId)
    .map((u) => u.fileName);
  const uploadsPending = diskId !== undefined && pendingCount(uploads, diskId) > 0;
  const onUploadsInFlight = useCallback(() => {
    if (diskId !== undefined) void useStore.getState().loadFiles(diskId);
    refreshDisk();
  }, [diskId, refreshDisk]);
  const { save, saving, justSaved, saveError, saveBtnRef } = useSaveDisk({
    diskId: diskId ?? "",
    disk,
    setDisk,
    onUploadsInFlight,
    onSaved: () => {
      announceFill("");
      setAnnouncement("");
      setSavedTick((n) => n + 1);
    },
  });
  const leave = useLeaveGuard({
    blocking: editing && disk !== null && (diskDirty || uploadingNames.length > 0),
    warnOnUnload: diskDirty,
  });
  const saveAndLeave = async () => {
    if (await save()) leave.leave();
    else leave.stay();
  };
  const saveState: DeskSaveState = saving ? "saving" : diskDirty ? "unsaved" : justSaved ? "saved" : disk?.savedAt ? "clean" : "unknown";
  const focusReload = useCallback(() => reloadBtnRef.current?.focus(), []);
  const tabIds = (s: Step) => ({ tab: `${tabsId}-tab-${s}`, panel: `${tabsId}-panel-${s}` });
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const i = STEPS.indexOf(step);
    const next = event.key === "ArrowRight" ? i + 1 : event.key === "ArrowLeft" ? i - 1 : event.key === "Home" ? 0 : event.key === "End" ? STEPS.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const target = STEPS[(next + STEPS.length) % STEPS.length]!;
    setStep(target);
    requestAnimationFrame(() => document.getElementById(tabIds(target).tab)?.focus());
  };

  // Move focus to the first field with an error after a failed submit.
  useEffect(() => {
    if (focusTick > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusTick]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (key === "name" || key === "creatorLabel") setFieldErrors((e) => ({ ...e, [key]: undefined }));
  };

  // The preview chip and the Fill step's status share one source: Look edits not yet applied count
  // as unsaved changes too. A new disk has no saved state yet, and an existing one may still be loading.
  const diskLoading = editing && disk === null && !formError;
  const previewState: DeskSaveState = editing && !diskLoading && confirmed !== null && !sameValues(values, confirmed) ? "unsaved" : saveState;
  const status = !editing ? "Not published yet" : diskLoading ? "Loading…" : saveStatusText(previewState, disk?.savedAt);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || loading) return;
    if (diskId !== undefined && useStore.getState().staleDisk[diskId]) {
      reloadBtnRef.current?.focus(); // blocked in code until the disk is reloaded
      return;
    }
    setFormError(null);

    const nameCheck = validateDiskName(values.name);
    const labelCheck = validateCreatorLabel(values.creatorLabel);
    const errors = {
      name: nameCheck.ok ? undefined : nameCheck.message,
      creatorLabel: labelCheck.ok ? undefined : labelCheck.message,
    };
    setFieldErrors(errors);
    if (errors.name || errors.creatorLabel) {
      setFocusTick((n) => n + 1);
      return;
    }

    const input: DiskMetadataInput = {
      name: values.name.trim(),
      creatorLabel: values.creatorLabel.trim(),
      colors: buildColors(values.color),
      labelStyle: toBackendLabelStyle(values.style),
    };

    setSubmitting(true);
    setAnnouncement(editing ? "Updating the disk" : "Creating the disk");
    try {
      let disk: PublicDisk;
      if (diskId !== undefined && token) {
        disk = await updateDisk(diskId, input, token);
        useStore.getState().markDirty(diskId);
        setAnnouncement("Look updated. Name and look changes reach recipients after you publish the disk.");
      } else {
        // The first createDisk returns a management token once. Keep it in the store only.
        const created = await createDisk(input, token ?? undefined);
        const { managementToken: issued, ...rest } = created;
        disk = rest;
        if (issued) {
          setToken(issued, false);
          setNoticeDiskId(disk.diskId);
          setAnnouncement("");
        } else {
          navigate(routePaths.disk(disk.diskId));
          return;
        }
      }
      setConfirmed(valuesOf(disk));
      if (diskId !== undefined) setDisk(disk);
    } catch (error) {
      setAnnouncement("");
      if (!handleUnauthorized(error) && !(diskId !== undefined && noteStaleWrite(diskId, error))) {
        setFormError(errorCodeOf(error));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const limitReached = formError === "DISK_LIMIT_REACHED";
  const busy = submitting || loading;

  return (
    <Screen
      title={editing ? "Edit disk" : "New disk"}
      customHeading
      className="grid min-h-screen w-full grid-cols-1 text-ink lg:grid-cols-[1fr_520px]"
    >
      <LiveRegion message={announcement} />

      {/* The bench: the disk stays in view while you edit. */}
      <section className="desk-felt relative flex flex-col items-center px-5 pb-8 pt-24 text-paper lg:justify-center lg:px-10 lg:pb-10 lg:pt-24">
        <Wordmark className="absolute left-6 top-7 z-20 lg:left-12" />
        <p aria-hidden="true" className="font-hand text-3xl text-mustard" style={{ transform: "rotate(-2deg)" }}>
          this is what they will open
        </p>
        <div
          className="mt-4 lg:mt-8"
          style={{ transform: "rotate(-6deg)", filter: "drop-shadow(0 20px 20px rgba(0,0,0,.5))" }}
        >
          <Floppy
            size={470}
            className="h-auto w-40 sm:w-72 lg:w-[420px]"
            color={PLASTIC_HEX[values.color]}
            labelStyle={values.style}
            title={diskLoading ? "Loading…" : values.name}
            subtitle={values.creatorLabel}
            edition={editionOf(values.color)}
          />
        </div>
        {editing && (
          <div className="mt-8 w-full max-w-[420px] bg-paper p-4 text-ink shadow-lg">
            <p className={mono}>
              <span className="font-bold">{status}</span>
            </p>
            <p className="mt-2 text-sm">
              Changes to the name and look reach recipients only after you publish the disk.
            </p>
          </div>
        )}
      </section>

      {/* The paper panel. No overflow clipping: the page scrolls. */}
      <div className="on-paper flex flex-col bg-paper">
        {editing ? (
          <div role="tablist" aria-label="Steps" className="flex border-b-2 border-ink font-display text-xl font-extrabold">
            {STEPS.map((s, i) => (
              <button
                key={s}
                id={tabIds(s).tab}
                type="button"
                role="tab"
                aria-selected={s === step}
                aria-controls={tabIds(s).panel}
                tabIndex={s === step ? 0 : -1}
                onClick={() => setStep(s)}
                onKeyDown={onTabKey}
                className={`min-h-11 flex-1 border-r-2 border-ink px-3 py-3 last:border-r-0 ${s === step ? "bg-ink text-paper" : ""}`}
              >
                <span className="mr-2 font-mono text-sm font-normal">0{i + 1}</span>
                {s}
              </button>
            ))}
          </div>
        ) : (
          <ol aria-label="Steps" className="flex border-b-2 border-ink font-display text-xl font-extrabold">
            <li aria-current="step" className="flex-1 bg-ink px-5 py-4 text-paper">
              <span className="mr-2 font-mono text-sm font-normal">01</span>
              Look
            </li>
          </ol>
        )}

        {noticeDiskId !== null ? (
          <FirstDiskNotice onContinue={() => navigate(routePaths.disk(noticeDiskId))} />
        ) : (
        <form
          ref={formRef}
          id={tabIds("Look").panel}
          role={editing ? "tabpanel" : undefined}
          aria-labelledby={editing ? tabIds("Look").tab : undefined}
          hidden={fillActive}
          onSubmit={submit}
          noValidate
          className="flex-1 space-y-6 p-5 lg:p-8"
        >
          <ScreenHeading className="font-display text-xl font-extrabold">{editing ? "Edit disk" : "New disk"}</ScreenHeading>
          <h2 className="font-display text-4xl font-extrabold leading-none tracking-tight lg:text-5xl">Dress the disk.</h2>

          {stale ? (
            <StaleBanner ref={reloadBtnRef} busy={reloading} reloadError={reloadError} onReload={() => void reload()} className="-mx-1 shadow-[4px_4px_0_#2b2118]" />
          ) : null}
          {formError && !limitReached && (
            <div role="alert" className="border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
              {messageFor(formError)}
            </div>
          )}
          {limitReached && (
            <div role="alert" className="border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
              <p>{messageFor("DISK_LIMIT_REACHED")}</p>
              <p className="mt-2">
                <Link to={routePaths.disks()} className="inline-flex min-h-11 items-center underline underline-offset-4">
                  Go to My Disks
                </Link>
              </p>
            </div>
          )}

          <Field
            label="Disk name"
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            error={fieldErrors.name}
            hint="1 to 25 characters"
            maxLength={DISK_NAME_MAX}
            autoComplete="off"
            disabled={loading}
            required
          />
          <Field
            label="From"
            value={values.creatorLabel}
            onChange={(e) => set("creatorLabel", e.target.value)}
            error={fieldErrors.creatorLabel}
            hint="Optional, up to 25 characters"
            maxLength={CREATOR_LABEL_MAX}
            autoComplete="off"
            disabled={loading}
          />

          <RadioGroup
            label="Floppy color"
            options={COLOR_OPTIONS}
            value={values.color}
            onChange={(c) => set("color", c)}
          />
          <RadioGroup
            label="Label style"
            options={STYLE_OPTIONS}
            value={values.style}
            onChange={(s) => set("style", s)}
          />


          <div className="flex flex-wrap items-center justify-between gap-4 border-t-2 border-ink pt-5">
            {hasDisks ? (
              <Btn variant="ghost" to={routePaths.disks()} className="min-h-11">
                ← My disks
              </Btn>
            ) : (
              <span />
            )}
            <Btn type="submit" variant="primary" disabled={busy || stale} className="min-h-11">
              {submitting ? "Working…" : editing ? "Update look" : "Create disk"}
            </Btn>
          </div>
        </form>
        )}
        {noticeDiskId === null && editing && step === "Fill" ? (
          <div
            id={tabIds("Fill").panel}
            role="tabpanel"
            aria-labelledby={tabIds("Fill").tab}
            className="flex-1 space-y-5 p-5 lg:p-8"
          >
            {stale ? (
              <StaleBanner ref={reloadBtnRef} busy={reloading} reloadError={reloadError} onReload={() => void reload()} className="-mx-1 shadow-[4px_4px_0_#2b2118]" />
            ) : null}
            {disk === null ? (
              formError ? (
                <p role="alert" className="border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
                  {messageFor(formError)}
                </p>
              ) : (
                <p className={mono}>Loading your disk…</p>
              )
            ) : (
              <>
                <FillStep
                  diskId={diskId}
                  disk={disk}
                  stale={stale}
                  refreshDisk={refreshDisk}
                  announce={announceFill}
                  focusReload={focusReload}
                  uploadNoteId="editor-save-note"
                  savedTick={savedTick}
                />
                <div className="border-t-2 border-ink pt-4">
                  <p className={mono}>Disk space</p>
                  <Capacity usedMb={bytesToMb(disk.totalWorkingSize)} className="mt-2" />
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t-2 border-ink pt-4">
                  <span role="status" aria-live="polite" aria-atomic="true" className={`min-w-[9rem] ${mono}`}>
                    {saveState === "saved" ? "✓ " : ""}
                    {saveStatusText(saveState, disk.savedAt)}
                  </span>
                  <button
                    ref={saveBtnRef}
                    type="button"
                    disabled={saving || uploadsPending || stale}
                    aria-describedby={uploadsPending ? "editor-save-pause" : undefined}
                    onClick={() => void save()}
                    className="min-h-11 bg-ink px-6 font-mono text-xs font-medium uppercase tracking-widest text-paper shadow-[4px_4px_0_#d8452a] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Publish
                  </button>
                  <MuteToggle />
                  {saveError ? (
                    <span role="alert" className="text-sm text-[#a8321c]">
                      {saveError}
                    </span>
                  ) : null}
                </div>
                <p className="text-sm">Recipients see the last published version.</p>
                {uploadsPending ? (
                  <p id="editor-save-pause" className={mono}>
                    Publishing is paused until uploads finish.
                  </p>
                ) : null}
              </>
            )}
            <LiveRegion message={fillNote.text ? fillNote.text + (fillNote.n % 2 ? "" : "\u00a0") : ""} />
          </div>
        ) : null}
      </div>
      {leave.asking ? (
        <LeaveDialog
          unsaved={diskDirty}
          uploadNames={uploadingNames}
          saving={saving}
          saveBlocked={stale}
          onStay={leave.stay}
          onSaveAndLeave={() => void saveAndLeave()}
          onLeave={leave.leave}
        />
      ) : null}
    </Screen>
  );
}
