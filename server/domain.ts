export type TeamInfo = { code: string; name: string; short: string }
export type MatchFormat = { oversPerInnings: number; inningsCount: number }

export const TEAMS: [TeamInfo, TeamInfo] = [
  { code: 'MUM', name: 'Mumbai Mavericks', short: 'Mavericks' },
  { code: 'CHE', name: 'Chennai Chargers', short: 'Chargers' },
]

export const ROSTERS: [string[], string[]] = [
  [
    'Aarav Menon',
    'Ishaan Rao',
    'Vihaan Kulkarni',
    'Rohan Iyer',
    'Kabir Deshpande',
    'Arjun Naik',
    'Neel Sharma',
    'Dev Patil',
    'Omkar Jadhav',
    'Yash Bhat',
    'Tejas Kamat',
  ],
  [
    'Aditya Verma',
    'Karan Mehta',
    'Siddharth Nair',
    'Rahul Reddy',
    'Nikhil Joshi',
    'Manav Kapoor',
    'Prithvi Shah',
    'Varun Mishra',
    'Sahil Khan',
    'Rishabh Gupta',
    'Aryan Bose',
  ],
]

export const FORMAT: MatchFormat = { oversPerInnings: 10, inningsCount: 2 }

// Roster slots 6-10 are the specialist bowlers for each team
const BOWLER_SLOTS = [6, 7, 8, 9, 10]

export type OutcomeKind = 'dot' | '1' | '2' | '3' | '4' | '6' | 'wide' | 'noball' | 'wicket'
export type WicketKind = 'bowled' | 'caught' | 'lbw'
export type ExtraKind = 'wide' | 'noball'

export type BatterCard = {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  out: boolean
  dismissal: string | null
}

export type BowlerCard = {
  name: string
  balls: number
  runs: number
  wickets: number
}

export type DeliveryChip = {
  label: string
  runs: number
  wicket: boolean
  legal: boolean
}

export type FallOfWicket = { wicket: number; score: number; over: string; batter: string }

export type ThisOver = {
  over: number
  runs: number
  legalBalls: number
  deliveries: DeliveryChip[]
  complete: boolean
}

export type InningsState = {
  number: number
  battingTeam: number
  runs: number
  wickets: number
  legalBalls: number
  extras: { wides: number; noballs: number }
  batters: BatterCard[]
  bowlers: BowlerCard[]
  strikerIdx: number
  nonStrikerIdx: number
  nextBatterIdx: number
  bowlerIdx: number
  thisOver: ThisOver
  fallOfWickets: FallOfWicket[]
  partnershipRuns: number
  partnershipBalls: number
}

export type MatchResult = { text: string; winnerIndex: number | null }

export type LivePhase = 'live' | 'innings_break' | 'match_end'

export type LiveState = {
  version: 1
  cycle: number
  phase: LivePhase
  format: MatchFormat
  teams: [TeamInfo, TeamInfo]
  rosters: [string[], string[]]
  current: InningsState
  completed: InningsState[]
  target: number | null
  result: MatchResult | null
  breakUntil: number | null
  endUntil: number | null
}

export type WicketInfo = { kind: WicketKind; batter: string; bowler: string; fielder?: string; text: string }

// ---------------------------------------------------------------------------
// Number formatting helpers
// ---------------------------------------------------------------------------

export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0
  return round2((runs * 6) / legalBalls)
}

export function economy(runs: number, balls: number): number {
  if (balls <= 0) return 0
  return round2((runs * 6) / balls)
}

// ---------------------------------------------------------------------------
// Prediction buckets
// ---------------------------------------------------------------------------

export const BUCKETS = ['0-5', '6-10', '11+'] as const
export type Bucket = (typeof BUCKETS)[number]

export function runsToBucket(runs: number): Bucket {
  if (runs <= 5) return '0-5'
  if (runs <= 10) return '6-10'
  return '11+'
}

export function pointsFor(predicted: Bucket, actual: Bucket): number {
  const p = BUCKETS.indexOf(predicted)
  const a = BUCKETS.indexOf(actual)
  if (p === a) return 10
  if (Math.abs(p - a) === 1) return 3
  return 0
}

export type PredictionWindow = { innings: number; over: number }

export function getPredictionWindow(state: LiveState): PredictionWindow | null {
  if (state.phase === 'match_end') return null
  if (state.phase === 'innings_break') {
    return { innings: state.current.number + 1, over: 1 }
  }
  const s = state.current
  // The window is the next over that has not started yet: while an over is in
  // progress (or just finished), that is the following over.
  const over = s.thisOver.deliveries.length === 0 ? s.thisOver.over : s.thisOver.over + 1
  if (over > state.format.oversPerInnings) return null
  return { innings: s.number, over }
}

export type PredictionCheck =
  | { ok: true }
  | { ok: false; status: 409 | 422; code: string; message: string }

export function checkPredictionAllowed(state: LiveState, innings: number, over: number): PredictionCheck {
  const oversTotal = state.format.oversPerInnings
  if (!Number.isInteger(innings) || !Number.isInteger(over)) {
    return { ok: false, status: 422, code: 'invalid', message: 'Innings and over must be whole numbers.' }
  }
  if (over < 1 || over > oversTotal) {
    return { ok: false, status: 422, code: 'out_of_range', message: `Over ${over} is outside this match (1–${oversTotal}).` }
  }
  if (state.phase === 'match_end') {
    return { ok: false, status: 409, code: 'closed', message: 'Predictions are closed until the next match starts.' }
  }
  if (innings < 1 || innings > state.format.inningsCount) {
    return { ok: false, status: 422, code: 'out_of_range', message: `Innings ${innings} does not exist in this match.` }
  }
  if (state.phase === 'innings_break') {
    const upcoming = state.current.number + 1
    if (innings === upcoming) return { ok: true }
    if (innings < upcoming) {
      return { ok: false, status: 409, code: 'locked', message: `Innings ${innings} is complete — those predictions are locked.` }
    }
    return { ok: false, status: 422, code: 'not_started', message: `Innings ${innings} hasn't started yet.` }
  }

  const s = state.current
  if (innings < s.number) {
    return { ok: false, status: 409, code: 'locked', message: `Innings ${innings} is complete — those predictions are locked.` }
  }
  if (innings > s.number) {
    return { ok: false, status: 422, code: 'not_started', message: `Innings ${innings} hasn't started yet.` }
  }
  const nextOver = Math.floor(s.legalBalls / 6) + 1
  if (over < nextOver) {
    return { ok: false, status: 409, code: 'locked', message: `Over ${over} has already been bowled — predictions for it are locked.` }
  }
  if (over === nextOver && s.thisOver.deliveries.length > 0 && !s.thisOver.complete) {
    return { ok: false, status: 409, code: 'locked', message: `Over ${over} has already started — predictions for it are locked.` }
  }
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Match construction
// ---------------------------------------------------------------------------

function emptyThisOver(over: number): ThisOver {
  return { over, runs: 0, legalBalls: 0, deliveries: [], complete: false }
}

export function createInningsState(battingTeam: number, rng: () => number): InningsState {
  const bowlingTeam = 1 - battingTeam
  const firstBowler = BOWLER_SLOTS[Math.floor(rng() * BOWLER_SLOTS.length)] ?? 6
  return {
    number: 1,
    battingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noballs: 0 },
    batters: ROSTERS[battingTeam].map((name) => ({
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
      dismissal: null,
    })),
    bowlers: ROSTERS[bowlingTeam].map((name) => ({ name, balls: 0, runs: 0, wickets: 0 })),
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
    bowlerIdx: firstBowler,
    thisOver: emptyThisOver(1),
    fallOfWickets: [],
    partnershipRuns: 0,
    partnershipBalls: 0,
  }
}

export function createMatchState(cycle: number, rng: () => number): LiveState {
  return {
    version: 1,
    cycle,
    phase: 'live',
    format: { ...FORMAT },
    teams: [{ ...TEAMS[0] }, { ...TEAMS[1] }],
    rosters: [[...ROSTERS[0]], [...ROSTERS[1]]],
    current: createInningsState(0, rng),
    completed: [],
    target: null,
    result: null,
    breakUntil: null,
    endUntil: null,
  }
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

export function pickOutcome(state: LiveState, rng: () => number): OutcomeKind {
  const s = state.current
  const oversTotal = state.format.oversPerInnings
  const remainingBalls = oversTotal * 6 - s.legalBalls
  const death = remainingBalls <= 18
  const weights: Record<OutcomeKind, number> = death
    ? { dot: 23, '1': 30, '2': 12, '3': 2, '4': 15, '6': 9, wide: 3.5, noball: 1.5, wicket: 5 }
    : { dot: 31, '1': 33, '2': 11, '3': 2, '4': 11, '6': 5, wide: 3, noball: 1.5, wicket: 3.5 }
  if (s.number === 2 && state.target != null) {
    const runsNeeded = state.target - s.runs
    const requiredRate = remainingBalls > 0 ? (runsNeeded * 6) / remainingBalls : 99
    if (requiredRate > 10) {
      weights['4'] *= 1.2
      weights['6'] *= 1.25
      weights.wicket *= 1.1
    }
  }
  const entries = Object.entries(weights) as [OutcomeKind, number][]
  const total = entries.reduce((sum, [, w]) => sum + w, 0)
  let roll = rng() * total
  for (const [kind, w] of entries) {
    roll -= w
    if (roll < 0) return kind
  }
  return 'dot'
}

export function pickWicketKind(rng: () => number): WicketKind {
  const roll = rng()
  if (roll < 0.4) return 'bowled'
  if (roll < 0.8) return 'caught'
  return 'lbw'
}

// T10 bowling quota: a fifth of the innings each, i.e. 2 overs (12 balls) per bowler
export const MAX_BALLS_PER_BOWLER = 12

function pickNextBowler(bowlers: BowlerCard[], currentIdx: number, rng: () => number): number {
  const eligible = BOWLER_SLOTS.filter((slot) => slot !== currentIdx && bowlers[slot].balls < MAX_BALLS_PER_BOWLER)
  if (eligible.length > 0) {
    // Least-used bowlers first so nobody is stranded above the quota at the death
    const fewest = Math.min(...eligible.map((slot) => bowlers[slot].balls))
    const candidates = eligible.filter((slot) => bowlers[slot].balls === fewest)
    return candidates[Math.floor(rng() * candidates.length)] ?? candidates[0] ?? 6
  }
  const fallback = BOWLER_SLOTS.filter((slot) => slot !== currentIdx)
  return fallback[Math.floor(rng() * fallback.length)] ?? fallback[0] ?? 6
}

export type BallDraft = {
  innings: number
  over: number
  ballInOver: number
  legal: boolean
  runs: number
  batRuns: number
  extra: ExtraKind | null
  wicket: WicketInfo | null
  batter: string
  nonStriker: string
  bowler: string
  batterRuns: number
  batterBalls: number
  battingTeam: string
  bowlingTeam: string
  score: { runs: number; wickets: number; overs: string; legalBalls: number; runRate: number }
  target: number | null
  chase: { runsNeeded: number; ballsRemaining: number; requiredRate: number | null } | null
  thisOverRuns: number
  overChips: DeliveryChip[]
  label: string
  text: string
  inningsEnded: boolean
  matchEnded: boolean
  result: MatchResult | null
}

export type SettleInfo = { innings: number; over: number; runs: number }

export type DeliveryResult = {
  next: LiveState
  ball: BallDraft
  settle: SettleInfo | null
  inningsEnded: boolean
  matchEnded: boolean
  overEnded: boolean
}

function describeBall(d: Omit<BallDraft, 'text'>, state: LiveState): string {
  const team = state.teams.find((t) => t.code === d.battingTeam)
  const teamLabel = team ? team.short : d.battingTeam
  const score = `${teamLabel} ${d.score.runs}/${d.score.wickets} (${d.score.overs})`
  if (d.wicket) {
    return `WICKET! ${d.wicket.batter} ${d.wicket.text} — bowler ${d.wicket.bowler}. ${score}.`
  }
  switch (d.label) {
    case '4':
      return `FOUR! ${d.batter} finds the boundary off ${d.bowler}. ${score}.`
    case '6':
      return `SIX! ${d.batter} clears the rope off ${d.bowler}. ${score}.`
    case '•':
      return `Dot ball: ${d.bowler} keeps ${d.batter} scoreless. ${score}.`
    case 'wd':
      return `Wide from ${d.bowler}, one extra run. ${score}.`
    case 'nb':
      return `No-ball from ${d.bowler}, one extra run. ${score}.`
    default:
      return `${d.batter} scores ${d.label} off ${d.bowler}. ${score}.`
  }
}

export function playDelivery(
  state: LiveState,
  rng: () => number,
  nowMs: number,
  timings: { inningsBreakMs: number; matchEndMs: number },
): DeliveryResult {
  const next = structuredClone(state)
  const s = next.current
  const oversTotal = next.format.oversPerInnings

  const legalBefore = s.legalBalls
  const overNumber = Math.floor(legalBefore / 6) + 1
  if (s.thisOver.complete || s.thisOver.over !== overNumber) {
    s.thisOver = emptyThisOver(overNumber)
  }

  const batter = s.batters[s.strikerIdx]
  const nonStriker = s.batters[s.nonStrikerIdx]
  const bowler = s.bowlers[s.bowlerIdx]
  const battingTeam = next.teams[s.battingTeam]
  const bowlingTeam = next.teams[1 - s.battingTeam]

  const outcome = pickOutcome(next, rng)

  let runs = 0
  let batRuns = 0
  let extra: ExtraKind | null = null
  let legal = true
  let wicket: WicketInfo | null = null
  let label = '•'

  if (outcome === 'wide') {
    runs = 1
    extra = 'wide'
    legal = false
    label = 'wd'
    s.extras.wides += 1
  } else {
    if (outcome === 'noball') {
      runs = 1
      extra = 'noball'
      legal = false
      label = 'nb'
      s.extras.noballs += 1
    } else {
      legal = true
    }
    batter.balls += 1
    if (outcome === 'dot') {
      label = '•'
    } else if (outcome === '1' || outcome === '2' || outcome === '3') {
      batRuns = Number(outcome)
      runs = batRuns
      label = outcome
    } else if (outcome === '4') {
      batRuns = 4
      runs = 4
      batter.fours += 1
      label = '4'
    } else if (outcome === '6') {
      batRuns = 6
      runs = 6
      batter.sixes += 1
      label = '6'
    } else if (outcome === 'wicket') {
      const kind = pickWicketKind(rng)
      let fielder: string | undefined
      if (kind === 'caught') {
        const fielders = next.rosters[1 - s.battingTeam]
        const candidates = fielders.map((_, i) => i).filter((i) => i !== s.bowlerIdx)
        fielder = fielders[candidates[Math.floor(rng() * candidates.length)] ?? candidates[0] ?? 0]
      }
      const dismissalText =
        kind === 'caught' ? `c ${fielder} b ${bowler.name}` : kind === 'bowled' ? `b ${bowler.name}` : `lbw b ${bowler.name}`
      batter.out = true
      batter.dismissal = dismissalText
      wicket = { kind, batter: batter.name, bowler: bowler.name, fielder, text: dismissalText }
      label = 'W'
    }
    batter.runs += batRuns
  }

  s.runs += runs
  bowler.runs += runs
  if (legal) {
    s.legalBalls += 1
    bowler.balls += 1
    s.thisOver.legalBalls += 1
  }
  s.thisOver.runs += runs
  s.partnershipRuns += runs
  if (legal) s.partnershipBalls += 1

  if (wicket) {
    s.wickets += 1
    bowler.wickets += 1
    s.fallOfWickets.push({
      wicket: s.wickets,
      score: s.runs,
      over: formatOvers(s.legalBalls),
      batter: batter.name,
    })
    s.partnershipRuns = 0
    s.partnershipBalls = 0
    if (s.wickets < 10) {
      s.strikerIdx = s.nextBatterIdx
      s.nextBatterIdx += 1
    }
  } else if (legal && (outcome === '1' || outcome === '3')) {
    const tmp = s.strikerIdx
    s.strikerIdx = s.nonStrikerIdx
    s.nonStrikerIdx = tmp
  }

  const ballInOver = legal ? ((s.legalBalls - 1) % 6) + 1 : (s.legalBalls % 6) + 1

  s.thisOver.deliveries.push({ label, runs, wicket: Boolean(wicket), legal })

  const reachedTarget = s.number === 2 && next.target != null && s.runs >= next.target
  const allOut = s.wickets >= 10
  const oversDone = s.legalBalls >= oversTotal * 6
  const inningsEnded = reachedTarget || allOut || oversDone
  const overEnded = legal && s.legalBalls % 6 === 0 && !inningsEnded

  const overRuns = s.thisOver.runs
  const overChips = s.thisOver.deliveries.map((chip) => ({ ...chip }))

  let settle: SettleInfo | null = null
  if (inningsEnded || overEnded) {
    settle = { innings: s.number, over: overNumber, runs: overRuns }
    s.thisOver.complete = true
  }

  if (overEnded) {
    const tmp = s.strikerIdx
    s.strikerIdx = s.nonStrikerIdx
    s.nonStrikerIdx = tmp
    s.bowlerIdx = pickNextBowler(s.bowlers, s.bowlerIdx, rng)
  }

  let matchEnded = false
  if (inningsEnded) {
    next.completed = [...next.completed, structuredClone(s)]
    if (s.number === 1) {
      next.target = s.runs + 1
      next.phase = 'innings_break'
      next.breakUntil = nowMs + timings.inningsBreakMs
    } else {
      matchEnded = true
      next.phase = 'match_end'
      next.endUntil = nowMs + timings.matchEndMs
      const chasing = next.teams[s.battingTeam]
      const defending = next.teams[1 - s.battingTeam]
      if (next.target != null && s.runs >= next.target) {
        next.result = {
          text: `${chasing.name} won by ${10 - s.wickets} ${10 - s.wickets === 1 ? 'wicket' : 'wickets'}`,
          winnerIndex: s.battingTeam,
        }
      } else if (next.target != null && s.runs === next.target - 1) {
        next.result = { text: 'Match tied', winnerIndex: null }
      } else {
        const margin = (next.target ?? s.runs + 1) - 1 - s.runs
        next.result = {
          text: `${defending.name} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`,
          winnerIndex: 1 - s.battingTeam,
        }
      }
    }
  }

  const ballsRemaining = oversTotal * 6 - s.legalBalls
  const chase =
    s.number === 2 && next.target != null
      ? {
          runsNeeded: Math.max(0, next.target - s.runs),
          ballsRemaining: Math.max(0, ballsRemaining),
          requiredRate:
            ballsRemaining > 0 ? round2((Math.max(0, next.target - s.runs) * 6) / ballsRemaining) : null,
        }
      : null

  const draft: Omit<BallDraft, 'text'> = {
    innings: s.number,
    over: overNumber,
    ballInOver,
    legal,
    runs,
    batRuns,
    extra,
    wicket,
    batter: batter.name,
    nonStriker: nonStriker.name,
    bowler: bowler.name,
    batterRuns: batter.runs,
    batterBalls: batter.balls,
    battingTeam: battingTeam.code,
    bowlingTeam: bowlingTeam.code,
    score: {
      runs: s.runs,
      wickets: s.wickets,
      overs: formatOvers(s.legalBalls),
      legalBalls: s.legalBalls,
      runRate: runRate(s.runs, s.legalBalls),
    },
    target: next.target,
    chase,
    thisOverRuns: overRuns,
    overChips,
    label,
    inningsEnded,
    matchEnded,
    result: matchEnded ? next.result : null,
  }

  return {
    next,
    ball: { ...draft, text: describeBall(draft, next) },
    settle,
    inningsEnded,
    matchEnded,
    overEnded,
  }
}

// ---------------------------------------------------------------------------
// Public match payload (what the app renders)
// ---------------------------------------------------------------------------

export type ScorecardBattingRow = {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  out: boolean
  dismissal: string | null
}

export type ScorecardBowlingRow = {
  name: string
  balls: number
  overs: string
  runs: number
  wickets: number
  economy: number
}

export type ScorecardInnings = {
  innings: number
  teamCode: string
  teamName: string
  runs: number
  wickets: number
  overs: string
  legalBalls: number
  runRate: number
  extras: { wides: number; noballs: number; total: number }
  batting: ScorecardBattingRow[]
  didNotBat: string[]
  bowling: ScorecardBowlingRow[]
  fallOfWickets: FallOfWicket[]
}

export type SummaryRecord = {
  innings: number
  summary: string
  highlights: string[]
  source: string
}

export type PublicMatch = {
  id: string
  name: string
  venue: string
  formatLabel: string
  oversPerInnings: number
  phase: LivePhase
  status: LivePhase
  cycle: number
  teams: [TeamInfo, TeamInfo]
  battingTeam: number
  bowlingTeam: number
  innings: number
  score: { runs: number; wickets: number; overs: string; legalBalls: number; runRate: number }
  extras: { wides: number; noballs: number; total: number }
  target: number | null
  chase: { runsNeeded: number; ballsRemaining: number; requiredRate: number | null } | null
  thisOver: ThisOver
  striker: (ScorecardBattingRow & { onStrike: true }) | null
  nonStriker: (ScorecardBattingRow & { onStrike: false }) | null
  bowler: ScorecardBowlingRow & { wickets: number }
  partnership: { runs: number; balls: number }
  scorecard: ScorecardInnings[]
  result: MatchResult | null
  breakUntil: number | null
  endUntil: number | null
  summaries: SummaryRecord[]
  predictionWindow: PredictionWindow | null
  latestSeq: number
  updatedAt: string
}

export function toScorecard(innings: InningsState, teams: [TeamInfo, TeamInfo]): ScorecardInnings {
  const team = teams[innings.battingTeam]
  const activePair = new Set([innings.strikerIdx, innings.nonStrikerIdx])
  const batters = innings.batters
  const batting: ScorecardBattingRow[] = []
  const didNotBat: string[] = []
  batters.forEach((b, index) => {
    const batted = b.balls > 0 || b.out || activePair.has(index)
    if (!batted) {
      didNotBat.push(b.name)
      return
    }
    batting.push({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.balls > 0 ? round2((b.runs * 100) / b.balls) : 0,
      out: b.out,
      dismissal: b.dismissal,
    })
  })
  const bowling: ScorecardBowlingRow[] = innings.bowlers
    .filter((b) => b.balls > 0 || b.runs > 0)
    .map((b) => ({
      name: b.name,
      balls: b.balls,
      overs: formatOvers(b.balls),
      runs: b.runs,
      wickets: b.wickets,
      economy: economy(b.runs, b.balls),
    }))
  return {
    innings: innings.number,
    teamCode: team.code,
    teamName: team.name,
    runs: innings.runs,
    wickets: innings.wickets,
    overs: formatOvers(innings.legalBalls),
    legalBalls: innings.legalBalls,
    runRate: runRate(innings.runs, innings.legalBalls),
    extras: {
      wides: innings.extras.wides,
      noballs: innings.extras.noballs,
      total: innings.extras.wides + innings.extras.noballs,
    },
    batting,
    didNotBat,
    bowling,
    fallOfWickets: innings.fallOfWickets.map((f) => ({ ...f })),
  }
}

function batterRow(innings: InningsState, index: number): ScorecardBattingRow {
  const b = innings.batters[index]
  return {
    name: b.name,
    runs: b.runs,
    balls: b.balls,
    fours: b.fours,
    sixes: b.sixes,
    strikeRate: b.balls > 0 ? round2((b.runs * 100) / b.balls) : 0,
    out: b.out,
    dismissal: b.dismissal,
  }
}

export function buildPublicMatch(input: {
  id: string
  name: string
  venue: string
  state: LiveState
  latestSeq: number
  summaries: SummaryRecord[]
  now: number
}): PublicMatch {
  const { state } = input
  const s = state.current
  const oversTotal = state.format.oversPerInnings
  const inningsArr = state.phase === 'live' ? [...state.completed, s] : state.completed
  const strikerBase = s.wickets < 10 ? s.batters[s.strikerIdx] : null
  const nonStrikerBase = s.wickets < 10 ? s.batters[s.nonStrikerIdx] : null
  const bowlerCard = s.bowlers[s.bowlerIdx]
  const ballsRemaining = Math.max(0, oversTotal * 6 - s.legalBalls)
  const chase =
    s.number === 2 && state.target != null
      ? {
          runsNeeded: Math.max(0, state.target - s.runs),
          ballsRemaining,
          requiredRate: ballsRemaining > 0 ? round2((Math.max(0, state.target - s.runs) * 6) / ballsRemaining) : null,
        }
      : null

  return {
    id: input.id,
    name: input.name,
    venue: input.venue,
    formatLabel: `T${oversTotal} · ${oversTotal} overs a side`,
    oversPerInnings: oversTotal,
    phase: state.phase,
    status: state.phase,
    cycle: state.cycle,
    teams: [{ ...state.teams[0] }, { ...state.teams[1] }],
    battingTeam: s.battingTeam,
    bowlingTeam: 1 - s.battingTeam,
    innings: s.number,
    score: {
      runs: s.runs,
      wickets: s.wickets,
      overs: formatOvers(s.legalBalls),
      legalBalls: s.legalBalls,
      runRate: runRate(s.runs, s.legalBalls),
    },
    extras: {
      wides: s.extras.wides,
      noballs: s.extras.noballs,
      total: s.extras.wides + s.extras.noballs,
    },
    target: state.target,
    chase,
    thisOver: structuredClone(s.thisOver),
    striker: strikerBase ? { ...batterRow(s, s.strikerIdx), onStrike: true } : null,
    nonStriker: nonStrikerBase ? { ...batterRow(s, s.nonStrikerIdx), onStrike: false } : null,
    bowler: {
      name: bowlerCard.name,
      balls: bowlerCard.balls,
      overs: formatOvers(bowlerCard.balls),
      runs: bowlerCard.runs,
      wickets: bowlerCard.wickets,
      economy: economy(bowlerCard.runs, bowlerCard.balls),
    },
    partnership: { runs: s.partnershipRuns, balls: s.partnershipBalls },
    scorecard: inningsArr.map((inn) => toScorecard(inn, state.teams)),
    result: state.result,
    breakUntil: state.breakUntil,
    endUntil: state.endUntil,
    summaries: input.summaries.filter((x) => x.innings <= Math.max(s.number, state.completed.length)),
    predictionWindow: getPredictionWindow(state),
    latestSeq: input.latestSeq,
    updatedAt: new Date(input.now).toISOString(),
  }
}

export type BallEvent = BallDraft & {
  type: 'ball'
  seq: number
  matchId: string
  cycle: number
  commentary: string | null
  commentarySource: 'ai' | 'rules' | null
  createdAt: string
}
