// REFERENCE CODE from the approved Magic Patterns prototype. Port into frontend/src/components/.
import React from 'react'

/**
 * Kiro Edition: the Kiro ghost on Kiro purple (#8F46FF).
 * The ghost is the official Kiro artwork, a 20 x 24 SVG (body path plus two eye paths).
 * Source file: docs/design/assets/kiro-ghost.svg. In the app, prefer importing that SVG directly.
 * Nothing in the edition is green. Green belongs to the CRT only.
 */
export type Edition = 'none' | 'kiro'

export const EDITIONS = {
  kiro: { name: 'Kiro Edition', plastic: '#8F46FF', chipBg: '#8F46FF', chipText: '#ffffff', sleeve: '#efe3ff', stampBg: '#8F46FF' },
} as const

export const editionName = (e: Edition) => (e === 'none' ? '' : EDITIONS[e].name)
export const editionPlastic = (e: Edition, fallback: string) => (e === 'none' ? fallback : EDITIONS[e].plastic)

/* Official Kiro ghost, viewBox 0 0 20 24. */
const KIRO_BODY =
  'M3.80081 18.5661C1.32306 24.0572 6.59904 25.434 10.4904 22.2205C11.6339 25.8242 15.926 23.1361 17.4652 20.3445C20.8578 14.1915 19.4877 7.91459 19.1361 6.61988C16.7244 -2.20972 4.67055 -2.21852 2.59581 6.6649C2.11136 8.21946 2.10284 9.98752 1.82846 11.8233C1.69011 12.749 1.59258 13.3398 1.23436 14.3135C1.02841 14.8733 0.745043 15.3704 0.299833 16.2082C-0.391594 17.5095 -0.0998802 20.021 3.46397 18.7186V18.7195L3.80081 18.5661Z'
const KIRO_EYE_L =
  'M10.9614 10.4413C9.97202 10.4413 9.82422 9.25893 9.82422 8.55407C9.82422 7.91791 9.93824 7.4124 10.1542 7.09197C10.3441 6.81003 10.6158 6.66699 10.9614 6.66699C11.3071 6.66699 11.6036 6.81228 11.8128 7.09892C12.0511 7.42554 12.177 7.92861 12.177 8.55407C12.177 9.73591 11.7226 10.4413 10.9616 10.4413H10.9614Z'
const KIRO_EYE_R =
  'M15.0318 10.4413C14.0423 10.4413 13.8945 9.25893 13.8945 8.55407C13.8945 7.91791 14.0086 7.4124 14.2245 7.09197C14.4144 6.81003 14.6861 6.66699 15.0318 6.66699C15.3774 6.66699 15.6739 6.81228 15.8831 7.09892C16.1214 7.42554 16.2474 7.92861 16.2474 8.55407C16.2474 9.73591 15.793 10.4413 15.0319 10.4413H15.0318Z'

type StickerProps = { edition: 'kiro'; size?: number; x?: number; y?: number; className?: string }

/** A die-cut Kiro ghost sticker. Standalone it is a normal <svg>; inside another <svg> it is positioned with x and y. */
export function StickerArt({ size = 64, x, y, className }: StickerProps) {
  const id = React.useId().replace(/:/g, '')
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={className} overflow="visible">
      <defs>
        <filter id={`s${id}`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="1.5" stdDeviation="1.4" floodColor="#000" floodOpacity=".35" />
        </filter>
      </defs>
      <g filter={`url(#s${id})`}>
        <g transform="translate(32 32) scale(2.15) translate(-10 -12)">
          <path d={KIRO_BODY} fill="#fff" stroke="#fff" strokeWidth={2.4} strokeLinejoin="round" />
          <path d={KIRO_EYE_L} fill="#000" />
          <path d={KIRO_EYE_R} fill="#000" />
        </g>
      </g>
    </svg>
  )
}

/** A four-point sparkle, centred on 0,0. */
export const SPARKLE = 'M0 -5 Q0 0 5 0 Q0 0 0 5 Q0 0 -5 0 Q0 0 0 -5 Z'

export function EditionChip({ edition, className = '' }: { edition: Edition; className?: string }) {
  if (edition === 'none') return null
  const e = EDITIONS[edition]
  return (
    <span className={`inline-flex items-center gap-2 py-1 pl-2 pr-3 font-mono text-xs uppercase tracking-widest ${className}`} style={{ background: e.chipBg, color: e.chipText }}>
      <StickerArt edition={edition} size={24} />
      {e.name}
    </span>
  )
}
