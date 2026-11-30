// REFERENCE CODE from the approved Magic Patterns prototype. Port into frontend/src/components/.
import React from 'react'
import { SPARKLE, StickerArt, editionName, editionPlastic, type Edition } from './ghostArt'

type Props = {
  variant?: 'solid' | 'outline' | 'pixel' | 'glossy' // MVP uses 'solid' only
  color?: string
  labelColor?: string
  ink?: string
  title?: string
  subtitle?: string
  font?: string
  /** Small ghost mark on the label. Superseded by `edition`, kept for the archived explorations. */
  ghost?: boolean
  /** Kiro edition: sets the plastic to Kiro purple, adds the die-cut Kiro ghost sticker, sparkles and a label line. */
  edition?: Edition
  className?: string
  size?: number
}

const BODY = 'M10 4 H178 L196 22 V196 H10 Z'

export function Floppy({
  variant = 'solid',
  color = '#d8452a',
  labelColor = '#f6ecd9',
  ink = '#2b2118',
  title = 'SUMMER_24',
  subtitle = 'for Maya',
  font = 'inherit',
  ghost = false,
  edition = 'none',
  className = '',
  size = 240,
}: Props) {
  const id = React.useId().replace(/:/g, '')
  const px = variant === 'pixel'
  const outline = variant === 'outline'
  const glossy = variant === 'glossy'
  const plastic = editionPlastic(edition, color)
  const spark = '#ffffff'
  return (
    <svg
      viewBox="0 0 206 204"
      width={size}
      height={size * (204 / 206)}
      className={className}
      role="img"
      aria-label={`Floppy disk: ${title}, ${subtitle}${edition !== 'none' ? `, ${editionName(edition)}` : ''}`}
      shapeRendering={px ? 'crispEdges' : 'auto'}
    >
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".55" />
          <stop offset=".45" stopColor="#fff" stopOpacity=".05" />
          <stop offset="1" stopColor="#000" stopOpacity=".25" />
        </linearGradient>
        <linearGradient id={`m${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#d9dde2" />
          <stop offset=".5" stopColor="#fafbfc" />
          <stop offset="1" stopColor="#aab0b8" />
        </linearGradient>
      </defs>
      {/* body */}
      <path
        d={BODY}
        fill={outline ? 'none' : plastic}
        fillOpacity={glossy ? 0.82 : 1}
        stroke={outline ? color : px ? '#111' : 'rgba(0,0,0,.25)'}
        strokeWidth={outline ? 2 : px ? 5 : 1.5}
        strokeLinejoin={px ? 'miter' : 'round'}
      />
      {glossy && <path d={BODY} fill={`url(#g${id})`} />}
      {/* edition sparkles, on the plastic */}
      {edition !== 'none' && (
        <g fill={spark} aria-hidden="true">
          <path d={SPARKLE} transform="translate(30 30) scale(1.5)" />
          <path d={SPARKLE} transform="translate(41 76) scale(1)" />
          <path d={SPARKLE} transform="translate(187 44) scale(.9)" />
        </g>
      )}
      {/* write-protect notch */}
      <rect x="168" y="168" width="14" height="14" rx={px ? 0 : 2} fill={outline ? 'none' : '#111'} fillOpacity={outline ? 0 : 0.55} stroke={outline ? color : 'none'} />
      {/* shutter */}
      <rect x="54" y="4" width="96" height="62" fill={outline ? 'none' : px ? '#fbfaf5' : `url(#m${id})`} stroke={outline ? color : px ? '#111' : 'rgba(0,0,0,.3)'} strokeWidth={outline ? 2 : px ? 4 : 1} />
      <rect x="116" y="14" width="20" height="42" fill={outline ? 'none' : px ? '#111' : 'rgba(30,30,40,.8)'} stroke={outline ? color : 'none'} strokeWidth="2" />
      {/* label */}
      <rect x="26" y="96" width="152" height="92" rx={px || outline ? 0 : 3} fill={outline ? 'none' : labelColor} stroke={outline ? color : px ? '#111' : 'rgba(0,0,0,.12)'} strokeWidth={outline ? 1.5 : px ? 3 : 1} />
      <rect x="26" y="96" width="152" height="18" fill={outline ? 'none' : ink} fillOpacity={outline ? 0 : 0.9} />
      {outline && <line x1="26" y1="114" x2="178" y2="114" stroke={color} strokeWidth="1.5" />}
      {edition !== 'none' && (
        <text x="34" y="108" fontSize="9" letterSpacing="1.6" fill="#f6ecd9" fontFamily="IBM Plex Mono, ui-monospace, monospace">{editionName(edition).toUpperCase()}</text>
      )}
      <text x="34" y="139" fontSize="21" fontWeight="700" fill={outline ? color : ink} fontFamily={font}>{title}</text>
      <text x="34" y="164" fontSize="17" fill={outline ? color : ink} fillOpacity=".8" fontFamily={font}>{subtitle}</text>
      <line x1="34" y1="175" x2="150" y2="175" stroke={outline ? color : ink} strokeOpacity=".35" />
      {ghost && edition === 'none' && (
        <path d="M150 168 v-14 a8 8 0 0 1 16 0 v14 l-3 -3 l-2.5 3 l-2.5 -3 l-2.5 3 l-2.5 -3 z" fill={outline ? 'none' : '#fff'} stroke={outline ? color : ink} strokeWidth="1.2" />
      )}
      {/* the edition sticker, stuck over the top-right corner of the label */}
      {edition !== 'none' && (
        <g transform="rotate(8 157 79)">
          <StickerArt edition={edition} x={128} y={50} size={58} />
        </g>
      )}
    </svg>
  )
}
