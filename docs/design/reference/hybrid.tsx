// REFERENCE CODE from the approved Magic Patterns prototype. Port into frontend/src/components/.
// Position, rotation and sample data here are for the prototype only. In the app, desk layout
// is computed from real items (see docs/design/screens.md, "Desk layout").
import React from 'react'
import { Floppy } from './Floppy'
import { EDITIONS, StickerArt, type Edition } from './ghostArt'

export type DeskKind = 'felt' | 'walnut' | 'slate'
export const deskClass = (d: DeskKind) => (d === 'walnut' ? 'desk-walnut' : d === 'slate' ? 'desk-slate' : 'desk-felt')

export const HAND = 'Caveat, cursive'

/* ---------- objects ---------- */

type ObjProps = { rotate?: number; className?: string; style?: React.CSSProperties; onClick?: () => void }

export function Polaroid({ src, caption, width = 200, rotate = 0, imgH, className = '', style, onClick }: ObjProps & { src: string; caption: string; width?: number; imgH?: number }) {
  const h = imgH ?? Math.round(width * 0.75)
  const inner = (
    <>
      <img src={src} alt={onClick ? '' : caption} className="w-full bg-[#cfc7b5] object-cover" style={{ height: h }} />
      <span className="absolute inset-x-0 bottom-2 text-center font-hand text-xl leading-none">{caption}</span>
    </>
  )
  const cls = `relative block bg-white p-2.5 pb-10 text-left text-ink shadow-[0_10px_22px_rgba(0,0,0,.4)] ${className}`
  const st = { width, transform: `rotate(${rotate}deg)`, ...style }
  return onClick ? (
    <button onClick={onClick} aria-label={`Photo: ${caption}`} className={`${cls} transition hover:z-10 hover:-translate-y-1 hover:scale-[1.03]`} style={st}>{inner}</button>
  ) : (
    <figure className={cls} style={st}>{inner}</figure>
  )
}

export function Letter({ title, file, body, width = 320, rotate = 0, className = '', style, onClick, full = false }: ObjProps & { title: string; file: string; body: string; width?: number; full?: boolean }) {
  const inner = (
    <>
      <span className="font-mono text-[10px] uppercase tracking-widest text-tomato">{file}</span>
      <span className="mt-1 block font-hand text-3xl leading-8">{title}</span>
      <span className={`mt-1 block font-type text-[15px] leading-8 text-ink/80 ${full ? '' : 'line-clamp-2'}`}>{body}</span>
    </>
  )
  const cls = `paper-lines relative block bg-paper-2 px-6 py-5 text-left text-ink shadow-[0_8px_18px_rgba(0,0,0,.35)] ${className}`
  const st = { width, transform: `rotate(${rotate}deg)`, ...style }
  return onClick ? (
    <button onClick={onClick} aria-label={`Letter: ${title}`} className={`${cls} transition hover:-translate-y-1`} style={st}>{inner}</button>
  ) : (
    <article className={cls} style={st}>{inner}</article>
  )
}

export function Tag({ label, host, width = 150, rotate = 0, className = '', style, href = '#' }: ObjProps & { label: string; host: string; width?: number; href?: string }) {
  return (
    <a href={href} aria-label={`Link: ${label}, opens ${host}`} className={`relative block bg-[#e9d2a2] px-4 pb-4 pt-9 text-ink shadow-[0_8px_16px_rgba(0,0,0,.4)] transition hover:-translate-y-1 ${className}`} style={{ width, clipPath: 'polygon(18% 0,82% 0,100% 18%,100% 100%,0 100%,0 18%)', transform: `rotate(${rotate}deg)`, ...style }}>
      <span className="absolute left-1/2 top-3 h-3 w-3 -translate-x-1/2 rounded-full bg-felt-dark" />
      <span className="block font-hand text-2xl leading-6">{label}</span>
      <span className="mt-2 block font-mono text-[10px] uppercase tracking-widest text-ink/70">↗ {host}</span>
    </a>
  )
}

export function Sticky({ children, width = 210, rotate = 0, className = '', style }: ObjProps & { children: React.ReactNode; width?: number }) {
  return (
    <div className={`bg-[#f7e27a] p-4 text-ink font-hand text-2xl leading-6 shadow-[0_8px_16px_rgba(0,0,0,.35)] ${className}`} style={{ width, transform: `rotate(${rotate}deg)`, ...style }}>{children}</div>
  )
}

/* ---------- disk in a sleeve ---------- */

export function Sleeve({ color = '#d8452a', title = 'SUMMER_24', subtitle = 'for Maya', rise = false, ghost = false, empty = false, edition = 'none' }: { color?: string; title?: string; subtitle?: string; rise?: boolean; ghost?: boolean; empty?: boolean; edition?: Edition }) {
  /* The Kiro edition prints the sleeve itself: a lavender sleeve, a stamp, and a readable edition line. */
  const ed = empty ? 'none' : edition
  return (
    <div className="relative h-[250px] w-[460px]">
      {!empty && (
        <div className={`absolute left-1/2 top-[-130px] -translate-x-1/2 ${rise ? 'rise' : ''}`} style={{ filter: 'drop-shadow(0 18px 20px rgba(0,0,0,.45))' }}>
          <Floppy size={270} color={color} font={HAND} title={title} subtitle={subtitle} ghost={ghost} edition={ed} />
        </div>
      )}
      <div className={`absolute inset-x-0 bottom-0 flex h-[170px] items-end pb-6 shadow-[0_24px_36px_rgba(0,0,0,.45)] ${ed === 'none' ? 'justify-center' : 'justify-start pl-8'}`} style={{ background: ed === 'none' ? '#d9bf8c' : EDITIONS[ed].sleeve, clipPath: 'polygon(0 22%, 18% 22%, 24% 0, 76% 0, 82% 22%, 100% 22%, 100% 100%, 0 100%)' }}>
        <p className={`font-mono uppercase tracking-[0.25em] ${ed === 'none' ? 'text-[11px] text-ink/70' : 'text-xs text-ink/80'}`}>{empty ? 'Nothing in here' : ed === 'none' ? 'Handle with care · 3½"' : `${EDITIONS[ed].name} · Handle with care`}</p>
        {ed !== 'none' && (
          <div aria-hidden className="absolute bottom-5 right-8 flex h-[68px] w-[56px] items-center justify-center border-[3px] border-dashed" style={{ background: EDITIONS[ed].stampBg, borderColor: '#ffffff', transform: 'rotate(5deg)' }}>
            <StickerArt edition={ed} size={50} />
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- the machine: CRT + drive ---------- */

export function Crt({ width = 300, children, inserted = true, diskColor = '#d8452a', diskName = 'SUMMER_24', legible = false, className = '', style }: { width?: number; children: React.ReactNode; inserted?: boolean; diskColor?: string; diskName?: string; legible?: boolean; className?: string; style?: React.CSSProperties }) {
  /* legible: 12px drive labels at AA contrast, for screens that need small text to be readable */
  const lab = `font-mono uppercase tracking-widest ${legible ? 'text-xs text-ink/80' : 'text-[9px] text-ink/60'}`
  return (
    <div className={className} style={{ width, ...style }}>
      <div className="rounded-md bg-beige p-[6%] shadow-[0_20px_34px_rgba(0,0,0,.5)]">
        <div className="scan overflow-hidden rounded-[10px] bg-crt-bg p-[6%] font-crt text-phos shadow-[inset_0_0_26px_rgba(0,0,0,.9)]" style={{ minHeight: width * 0.55 }}>{children}</div>
        <div className="mt-3 flex items-center gap-3">
          <div className="relative h-3 flex-1 rounded-sm bg-black">
            {inserted && <span className="absolute -top-1 left-1/2 h-2 w-3/4 -translate-x-1/2 rounded-t-sm" style={{ background: diskColor }} />}
          </div>
          <span className={lab}>A:</span>
          <span className="h-2 w-2 rounded-full bg-tomato shadow-[0_0_6px_#d8452a]" />
        </div>
        {inserted && <p className={`mt-1 ${lab}`}>{diskName}</p>}
      </div>
      <div className="mx-auto h-3 w-3/4 rounded-b-md bg-[#cfc3a6] shadow-[0_8px_10px_rgba(0,0,0,.4)]" />
    </div>
  )
}

/* ---------- capacity ---------- */

export function Capacity({ usedMb, totalMb = 50, tone = 'light' }: { usedMb: number; totalMb?: number; tone?: 'light' | 'dark' }) {
  const pct = Math.min(100, Math.round((usedMb / totalMb) * 100))
  const blocks = 25
  const filled = Math.round((pct / 100) * blocks)
  const hot = pct >= 90
  const warm = pct >= 70
  const fill = hot ? 'bg-tomato' : warm ? 'bg-mustard' : tone === 'dark' ? 'bg-paper' : 'bg-ink'
  const off = tone === 'dark' ? 'bg-paper/20' : 'bg-ink/15'
  return (
    <div>
      <div role="progressbar" aria-label="Disk space used" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${usedMb} of ${totalMb} megabytes used`} className="flex h-3 gap-[2px]">
        {Array.from({ length: blocks }).map((_, i) => <span key={i} className={`flex-1 ${i < filled ? fill : off}`} />)}
      </div>
      <p className={`mt-1.5 font-mono text-[11px] uppercase tracking-widest ${tone === 'dark' ? 'text-paper/80' : 'text-ink/70'}`}>{usedMb} / {totalMb} MB{hot ? ' · almost full' : ''}</p>
    </div>
  )
}

/* ---------- buttons ---------- */

export function Btn({ children, variant = 'primary', onClick, disabled, className = '', type = 'button', ariaLabel }: { children: React.ReactNode; variant?: 'primary' | 'ghost' | 'paper' | 'danger'; onClick?: () => void; disabled?: boolean; className?: string; type?: 'button' | 'submit'; ariaLabel?: string }) {
  const v = {
    primary: 'bg-tomato text-white shadow-[4px_4px_0_#2b2118] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_#2b2118]',
    paper: 'bg-paper text-ink shadow-[4px_4px_0_#e6a92b] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_#e6a92b]',
    ghost: 'border-2 border-current bg-transparent hover:bg-ink hover:text-paper',
    danger: 'bg-ink text-paper shadow-[4px_4px_0_#d8452a]',
  }[variant]
  return (
    <button type={type} aria-label={ariaLabel} disabled={disabled} onClick={onClick} className={`px-6 py-3 font-mono text-xs font-medium uppercase tracking-widest transition disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`}>{children}</button>
  )
}

export function DeskBar({ left, right }: { left: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="relative z-30 flex items-center justify-between bg-paper/95 px-6 py-2 font-mono text-[11px] uppercase tracking-widest text-ink shadow-md">
      <span className="flex items-center gap-4"><span className="font-display text-sm font-extrabold normal-case tracking-tight">Floppygram</span>{left}</span>
      <span className="flex items-center gap-4">{right}</span>
    </div>
  )
}

export const PLASTIC = [['#d8452a', 'Tomato'], ['#2f6fdb', 'Blue'], ['#e6a92b', 'Mustard'], ['#2b2118', 'Black'], ['#3d9a5c', 'Green'], ['#8a5cd6', 'Grape']] as const
