// REFERENCE CODE from the approved Magic Patterns prototype. Port into frontend/src/components/.
import React from 'react'

/**
 * Buttons for cream paper panels (dialogs and the editor's paper panel).
 * The primary uses #a8321c, not the tomato of the shared Btn: white on tomato (#d8452a) is 4.4:1,
 * below the 4.5:1 AA minimum for 12px text. White on #a8321c is 6.7:1.
 * Focus ring on paper comes from the `.on-paper` class in tokens.css (ink ring, about 14:1).
 */
export function DialogBtn({
  children,
  variant = 'primary',
  onClick,
  disabled,
  type = 'button',
  className = '',
}: {
  children: React.ReactNode
  variant?: 'primary' | 'ghost'
  onClick?: () => void
  disabled?: boolean
  type?: 'button' | 'submit'
  className?: string
}) {
  const v =
    variant === 'primary'
      ? 'bg-[#a8321c] text-white shadow-[4px_4px_0_#2b2118] enabled:hover:translate-x-[2px] enabled:hover:translate-y-[2px] enabled:hover:shadow-[2px_2px_0_#2b2118]'
      : 'border-2 border-ink bg-transparent text-ink enabled:hover:bg-ink enabled:hover:text-paper'
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 px-6 py-2.5 font-mono text-xs font-medium uppercase tracking-widest motion-safe:transition disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`}
    >
      {children}
    </button>
  )
}
