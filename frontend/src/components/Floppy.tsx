import { useId } from "react";

interface FloppyProps {
  color?: string;
  title: string;
  subtitle: string;
  /** CSS font-family for the label text. */
  font?: string;
  className?: string;
  size?: number;
}

// Solid style only. Outline, pixel and glossy variants from the reference are not part of the MVP.
const BODY = "M10 4 H178 L196 22 V196 H10 Z";
const LABEL_PAPER = "#f6ecd9";
const INK = "#2b2118";

export default function Floppy({ color = "#d8452a", title, subtitle, font = "inherit", className = "", size = 240 }: FloppyProps) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 206 204"
      width={size}
      height={size * (204 / 206)}
      className={className}
      role="img"
      aria-label={`Floppy disk: ${title}, ${subtitle}`}
    >
      <defs>
        <linearGradient id={`m${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#d9dde2" />
          <stop offset=".5" stopColor="#fafbfc" />
          <stop offset="1" stopColor="#aab0b8" />
        </linearGradient>
      </defs>
      <path d={BODY} fill={color} stroke="rgba(0,0,0,.25)" strokeWidth="1.5" strokeLinejoin="round" />
      {/* write-protect notch */}
      <rect x="168" y="168" width="14" height="14" rx="2" fill="#111" fillOpacity=".55" />
      {/* shutter */}
      <rect x="54" y="4" width="96" height="62" fill={`url(#m${id})`} stroke="rgba(0,0,0,.3)" strokeWidth="1" />
      <rect x="116" y="14" width="20" height="42" fill="rgba(30,30,40,.8)" />
      {/* label */}
      <rect x="26" y="96" width="152" height="92" rx="3" fill={LABEL_PAPER} stroke="rgba(0,0,0,.12)" strokeWidth="1" />
      <rect x="26" y="96" width="152" height="18" fill={INK} fillOpacity=".9" />
      <text x="34" y="139" fontSize="21" fontWeight="700" fill={INK} fontFamily={font}>
        {title}
      </text>
      <text x="34" y="164" fontSize="17" fill={INK} fillOpacity=".8" fontFamily={font}>
        {subtitle}
      </text>
      <line x1="34" y1="175" x2="150" y2="175" stroke={INK} strokeOpacity=".35" />
    </svg>
  );
}
