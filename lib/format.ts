import type { Bucket } from './types'

export const BUCKET_OPTIONS: { value: Bucket; label: string; hint: string }[] = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { value: '6-10', label: '6–10 runs', hint: 'Steady scoring' },
  { value: '11+', label: '11+ runs', hint: 'Big over' },
]

export const BUCKET_POINTS_EXACT = 10
export const BUCKET_POINTS_NEAR = 3

export function bucketOf(runs: number): Bucket {
  if (runs <= 5) return '0-5'
  if (runs <= 10) return '6-10'
  return '11+'
}

export function bucketLabel(bucket: string): string {
  return BUCKET_OPTIONS.find((option) => option.value === bucket)?.label ?? bucket
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function formatRate(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toFixed(2)
}

/** Format a timestamp as a local clock time, e.g. 14:05 */
export function formatClock(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** "over 3.4" label for a ball event */
export function ballOverLabel(ball: { over: number; ballInOver: number; extra: 'wide' | 'noball' | null }): string {
  if (ball.extra === 'wide') return `${ball.over}.${ball.ballInOver}wd`
  if (ball.extra === 'noball') return `${ball.over}.${ball.ballInOver}nb`
  return `${ball.over}.${ball.ballInOver}`
}

export function ordinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}

export function scoreLine(teamShort: string, runs: number, wickets: number, overs: string): string {
  return `${teamShort} ${runs}/${wickets} (${overs})`
}
