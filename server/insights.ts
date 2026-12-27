import type {
  BallEvent,
  FallOfWicket,
  PublicMatch,
  ScorecardBattingRow,
  ScorecardBowlingRow,
  ScorecardInnings,
  TeamInfo,
} from './domain'
import { formatOvers } from './domain'

// ---------------------------------------------------------------------------
// Shared insight types
// ---------------------------------------------------------------------------

export type LeaderboardRow = {
  rank: number
  userId: string
  name: string
  points: number
  exact: number
  near: number
  predictions: number
}

export type OverTotal = { innings: number; over: number; runs: number }

export type RecentBall = {
  seq: number
  over: string
  label: string
  text: string
  commentary: string | null
  wicket: boolean
}

export type FactsInnings = {
  number: number
  team: string
  teamCode: string
  runs: number
  wickets: number
  overs: string
  runRate: number
  extras: { wides: number; noballs: number; total: number }
  batting: ScorecardBattingRow[]
  bowling: ScorecardBowlingRow[]
  fallOfWickets: FallOfWicket[]
}

export type MatchFacts = {
  match: {
    name: string
    venue: string
    format: string
    phase: string
    oversPerInnings: number
    totalBalls: number
    teams: TeamInfo[]
    result: string | null
  }
  innings: FactsInnings[]
  live: {
    innings: number
    battingTeam: string
    battingTeamCode: string
    bowlingTeam: string
    bowlingTeamCode: string
    runs: number
    wickets: number
    overs: string
    legalBalls: number
    runRate: number
    inningsBallsLeft: number
    inningsOversLeft: string
    target: number | null
    chase: { runsNeeded: number; ballsRemaining: number; requiredRate: number | null } | null
    striker: { name: string; runs: number; balls: number; fours: number; sixes: number } | null
    nonStriker: { name: string; runs: number; balls: number; fours: number; sixes: number } | null
    bowler: { name: string; overs: string; runs: number; wickets: number; economy: number }
    thisOver: { over: number; runs: number; deliveries: string[] }
    partnership: { runs: number; balls: number }
    lastBall: { over: string; text: string } | null
    lastWicket: {
      innings: number
      team: string
      batter: string
      dismissal: string | null
      wicket: number
      score: number
      over: string
    } | null
  }
  topScorers: { name: string; team: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number; out: boolean }[]
  topWicketTakers: { name: string; team: string; wickets: number; runs: number; balls: number; overs: string; economy: number }[]
  boundaries: { fours: number; sixes: number }
  recentBalls: { over: string; text: string; label: string }[]
  overTotals: OverTotal[]
  leaderboard: LeaderboardRow[]
  summaries: { innings: number; summary: string }[]
}

export const ASK_REFUSAL =
  'I can only answer questions that this match\'s live data can support. Try "What\'s the score?", "Who is the top scorer?", "What happened on the last ball?" or "Who leads the prediction table?"'

// ---------------------------------------------------------------------------
// Grounding guard: every number in an AI answer must exist in the match facts
// ---------------------------------------------------------------------------

function collectNumbers(value: unknown, out: Set<number>): void {
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.add(Math.round(value * 100) / 100)
    return
  }
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\d+(?:\.\d+)?/g)) {
      out.add(Math.round(Number(match[0]) * 100) / 100)
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectNumbers(item, out)
    return
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectNumbers(item, out)
  }
}

export function numbersGrounded(text: string, source: unknown): boolean {
  const allowed = new Set<number>()
  collectNumbers(source, allowed)
  const allowedList = [...allowed]
  for (const match of text.matchAll(/\d+(?:\.\d+)?/g)) {
    const n = Number(match[0])
    const ok = allowedList.some(
      (a) =>
        Math.abs(a - n) < 0.011 ||
        Math.abs(Math.round(a * 10) / 10 - n) < 1e-9 ||
        Math.abs(Math.round(a) - n) < 1e-9,
    )
    if (!ok) return false
  }
  return true
}

// ---------------------------------------------------------------------------
// Facts builder
// ---------------------------------------------------------------------------

function toFactsInnings(inn: ScorecardInnings): FactsInnings {
  return {
    number: inn.innings,
    team: inn.teamName,
    teamCode: inn.teamCode,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: inn.overs,
    runRate: inn.runRate,
    extras: { ...inn.extras },
    batting: inn.batting.map((b) => ({ ...b })),
    bowling: inn.bowling.map((b) => ({ ...b })),
    fallOfWickets: inn.fallOfWickets.map((f) => ({ ...f })),
  }
}

export function buildFacts(input: {
  match: PublicMatch
  recentBalls: RecentBall[]
  leaderboard: LeaderboardRow[]
  overTotals: OverTotal[]
}): MatchFacts {
  const { match } = input
  const innings = match.scorecard.map(toFactsInnings)
  const current = match.scorecard[match.scorecard.length - 1]
  const currentFacts = innings[innings.length - 1]

  const battingTeam = match.teams[match.battingTeam]
  const bowlingTeam = match.teams[match.bowlingTeam]

  const scorerMap = new Map<string, MatchFacts['topScorers'][number]>()
  const bowlerMap = new Map<string, MatchFacts['topWicketTakers'][number]>()
  let fours = 0
  let sixes = 0
  let lastWicket: MatchFacts['live']['lastWicket'] = null

  for (const inn of innings) {
    const bowlingTeamInfo = match.teams.find((t) => t.code !== inn.teamCode)
    for (const b of inn.batting) {
      fours += b.fours
      sixes += b.sixes
      const existing = scorerMap.get(b.name)
      if (existing) {
        existing.runs += b.runs
        existing.balls += b.balls
        existing.fours += b.fours
        existing.sixes += b.sixes
        existing.out = existing.out || b.out
      } else {
        scorerMap.set(b.name, {
          name: b.name,
          team: inn.teamCode,
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
          strikeRate: b.balls > 0 ? Math.round((b.runs * 100) / b.balls * 100) / 100 : 0,
          out: b.out,
        })
      }
    }
    for (const b of inn.bowling) {
      const existing = bowlerMap.get(b.name)
      if (existing) {
        existing.wickets += b.wickets
        existing.runs += b.runs
        existing.balls += b.balls
      } else {
        bowlerMap.set(b.name, {
          name: b.name,
          team: bowlingTeamInfo?.code ?? '—',
          wickets: b.wickets,
          runs: b.runs,
          balls: b.balls,
          overs: b.overs,
          economy: b.economy,
        })
      }
    }
    if (inn.fallOfWickets.length > 0) {
      const last = inn.fallOfWickets[inn.fallOfWickets.length - 1]
      const dismissal = inn.batting.find((b) => b.name === last.batter)?.dismissal ?? null
      lastWicket = {
        innings: inn.number,
        team: inn.teamCode,
        batter: last.batter,
        dismissal,
        wicket: last.wicket,
        score: last.score,
        over: last.over,
      }
    }
  }

  for (const scorer of scorerMap.values()) {
    if (scorer.balls > 0) scorer.strikeRate = Math.round((scorer.runs * 100) / scorer.balls * 100) / 100
  }
  for (const bowler of bowlerMap.values()) {
    bowler.overs = formatOvers(bowler.balls)
    bowler.economy = bowler.balls > 0 ? Math.round(((bowler.runs * 6) / bowler.balls) * 100) / 100 : 0
  }

  const topScorers = [...scorerMap.values()].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls || b.sixes - a.sixes,
  )
  const topWicketTakers = [...bowlerMap.values()].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs || a.balls - b.balls,
  )

  const latest = input.recentBalls[0]

  return {
    match: {
      name: match.name,
      venue: match.venue,
      format: match.formatLabel,
      phase: match.phase,
      oversPerInnings: match.oversPerInnings,
      totalBalls: match.oversPerInnings * 6,
      teams: match.teams.map((t) => ({ ...t })),
      result: match.result?.text ?? null,
    },
    innings,
    live: {
      innings: currentFacts?.number ?? match.innings,
      battingTeam: battingTeam.name,
      battingTeamCode: battingTeam.code,
      bowlingTeam: bowlingTeam.name,
      bowlingTeamCode: bowlingTeam.code,
      runs: current?.runs ?? match.score.runs,
      wickets: current?.wickets ?? match.score.wickets,
      overs: current?.overs ?? match.score.overs,
      legalBalls: current?.legalBalls ?? match.score.legalBalls,
      runRate: current?.runRate ?? match.score.runRate,
      inningsBallsLeft: Math.max(
        0,
        match.oversPerInnings * 6 - (current?.legalBalls ?? match.score.legalBalls),
      ),
      inningsOversLeft: formatOvers(
        Math.max(0, match.oversPerInnings * 6 - (current?.legalBalls ?? match.score.legalBalls)),
      ),
      target: match.target,
      chase: match.chase ? { ...match.chase } : null,
      striker: match.striker
        ? {
            name: match.striker.name,
            runs: match.striker.runs,
            balls: match.striker.balls,
            fours: match.striker.fours,
            sixes: match.striker.sixes,
          }
        : null,
      nonStriker: match.nonStriker
        ? {
            name: match.nonStriker.name,
            runs: match.nonStriker.runs,
            balls: match.nonStriker.balls,
            fours: match.nonStriker.fours,
            sixes: match.nonStriker.sixes,
          }
        : null,
      bowler: { ...match.bowler },
      thisOver: {
        over: match.thisOver.over,
        runs: match.thisOver.runs,
        deliveries: match.thisOver.deliveries.map((d) => d.label),
      },
      partnership: { ...match.partnership },
      lastBall: latest ? { over: `${latest.over}`, text: latest.commentary ?? latest.text } : null,
      lastWicket,
    },
    topScorers,
    topWicketTakers,
    boundaries: { fours, sixes },
    recentBalls: input.recentBalls.map((b) => ({ over: b.over, text: b.commentary ?? b.text, label: b.label })),
    overTotals: input.overTotals.map((o) => ({ ...o })),
    leaderboard: input.leaderboard.map((r) => ({ ...r })),
    summaries: match.summaries.map((s) => ({ innings: s.innings, summary: s.summary })),
  }
}

// ---------------------------------------------------------------------------
// Deterministic, grounded answers (used first, and as the fallback whenever
// the LLM is unavailable or its answer cannot be verified against the facts)
// ---------------------------------------------------------------------------

function teamShort(facts: MatchFacts, code: string): string {
  return facts.match.teams.find((t) => t.code === code)?.short ?? code
}

function rr(value: number): string {
  return value.toFixed(2)
}

function inningsLine(inn: FactsInnings): string {
  return `${inn.team} ${inn.runs}/${inn.wickets} (${inn.overs} overs)`
}

export function answerFromFacts(question: string, facts: MatchFacts): { answer: string; intent: string } | null {
  const q = ` ${question
    .toLowerCase()
    .replace(/[^a-z0-9+\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `
  const live = facts.live
  const phase = facts.match.phase
  const current = facts.innings[facts.innings.length - 1]
  const first = facts.innings[0]
  const otherTeamShort = teamShort(facts, facts.match.teams.find((t) => t.code !== current.teamCode)?.code ?? '')
  // Innings 2: the side batting now is chasing. During the break: the other side will chase.
  const chasingTeam = current.number === 2 ? current.team : otherTeamShort
  const has = (re: RegExp) => re.test(q)

  // Prediction leaderboard
  if (
    has(/\b(leaderboard|predictor|prediction (leader|leaders|table|standings|rank)|top predictor|most points|point table)\b/) ||
    (has(/\bpredict/) && has(/\b(lead|leads|leading|top|most|rank|winning|points)\b/))
  ) {
    if (facts.leaderboard.length === 0) {
      return {
        intent: 'leaderboard',
        answer:
          'No prediction points are on the board yet. Every over is open to predict before it starts — call a bucket and you could be first on the leaderboard.',
      }
    }
    const top = facts.leaderboard
      .slice(0, 3)
      .map((r) => `${r.name} (${r.points} pts)`)
      .join(', ')
    return { intent: 'leaderboard', answer: `Prediction leaderboard: ${top}.` }
  }

  // Top scorer
  if (
    has(/\b(top scor|highest scor|most runs|leading run|top run|most fifties|orange cap|best (batter|batsman|batting))/) ||
    (has(/\bwho\b/) && has(/\bruns\b/) && has(/\b(most|top|highest|lead|leads|leading)\b/)) ||
    has(/\bwho (has |is )?(scored|scoring) the most\b/)
  ) {
    const top = facts.topScorers[0]
    if (!top || top.balls === 0) {
      return { intent: 'top_scorer', answer: 'No batter has faced a ball yet in this match.' }
    }
    return {
      intent: 'top_scorer',
      answer: `${top.name} of ${teamShort(facts, top.team)} leads the run-scoring with ${top.runs} runs from ${top.balls} balls (strike rate ${rr(top.strikeRate)}).`,
    }
  }

  // Top wicket taker
  if (
    has(/\b(top wicket|most wickets|leading wicket|most wicket|best bowl|top bowl|purple cap)/) ||
    (has(/\bwho\b/) && has(/\b(most|top|leading)\b/) && has(/\bwickets?\b/))
  ) {
    const top = facts.topWicketTakers.find((b) => b.wickets > 0)
    if (!top) {
      return { intent: 'top_wickets', answer: 'No wickets have been taken yet in this match.' }
    }
    return {
      intent: 'top_wickets',
      answer: `${top.name} of ${teamShort(facts, top.team)} leads the wicket-taking with ${top.wickets}/${top.runs} from ${top.overs} overs.`,
    }
  }

  // Result
  if (has(/\b(who won|who wins|who is winning|final result|match result|the result|final score|predict the winner)\b/)) {
    if (facts.match.result) {
      return {
        intent: 'result',
        answer: `Match result: ${facts.match.result}. ${facts.innings.map(inningsLine).join(', ')}.`,
      }
    }
    if (phase === 'live' && live.chase) {
      return {
        intent: 'result',
        answer: `No result yet — ${chasingTeam} need ${live.chase.runsNeeded} runs from ${live.chase.ballsRemaining} balls.`,
      }
    }
    return { intent: 'result', answer: 'No result yet — this match is still in progress.' }
  }

  // Target / chase / required rate
  if (has(/\b(target|required rate|req rate|to win|need to win|how many (do|does|runs).*(need|to win)|the chase|what do .* need)\b/)) {
    if (facts.match.result && phase === 'match_end') {
      return { intent: 'target', answer: `The chase is over: ${facts.match.result}.` }
    }
    if (live.target == null) {
      return {
        intent: 'target',
        answer: `There is no target yet — ${live.battingTeam} are setting a score at ${live.runs}/${live.wickets} after ${live.overs} overs.`,
      }
    }
    if (phase === 'innings_break') {
      return {
        intent: 'target',
        answer: `${chasingTeam} need ${live.target} to win from ${facts.match.totalBalls} balls (${facts.match.oversPerInnings} overs).`,
      }
    }
    if (live.chase) {
      return {
        intent: 'target',
        answer: `${chasingTeam} need ${live.chase.runsNeeded} runs from ${live.chase.ballsRemaining} balls to reach ${live.target}${
          live.chase.requiredRate != null ? ` — required rate ${rr(live.chase.requiredRate)} an over` : ''
        }.`,
      }
    }
  }

  // Score
  if (
    has(/\b(the score|current score|what.*score|scorecard|score\?|how many runs|what are .* on|what.*total|how.*they doing|what.*(the )?position)\b/) ||
    /\bscore\b/.test(q)
  ) {
    if (phase === 'match_end' && facts.match.result) {
      return {
        intent: 'score',
        answer: `Match over: ${facts.match.result}. Final scores — ${facts.innings.map(inningsLine).join(', ')}.`,
      }
    }
    if (phase === 'innings_break') {
      return {
        intent: 'score',
        answer: `${first.team} posted ${first.runs}/${first.wickets} in ${first.overs} overs (run rate ${rr(first.runRate)}). ${chasingTeam} need ${live.target} to win from ${facts.match.totalBalls} balls.`,
      }
    }
    let answer = `${live.battingTeam} are ${live.runs}/${live.wickets} after ${live.overs} overs, scoring at ${rr(live.runRate)} an over.`
    if (live.chase && live.target != null) {
      answer += ` Chasing ${live.target}, they need ${live.chase.runsNeeded} from ${live.chase.ballsRemaining} balls${
        live.chase.requiredRate != null ? ` (required rate ${rr(live.chase.requiredRate)})` : ''
      }.`
    } else {
      answer += ' They are batting first.'
    }
    return { intent: 'score', answer }
  }

  // Who is batting
  if (has(/\b(who.*(batting|striker|on strike|at the crease)|striker|non.?striker|the batsmen|the batters)\b/)) {
    if (phase !== 'live') {
      return {
        intent: 'who_batting',
        answer: `Innings ${current.number} is complete, so nobody is at the crease right now — ${current.team} finished on ${current.runs}/${current.wickets}.`,
      }
    }
    if (!live.striker || !live.nonStriker) {
      return { intent: 'who_batting', answer: `${live.battingTeam} are all out for ${live.runs}.` }
    }
    return {
      intent: 'who_batting',
      answer: `${live.striker.name} is on strike on ${live.striker.runs} from ${live.striker.balls}, with ${live.nonStriker.name} at the other end on ${live.nonStriker.runs} from ${live.nonStriker.balls}.`,
    }
  }

  // Who is bowling
  if (has(/\b(who.*bowl|current bowler|who is bowling|bowling figures|the bowler)/)) {
    if (phase !== 'live') {
      return {
        intent: 'who_bowling',
        answer: `The last bowler used was ${live.bowler.name}, who finished with ${live.bowler.wickets}/${live.bowler.runs} from ${live.bowler.overs} overs.`,
      }
    }
    return {
      intent: 'who_bowling',
      answer: `${live.bowler.name} is bowling: ${live.bowler.wickets}/${live.bowler.runs} from ${live.bowler.overs} overs (economy ${rr(live.bowler.economy)}).`,
    }
  }

  // Last wicket
  if (has(/\b(last wicket|latest wicket|recent wicket|who got out|who was out|how did .* (get|got) out|wicket.*(last|latest))\b/)) {
    const w = live.lastWicket
    if (!w) return { intent: 'last_wicket', answer: 'No wickets have fallen yet in this match.' }
    return {
      intent: 'last_wicket',
      answer: `The last wicket was ${w.batter}${w.dismissal ? ` (${w.dismissal})` : ''} — wicket ${w.wicket} for ${teamShort(facts, w.team)}, with the score on ${w.score}/${w.wicket} in over ${w.over}.`,
    }
  }

  // Last ball
  if (has(/\b(last ball|previous ball|latest ball|last delivery|what (just )?happened|most recent ball)\b/)) {
    const last = facts.recentBalls[0]
    if (!last) return { intent: 'last_ball', answer: 'No balls have been bowled yet in this match.' }
    return { intent: 'last_ball', answer: `Last ball (over ${last.over}): ${last.text}` }
  }

  // Boundaries
  if (
    has(/\b(boundar(y|ies)|fours|sixes|who.*(hit|has hit).*(four|six))/) ||
    has(/\b(fours and sixes|sixes and fours)\b/)
  ) {
    const sixLeader = [...facts.topScorers].sort((a, b) => b.sixes - a.sixes)[0]
    const fourLeader = [...facts.topScorers].sort((a, b) => b.fours - a.fours)[0]
    let answer = `${facts.boundaries.fours} fours and ${facts.boundaries.sixes} sixes have been hit in this match so far.`
    if (fourLeader && fourLeader.fours > 0) answer += ` ${fourLeader.name} has the most fours (${fourLeader.fours}).`
    if (sixLeader && sixLeader.sixes > 0) answer += ` ${sixLeader.name} has the most sixes (${sixLeader.sixes}).`
    return { intent: 'boundaries', answer }
  }

  // Extras
  if (has(/\b(extras|wides|wide balls|no.?balls)\b/)) {
    const e = current.extras
    return {
      intent: 'extras',
      answer: `Innings ${current.number}: ${e.total} extras so far — ${e.wides} wides and ${e.noballs} no-balls.`,
    }
  }

  // Last over
  if (has(/\b(last over|previous over|last few balls)\b/)) {
    const extrasForInnings = facts.overTotals.filter((o) => o.innings === current.number)
    const last = extrasForInnings[extrasForInnings.length - 1]
    if (!last) return { intent: 'last_over', answer: 'No completed overs yet in this innings.' }
    return {
      intent: 'last_over',
      answer: `The last completed over was over ${last.over} of innings ${current.number}: ${last.runs} runs for ${current.team}.`,
    }
  }

  // Runs in a specific over
  const overMatch = /\bover (\d+)\b/.exec(q)
  if (overMatch) {
    const n = Number(overMatch[1])
    const found = facts.overTotals.find((o) => o.innings === current.number && o.over === n)
    if (found) {
      return {
        intent: 'over_runs',
        answer: `Over ${n} of innings ${current.number}: ${found.runs} runs for ${current.team}.`,
      }
    }
    const nextOver = Math.floor(live.legalBalls / 6) + 1
    if (phase === 'live' && n >= nextOver) {
      return { intent: 'over_runs', answer: `Over ${n} has not been bowled yet.` }
    }
    return { intent: 'over_runs', answer: `No runs are recorded for over ${n} in innings ${current.number}.` }
  }

  // Partnership
  if (has(/\b(partnership|stand|together)\b/)) {
    if (!live.striker || !live.nonStriker) {
      return { intent: 'partnership', answer: 'No partnership is in progress right now.' }
    }
    return {
      intent: 'partnership',
      answer: `${live.striker.name} and ${live.nonStriker.name} have put on ${live.partnership.runs} runs from ${live.partnership.balls} balls together.`,
    }
  }

  // Balls left
  if (has(/\b(balls left|balls remaining|overs left|overs remaining|how many balls)\b/)) {
    if (phase !== 'live') {
      return { intent: 'balls_left', answer: 'That innings is complete — the next innings starts after the break.' }
    }
    return {
      intent: 'balls_left',
      answer: `Innings ${live.innings} has ${live.inningsBallsLeft} balls left (${live.inningsOversLeft} overs).`,
    }
  }

  // First innings summary
  if (has(/\b(first innings|1st innings|innings break)\b/)) {
    const s = facts.summaries.find((x) => x.innings === 1)
    if (s) return { intent: 'first_innings', answer: s.summary }
    if (first) return { intent: 'first_innings', answer: `Innings 1 is still in progress: ${inningsLine(first)}.` }
  }

  // Match summary
  if (has(/\b(summar|catch me up|what.*(going on|happening)|match update|overview|recap|update me|what did i miss)/)) {
    if (phase === 'match_end' && facts.match.result) {
      return {
        intent: 'summary',
        answer: `${facts.match.result}. ${facts.innings.map(inningsLine).join(', ')}.`,
      }
    }
    let answer = `${live.battingTeam} are ${live.runs}/${live.wickets} after ${live.overs} overs (run rate ${rr(live.runRate)})`
    if (live.chase && live.target != null) {
      answer += `, chasing ${live.target} — they need ${live.chase.runsNeeded} from ${live.chase.ballsRemaining} balls`
    }
    answer += '.'
    const top = facts.topScorers[0]
    if (top && top.balls > 0) answer += ` Top scorer: ${top.name} with ${top.runs} from ${top.balls} balls.`
    const last = facts.recentBalls[0]
    if (last) answer += ` Last ball: ${last.text}`
    return { intent: 'summary', answer }
  }

  return null
}

// ---------------------------------------------------------------------------
// Deterministic commentary (one line, strictly from the ball data)
// ---------------------------------------------------------------------------

export function rulesCommentary(ball: BallEvent): string {
  const team = ball.battingTeam
  const score = `${team} ${ball.score.runs}/${ball.score.wickets} (${ball.score.overs})`
  const pick = (variants: string[]) => variants[ball.seq % variants.length]

  if (ball.wicket) {
    const base = pick([
      `WICKET! ${ball.batter} ${ball.wicket.text} — ${ball.batterRuns} off ${ball.batterBalls}. ${score}.`,
      `GONE! ${ball.bowler} gets ${ball.batter}, ${ball.wicket.text}, for ${ball.batterRuns} off ${ball.batterBalls}. ${score}.`,
      `WICKET! ${ball.batter} departs for ${ball.batterRuns} (${ball.batterBalls} balls), ${ball.wicket.text}. ${score}.`,
    ])
    return base
  }

  let line: string
  switch (ball.label) {
    case '4':
      line = pick([
        `FOUR! ${ball.batter} finds the boundary off ${ball.bowler}. ${score}.`,
        `FOUR! ${ball.batter} cracks ${ball.bowler} away to the fence. ${score}.`,
        `That's four — ${ball.batter} beats the field off ${ball.bowler}. ${score}.`,
      ])
      break
    case '6':
      line = pick([
        `SIX! ${ball.batter} launches ${ball.bowler} over the rope. ${score}.`,
        `SIX! ${ball.batter} goes big off ${ball.bowler}. ${score}.`,
        `Maximum! ${ball.batter} clears the boundary off ${ball.bowler}. ${score}.`,
      ])
      break
    case '•':
      line = pick([
        `Dot ball — ${ball.bowler} keeps ${ball.batter} scoreless. ${score}.`,
        `No run: ${ball.batter} can't get ${ball.bowler} away. ${score}.`,
        `${ball.bowler} to ${ball.batter}: no run. ${score}.`,
      ])
      break
    case 'wd':
      line = pick([`Wide called on ${ball.bowler}, one extra run. ${score}.`, `Down the leg side — wide, one extra. ${score}.`])
      break
    case 'nb':
      line = `No-ball from ${ball.bowler}, one extra run. ${score}.`
      break
    default:
      line = pick([
        `${ball.batter} takes ${ball.label} off ${ball.bowler}. ${score}.`,
        `${ball.label} run${ball.label === '1' ? '' : 's'} for ${ball.batter} off ${ball.bowler}. ${score}.`,
        `${ball.bowler} to ${ball.batter}, ${ball.label} run${ball.label === '1' ? '' : 's'}. ${score}.`,
      ])
  }

  if (ball.chase && !ball.matchEnded && (ball.label === '4' || ball.label === '6' || ball.label === 'W')) {
    line += ` Need ${ball.chase.runsNeeded} from ${ball.chase.ballsRemaining}.`
  }
  return line
}

// ---------------------------------------------------------------------------
// Deterministic innings summary
// ---------------------------------------------------------------------------

export function rulesInningsSummary(inn: ScorecardInnings): { summary: string; highlights: string[] } {
  const topBatter = [...inn.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0]
  const topBowler = [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || a.balls - b.balls)[0]
  const fours = inn.batting.reduce((sum, b) => sum + b.fours, 0)
  const sixes = inn.batting.reduce((sum, b) => sum + b.sixes, 0)

  const parts: string[] = [`${inn.teamName} ${inn.runs}/${inn.wickets} in ${inn.overs} overs (run rate ${rr(inn.runRate)}).`]
  if (topBatter) {
    parts.push(`${topBatter.name} top-scored with ${topBatter.runs} from ${topBatter.balls} balls (${topBatter.fours} fours, ${topBatter.sixes} sixes).`)
  }
  if (topBowler) {
    parts.push(`${topBowler.name} took ${topBowler.wickets}/${topBowler.runs} from ${topBowler.overs} overs.`)
  }

  const highlights: string[] = []
  if (topBatter) {
    highlights.push(`Top score: ${topBatter.name} ${topBatter.runs} (${topBatter.balls} balls)`)
  }
  if (topBowler) {
    highlights.push(`Best bowling: ${topBowler.name} ${topBowler.wickets}/${topBowler.runs} (${topBowler.overs} overs)`)
  }
  highlights.push(`Boundaries: ${fours} fours, ${sixes} sixes · Extras: ${inn.extras.total}`)

  return { summary: parts.join(' '), highlights }
}

// ---------------------------------------------------------------------------
// Rule-based moderation (first line of defence; runs before any LLM check)
// ---------------------------------------------------------------------------

export type ModerationCategory = 'abuse' | 'harassment' | 'threat' | 'hate' | 'sexual' | 'spam'
export type ModerationResult = { allowed: boolean; category?: ModerationCategory; rule?: string }

const HARD_WORDS = new Set([
  'fuck', 'fucks', 'fucked', 'fucker', 'fuckers', 'fucking', 'motherfucker', 'shit', 'shits', 'shitty', 'bullshit',
  'bitch', 'bitches', 'bitchy', 'bastard', 'bastards', 'asshole', 'assholes', 'ass', 'dick', 'dicks', 'prick', 'pricks',
  'cunt', 'cunts', 'wanker', 'twat', 'piss', 'whore', 'whores', 'slut', 'sluts', 'stfu', 'kys', 'mf', 'bc', 'mc', 'bsdk',
  'mkc', 'bkl', 'randi', 'randwa', 'madarchod', 'behenchod', 'bhenchod', 'bhosdi', 'bhosdike', 'bhosada', 'bhosda',
  'chutiya', 'chutiye', 'chutya', 'harami', 'haramkhor', 'kamina', 'kamine', 'kutte', 'kutta', 'kutti', 'suar',
  'gandu', 'gaandu', 'lund', 'lauda', 'lawda', 'lodu',
])

const SOFT_INSULTS = new Set([
  'idiot', 'idiots', 'idiotic', 'stupid', 'dumb', 'dumbass', 'moron', 'morons', 'loser', 'losers', 'pathetic', 'scum',
  'trash', 'garbage', 'useless', 'worthless', 'clown', 'clowns', 'imbecile', 'cretin', 'jackass', 'fool', 'fools',
  'nalayak', 'pagal', 'aukat', 'bewakoof', 'bakwas', 'nonsense', 'shut', 'ugly', 'weak',
])

const HATE_WORDS = new Set([
  'nigger', 'niggers', 'nigga', 'niggas', 'faggot', 'faggots', 'fag', 'fags', 'retard', 'retards', 'retarded',
  'chink', 'kike', 'spic', 'paki', 'tranny', 'raghead',
])

const SEXUAL_WORDS = new Set([
  'rape', 'raped', 'raping', 'rapist', 'nudes', 'nude', 'molest', 'molested', 'blowjob', 'handjob', 'horny',
])

const TARGET_MARKERS = new Set([
  'you', 'u', 'ur', 'your', 'youre', 'yours', 'yourself', 'urself', 'ya', 'u r', 'he', 'him', 'his', 'she', 'her',
  'they', 'them', 'their', 'guy', 'player', 'batter', 'bowler', 'batsman', 'fielder', 'keeper', 'captain', 'umpire',
  'team', 'mavericks', 'chargers', 'mumbai', 'chennai', 'mum', 'che', 'aarav', 'ishaan', 'vihaan', 'rohan', 'kabir',
  'arjun', 'neel', 'dev', 'omkar', 'yash', 'tejas', 'aditya', 'karan', 'siddharth', 'rahul', 'nikhil', 'manav',
  'prithvi', 'varun', 'sahil', 'rishabh', 'aryan', 'menon', 'rao', 'kulkarni', 'iyer', 'deshpande', 'naik', 'sharma',
  'patil', 'jadhav', 'bhat', 'kamat', 'verma', 'mehta', 'nair', 'reddy', 'joshi', 'kapoor', 'shah', 'mishra', 'khan',
  'gupta', 'bose',
])

const THREAT_PATTERNS: RegExp[] = [
  /\b(kill|murder|stab|shoot|maim|kidnap|slash)\s+(you|u|him|her|them|ya|ur)\b/,
  /\b(kill|hurt|hang|cut|burn)\s+(yourself|urself|ur self|ur self)\b/,
  /\bgo\s+die\b|\bhope\s+(you|u)\s+(die|get hurt|burn)\b|\bdie\s+in\s+a\s+fire\b/,
  /\b(i will|i'll|ill|im gonna|i'm gonna|i am gonna|going to|gonna)\s+(kill|hurt|stab|shoot|find|destroy|end)\s+(you|u|him|her|them|ya)\b/,
  /\byou('?re| are| will|'?ll)?\s+(dead|done for)\b/,
  /\bwatch your back\b|\byou better watch out\b/,
]

const LINK_PATTERN = /(https?:\/\/|www\.)\S+/i
const FLOOD_PATTERN = /(.)\1{9,}/
const LONG_DIGITS = /\b\d{10,}\b/

function modNormalize(text: string): { rawTokens: string[]; collapsedTokens: string[]; plain: string } {
  let s = text.normalize('NFKC').toLowerCase()
  s = s
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/!/g, 'i')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
  s = s.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const rawTokens = s ? s.split(' ') : []
  const collapsedTokens = rawTokens.map((t) => t.replace(/([a-z])\1+/g, '$1'))
  return { rawTokens, collapsedTokens, plain: rawTokens.join(' ') }
}

export function rulesModeration(text: string): ModerationResult {
  const trimmed = text.trim()

  if (LINK_PATTERN.test(trimmed)) {
    return { allowed: false, category: 'spam', rule: 'links' }
  }
  if (LONG_DIGITS.test(trimmed)) {
    return { allowed: false, category: 'spam', rule: 'phone_numbers' }
  }
  if (FLOOD_PATTERN.test(trimmed)) {
    return { allowed: false, category: 'spam', rule: 'char_flood' }
  }

  const { rawTokens, collapsedTokens, plain } = modNormalize(trimmed)
  // Words are matched in both their literal and de-duplicated (stretched) forms
  const tokenSet = new Set([...rawTokens, ...collapsedTokens])

  if (collapsedTokens.length >= 6) {
    const counts = new Map<string, number>()
    for (const t of collapsedTokens) {
      if (t.length <= 2) continue
      const next = (counts.get(t) ?? 0) + 1
      if (next >= 5) return { allowed: false, category: 'spam', rule: 'token_flood' }
      counts.set(t, next)
    }
  }

  // Patterns run against the literal text and the stretched-letter form
  // ("I will kill you" vs "i wiiill kiiiill you") so both spellings are caught.
  const collapsedJoined = collapsedTokens.join(' ')
  for (const pattern of THREAT_PATTERNS) {
    if (pattern.test(plain) || pattern.test(collapsedJoined)) {
      return { allowed: false, category: 'threat', rule: 'threat_pattern' }
    }
  }

  for (const token of tokenSet) {
    if (HATE_WORDS.has(token)) return { allowed: false, category: 'hate', rule: 'hate_word' }
  }
  for (const token of tokenSet) {
    if (SEXUAL_WORDS.has(token)) return { allowed: false, category: 'sexual', rule: 'sexual_word' }
  }
  for (const token of tokenSet) {
    if (HARD_WORDS.has(token)) return { allowed: false, category: 'abuse', rule: 'hard_word' }
  }

  const softHit = [...tokenSet].find((t) => SOFT_INSULTS.has(t))
  if (softHit) {
    const targeted = [...tokenSet].some((t) => TARGET_MARKERS.has(t))
    if (targeted) return { allowed: false, category: 'harassment', rule: 'targeted_insult' }
    // "fool"/"shut" style words are only flagged when aimed at someone
    if (!['fool', 'fools', 'shut', 'weak', 'ugly', 'nonsense', 'bakwas', 'trash', 'garbage'].includes(softHit)) {
      return { allowed: false, category: 'abuse', rule: 'soft_insult' }
    }
  }

  return { allowed: true }
}

export function moderationMessage(category: ModerationCategory | undefined): string {
  switch (category) {
    case 'threat':
      return 'Message blocked by moderation: threats are not allowed here.'
    case 'hate':
      return 'Message blocked by moderation: hate speech is not allowed here.'
    case 'sexual':
      return 'Message blocked by moderation: sexual content is not allowed here.'
    case 'spam':
      return 'Message blocked by moderation: spam and links are not allowed here.'
    default:
      return 'Message blocked by moderation: keep chat respectful — no abuse or harassment.'
  }
}
