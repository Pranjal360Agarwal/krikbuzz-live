'use client'

import { useLayoutEffect, useRef } from 'react'
import type { ThisOver } from '@/lib/types'
import { cn } from '@/lib/utils'

export function outcomeChipClass(label: string, wicket: boolean): string {
  if (wicket || label === 'W') return 'border-destructive bg-destructive text-destructive-foreground'
  if (label === '4' || label === '6') return 'border-primary bg-primary text-primary-foreground'
  if (label === 'wd' || label === 'nb') return 'border-dashed border-mint/70 bg-mint/10 text-mint'
  if (label === '•') return 'border-input bg-background/60 text-foreground/80'
  return 'border-border bg-secondary text-foreground'
}

const BASE_CHIP =
  'grid shrink-0 place-items-center rounded-full border font-display font-bold leading-none tabular'

function spokenLabel(label: string, wicket: boolean): string {
  if (wicket || label === 'W') return 'wicket'
  if (label === '•') return 'dot ball'
  if (label === 'wd') return 'wide'
  if (label === 'nb') return 'no ball'
  return `${label} run${label === '1' ? '' : 's'}`
}

export function OutcomeChip({
  label,
  wicket,
  size = 'md',
  animate = false,
  className,
}: {
  label: string
  wicket: boolean
  size?: 'sm' | 'md'
  animate?: boolean
  className?: string
}) {
  return (
    <span
      className={cn(
        BASE_CHIP,
        size === 'md' ? 'size-9 text-base' : 'size-7 text-xs',
        outcomeChipClass(label, wicket),
        animate && 'animate-chip-pop',
        className,
      )}
      aria-label={spokenLabel(label, wicket)}
    >
      {label}
    </span>
  )
}

export function OverTicker({
  thisOver,
  oversTotal,
  latestSeq,
}: {
  thisOver: ThisOver
  oversTotal: number
  latestSeq: number
}) {
  const deliveries = thisOver.deliveries
  const spoken = deliveries.length
    ? deliveries.map((chip) => spokenLabel(chip.label, chip.wicket)).join(', ')
    : 'no balls bowled yet'
  const rowRef = useRef<HTMLDivElement | null>(null)

  // Keep the newest delivery visible when the strip overflows on narrow screens.
  useLayoutEffect(() => {
    const row = rowRef.current
    if (row) row.scrollLeft = row.scrollWidth
  }, [latestSeq, deliveries.length])

  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Over {Math.min(thisOver.over, oversTotal)}
          {thisOver.complete ? ' · complete' : ' · in progress'}
        </p>
        <div
          ref={rowRef}
          className="no-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-1"
          role="group"
          aria-label={`Over ${thisOver.over} deliveries: ${spoken}`}
        >
          {deliveries.length === 0 ? (
            <span className="text-xs text-muted-foreground">First ball coming up…</span>
          ) : (
            deliveries.map((chip, index) => (
              <OutcomeChip
                key={index === deliveries.length - 1 ? `latest-${latestSeq}` : `chip-${index}`}
                label={chip.label}
                wicket={chip.wicket}
                animate={index === deliveries.length - 1}
              />
            ))
          )}
        </div>
      </div>
      {deliveries.length > 0 ? (
        <div className="shrink-0 text-right">
          <p className="font-display text-3xl font-extrabold leading-none tabular">{thisOver.runs}</p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">this over</p>
        </div>
      ) : null}
    </div>
  )
}
