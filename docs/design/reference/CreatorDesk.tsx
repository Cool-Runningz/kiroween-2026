// REFERENCE CODE from the approved Magic Patterns prototype (Creator desk frame 7RvDQkgzijsYKhpJoDVdxs, project vBhp8NmM29PQn7yJASRa99). Port into frontend/src/screens/ and frontend/src/components/.
// Sample data, picsum.photos URLs, fixed pixel widths and stub handlers are for the prototype only. In the app, desk layout is computed from real items,
// photo sources are Preview_URLs, and link hrefs are real URLs guarded by isNavigableUrl. See .kiro/specs/phase-4-desk-experience/design.md (Component Reuse Plan).
import React, { useEffect, useState } from 'react'
import { Btn, Crt, Sticky, deskClass, type DeskKind } from '@shared/hybrid'

type Props = Partial<typeof args> & { onSave?: () => void }

export default function CreatorDesk(props: Props) {
  const { contents, capacity, uploads, saveState, muted, desk, onSave } = { ...args, ...props }
  const [isMuted, setMuted] = useState(muted)
  useEffect(() => setMuted(muted), [muted])

  const count = contents === 'empty' ? 0 : contents === 'one' ? 1 : contents === 'hundred' ? 100 : 8
  const items = makeItems(count)
  const uploading = uploads === 'uploading' || uploads === 'both'
  const failedUpload = uploads === 'failed' || uploads === 'both'
  const full = capacity === 'full'
  const usedMb = full ? 50 : capacity === 'near' ? 45.2 : 18.4
  const saveDisabled = saveState !== 'unsaved' || uploading
  const nothing = items.length === 0 && !uploading && !failedUpload

  const crtLine =
    saveState === 'saving' ? ['WRITING…', true] : full ? ['DISK FULL', true] : saveState === 'unsaved' ? ['NOT SAVED', true] : ['DISK READY', false]

  return (
    <main className={`${deskClass(desk as DeskKind)} flex h-screen w-full flex-col overflow-hidden`}>
      {/* top bar */}
      <header className="relative z-30 flex items-center justify-between gap-4 bg-paper/95 px-6 py-2.5 text-ink shadow-md">
        <div className="flex min-w-0 items-center gap-4">
          <span className="font-display text-base font-extrabold tracking-tight">Floppygram</span>
          <span aria-hidden className="h-5 w-px bg-ink/40" />
          <span className="truncate font-mono text-xs uppercase tracking-widest">SUMMER_24</span>
        </div>
        <div className="flex items-center gap-5">
          <button type="button" onClick={() => setMuted(!isMuted)} className="min-h-8 font-mono text-xs uppercase tracking-widest underline underline-offset-4">
            <span aria-hidden>♪ </span>{isMuted ? 'Unmute' : 'Mute'}
          </button>
          <span role="status" className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest">
            {saveState === 'unsaved' && <><span aria-hidden className="inline-block h-2 w-2 rounded-full bg-[#a8321c]" />Unsaved changes</>}
            {saveState === 'saving' && 'Saving…'}
            {saveState === 'saved' && <><span aria-hidden>✓</span>Saved</>}
          </span>
          <button
            type="button"
            onClick={onSave}
            disabled={saveDisabled}
            aria-describedby={uploading ? 'save-note' : undefined}
            className="min-h-10 bg-ink px-6 font-mono text-xs font-medium uppercase tracking-widest text-paper shadow-[4px_4px_0_#d8452a] transition enabled:hover:translate-x-[2px] enabled:hover:translate-y-[2px] enabled:hover:shadow-[2px_2px_0_#d8452a] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Save
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* the machine and the controls */}
        <aside aria-label="Disk controls" className="w-[340px] shrink-0 overflow-y-auto p-6">
          <Crt width={300} legible>
            <div className="glow text-[22px] leading-[1.1]">
              <p>A:\SUMMER_24</p>
              <p className="text-phos-dim">{count} ITEM(S)</p>
              <p className={crtLine[1] ? 'glow-amber text-[#ffb52e]' : ''}>{crtLine[0]}<span className="blink">█</span></p>
            </div>
          </Crt>

          <div className="mt-6 bg-paper p-4 text-ink shadow-[0_8px_16px_rgba(0,0,0,.35)]" style={{ transform: 'rotate(-1deg)' }}>
            <p className="font-mono text-xs uppercase tracking-widest text-ink/70">Disk space</p>
            <Meter usedMb={usedMb} />
            {capacity === 'near' && <p role="status" className="mt-2 font-hand text-2xl leading-6">only about {(50 - usedMb).toFixed(1)} MB left.</p>}
            {full && <p role="status" className="mt-2 font-hand text-2xl leading-6">the disk is full. Remove something to add more.</p>}
          </div>

          <div role="group" aria-label="Add to the disk" className="mt-6 flex flex-col gap-3">
            <Btn variant="paper" disabled={full} className="w-full !text-left"><span aria-hidden>+ </span>Add photos</Btn>
            <Btn variant="paper" disabled={full} className="w-full !text-left"><span aria-hidden>+ </span>Add letter</Btn>
            <Btn variant="paper" disabled={full} className="w-full !text-left"><span aria-hidden>+ </span>Add link</Btn>
          </div>
          <p className="mt-3 font-mono text-xs leading-5 text-paper">JPEG, PNG or WebP. Up to 10 MB each.</p>
          {uploading && <p id="save-note" role="status" className="mt-3 font-mono text-xs leading-5 text-paper">Save is paused until uploads finish.</p>}

          <p className="mt-6 font-hand text-3xl leading-7 text-paper" style={{ transform: 'rotate(-2deg)' }}>changes stay here until you save.</p>
        </aside>

        {/* the desk */}
        <section aria-label="Things on the disk" className="min-w-0 flex-1 overflow-y-auto px-8 pb-16 pt-2">
          <h1 className="sr-only">Creator desk for SUMMER_24</h1>

          {nothing ? (
            <div className="mt-10 flex flex-wrap items-start gap-10">
              <div className="flex h-[240px] w-[420px] items-center justify-center border-2 border-dashed border-paper/70 text-center font-hand text-4xl leading-9 text-paper">nothing on the desk yet</div>
              <Sticky rotate={3} width={230} className="mt-6">Add your first photo, letter or link with the buttons on the left.</Sticky>
            </div>
          ) : (
            <ul className="flex flex-wrap items-start gap-x-8 gap-y-3">
              {uploading && <UploadCard name="SPARKLERS.JPG" pct={62} rotate={1} />}
              {failedUpload && <UploadCard name="ROADTRIP_RAW.JPG" failed rotate={-1} />}
              {items.map((it, i) => <DeskObject key={it.id} item={it} index={i} />)}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}

/* ---------- desk objects ---------- */

type Kind = 'photo' | 'note' | 'link'
type Item = { id: string; kind: Kind; title: string; body?: string; file?: string; host?: string; src?: string }

/** Deterministic rotation, always within -6 to +6 degrees. */
const rot = (i: number) => ((i * 7 + 3) % 13) - 6
/** Small deterministic vertical offset so rows feel hand-placed. */
const lift = (i: number) => ((i * 5 + 1) % 4) * 6

const ACT = 'min-h-8 px-3 font-mono text-xs uppercase tracking-widest shadow-[2px_2px_0_#e6a92b]'

function Actions({ editLabel, removeLabel }: { editLabel?: string; removeLabel: string }) {
  return (
    <div className="absolute left-0 top-0 z-10 flex gap-2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 motion-safe:transition-opacity [@media(hover:none)]:opacity-100">
      {editLabel && <button type="button" aria-label={editLabel} className={`${ACT} bg-paper text-ink`}>Edit</button>}
      <button type="button" aria-label={removeLabel} className={`${ACT} bg-ink text-paper`}>Remove</button>
    </div>
  )
}

function DeskObject({ item, index }: { item: Item; index: number }) {
  const r = rot(index)
  const width = item.kind === 'photo' ? 215 : item.kind === 'note' ? 300 : 190
  return (
    <li className="group relative pt-10" style={{ width, marginTop: lift(index) }}>
      <Actions
        editLabel={item.kind === 'photo' ? undefined : `Edit ${item.kind === 'note' ? 'letter' : 'link'}: ${item.title}`}
        removeLabel={`Remove ${item.kind === 'note' ? 'letter' : item.kind}: ${item.title}`}
      />
      <div style={{ transform: `rotate(${r}deg)` }}>
        {item.kind === 'photo' && (
          <button type="button" aria-label={`Open photo: ${item.title}`} className="relative block w-full bg-white p-2.5 pb-10 text-left text-ink shadow-[0_10px_22px_rgba(0,0,0,.4)] motion-safe:transition motion-safe:hover:-translate-y-1">
            <img src={item.src} alt="" className="h-[161px] w-full bg-[#cfc7b5] object-cover" />
            <span className="absolute inset-x-2 bottom-2 block truncate text-center font-hand text-xl leading-none">{item.title}</span>
          </button>
        )}
        {item.kind === 'note' && (
          <button type="button" aria-label={`Open letter: ${item.title}`} className="paper-lines relative block w-full bg-paper-2 px-6 py-5 text-left text-ink shadow-[0_8px_18px_rgba(0,0,0,.35)] motion-safe:transition motion-safe:hover:-translate-y-1">
            <span className="block font-mono text-xs uppercase tracking-widest text-ink/70">{item.file}</span>
            <span className="mt-1 block font-hand text-3xl leading-8">{item.title}</span>
            <span className="mt-1 line-clamp-2 block font-type text-[15px] leading-8 text-ink/80">{item.body}</span>
          </button>
        )}
        {item.kind === 'link' && (
          <a href="#" target="_blank" rel="noopener noreferrer" aria-label={`Open link: ${item.title}, ${item.host}, in a new tab`} className="relative block w-full px-4 pb-4 pt-9 text-ink motion-safe:transition motion-safe:hover:-translate-y-1" style={{ filter: 'drop-shadow(0 8px 8px rgba(0,0,0,.4))' }}>
            <span aria-hidden className="absolute inset-0 bg-[#e9d2a2]" style={{ clipPath: 'polygon(18% 0,82% 0,100% 18%,100% 100%,0 100%,0 18%)' }} />
            <span aria-hidden className="absolute left-1/2 top-3 h-3 w-3 -translate-x-1/2 rounded-full bg-felt-dark" />
            <span className="relative block font-hand text-2xl leading-6">{item.title}</span>
            <span className="relative mt-2 block font-mono text-xs uppercase tracking-widest text-ink/70">↗ {item.host}</span>
          </a>
        )}
      </div>
    </li>
  )
}

function UploadCard({ name, pct, failed = false, rotate }: { name: string; pct?: number; failed?: boolean; rotate: number }) {
  const link = 'min-h-8 px-1 font-mono text-xs uppercase tracking-widest underline underline-offset-4'
  return (
    <li className="relative pt-10" style={{ width: 215 }}>
      <div style={{ transform: `rotate(${rotate}deg)` }}>
        <div className={`relative border-[3px] bg-white p-[7px] pb-[37px] text-ink shadow-[0_10px_22px_rgba(0,0,0,.4)] ${failed ? 'border-[#a8321c]' : 'border-transparent'}`}>
          <div className="flex h-[161px] flex-col items-center justify-center gap-3 px-4 text-center" style={{ background: 'repeating-linear-gradient(45deg,#e8e0cd 0 8px,#f1eadb 8px 16px)' }}>
            <span className="max-w-full truncate font-mono text-xs uppercase tracking-widest">{name}</span>
            {failed ? (
              <div role="alert">
                <p className="font-mono text-xs font-medium uppercase tracking-widest text-[#a8321c]">Didn't upload</p>
                <p className="mt-1 font-type text-sm leading-tight">Check your connection and try again.</p>
              </div>
            ) : (
              <div role="progressbar" aria-label={`Uploading ${name}`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full bg-ink/20">
                <div className="h-full bg-felt" style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
          <div className="absolute inset-x-2 bottom-0.5 flex items-center justify-between">
            {failed ? (
              <>
                <button type="button" aria-label={`Try again: ${name}`} className={link}>Try again</button>
                <button type="button" aria-label={`Remove: ${name}`} className={`${link} text-[#a8321c]`}>Remove</button>
              </>
            ) : (
              <>
                <span className="font-mono text-xs uppercase tracking-widest">{pct}%</span>
                <button type="button" aria-label={`Cancel upload: ${name}`} className={link}>Cancel</button>
              </>
            )}
          </div>
        </div>
      </div>
    </li>
  )
}

function Meter({ usedMb, totalMb = 50 }: { usedMb: number; totalMb?: number }) {
  const pct = Math.min(100, Math.round((usedMb / totalMb) * 100))
  const blocks = 25
  const filled = Math.round((pct / 100) * blocks)
  const tone = pct >= 90 ? 'bg-tomato' : pct >= 70 ? 'bg-mustard' : 'bg-ink'
  return (
    <div className="mt-2">
      <div role="progressbar" aria-label="Disk space used" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${usedMb.toFixed(1)} of ${totalMb} megabytes used`} className="flex h-3 gap-[2px]">
        {Array.from({ length: blocks }).map((_, i) => <span key={i} className={`flex-1 ${i < filled ? tone : 'bg-ink/15'}`} />)}
      </div>
      <p className="mt-1.5 flex justify-between font-mono text-xs uppercase tracking-widest">
        <span>{usedMb.toFixed(1)} / {totalMb} MB</span>
        {pct >= 100 ? <span>Full</span> : pct >= 90 ? <span>Almost full</span> : null}
      </p>
    </div>
  )
}

/* ---------- sample data ---------- */

const PHOTO_IDS = [1015, 1025, 1036, 1043, 1018, 1039]
const CAPTIONS = ['The dock, 6:40am', 'Burnt, but ours', 'Wrong turn #3', 'July 4th', 'Lake day', 'Fog on the ridge', 'Late train', 'Porch light', 'Two coffees', 'Sunday market']
const NOTES = [
  { file: 'READ_ME_FIRST.TXT', title: 'Read me first', body: "Maya — I couldn't fit this summer into a card, so I put it on a disk. Everything in here is real. Open the photos last." },
  { file: 'THINGS_I_NOTICED.TXT', title: 'Things I noticed', body: 'You hum when you read. You always take the long way home. You laugh before the punchline.' },
  { file: 'NEXT_TIME.TXT', title: 'Next time', body: 'Next time we leave earlier, and I pack the good snacks.' },
]
const LINKS = [
  { title: 'Our road trip playlist', host: 'open.spotify.com' },
  { title: 'The video from the lake', host: 'youtube.com' },
  { title: 'The diner, on the map', host: 'maps.google.com' },
]
const PATTERN: Kind[] = ['note', 'photo', 'photo', 'note', 'photo', 'link', 'photo', 'link']

function makeItems(n: number): Item[] {
  const kinds: Kind[] = n === 1 ? ['photo'] : Array.from({ length: n }, (_, i) => PATTERN[i % PATTERN.length])
  const seen = { photo: 0, note: 0, link: 0 }
  return kinds.map((kind, i) => {
    const k = seen[kind]++
    const again = (pool: number) => (k >= pool ? ` (${Math.floor(k / pool) + 1})` : '')
    if (kind === 'photo') {
      return { id: `p${i}`, kind, title: CAPTIONS[k % CAPTIONS.length] + again(CAPTIONS.length), src: `https://picsum.photos/id/${PHOTO_IDS[k % PHOTO_IDS.length]}/480/360` }
    }
    if (kind === 'note') {
      const n0 = NOTES[k % NOTES.length]
      return { id: `n${i}`, kind, title: n0.title + again(NOTES.length), file: n0.file, body: n0.body }
    }
    const l0 = LINKS[k % LINKS.length]
    return { id: `l${i}`, kind, title: l0.title + again(LINKS.length), host: l0.host }
  })
}

export const args = {
  contents: 'eight',
  capacity: 'normal',
  uploads: 'none',
  saveState: 'unsaved',
  muted: false,
  desk: 'felt',
}

export const argTypes = {
  contents: { control: 'radio', options: ['empty', 'one', 'eight', 'hundred'] },
  capacity: { control: 'radio', options: ['normal', 'near', 'full'] },
  uploads: { control: 'radio', options: ['none', 'uploading', 'failed', 'both'] },
  saveState: { control: 'radio', options: ['unsaved', 'saving', 'saved'] },
  muted: { control: 'boolean' },
  desk: { control: 'radio', options: ['felt', 'walnut', 'slate'] },
}
