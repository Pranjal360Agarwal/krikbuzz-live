import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildFacts,
  rulesModeration,
  rulesCommentary,
  rulesInningsSummary,
  answerFromFacts,
  numbersGrounded,
  ASK_REFUSAL,
  type LeaderboardRow,
} from '../../server/insights'
import {
  buildPublicMatch,
  createInningsState,
  createMatchState,
  playDelivery,
  toScorecard,
  type BallEvent,
  type LiveState,
} from '../../server/domain'

const TIMINGS = { inningsBreakMs: 9000, matchEndMs: 12000 }

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeBallEvents(state: LiveState, count: number, seed: number): { state: LiveState; events: BallEvent[] } {
  const rng = mulberry32(seed)
  let current = state
  const events: BallEvent[] = []
  for (let i = 0; i < count; i += 1) {
    if (current.phase !== 'live') break
    const result = playDelivery(current, rng, 1_000_000, TIMINGS)
    events.push({
      type: 'ball',
      seq: events.length + 1,
      matchId: 'test',
      cycle: 1,
      ...result.ball,
      commentary: null,
      commentarySource: null,
      createdAt: new Date(1_000_000).toISOString(),
    })
    current = result.next
  }
  return { state: current, events }
}

function factsFor(state: LiveState, events: BallEvent[], leaderboard: LeaderboardRow[] = []) {
  const match = buildPublicMatch({
    id: 'test',
    name: 'Test Match',
    venue: 'Test Oval',
    state,
    latestSeq: events.length,
    summaries: [],
    now: 1_000_000,
  })
  const recentBalls = [...events]
    .reverse()
    .slice(0, 8)
    .map((ball) => ({
      seq: ball.seq,
      over: `${ball.over}.${ball.ballInOver}`,
      label: ball.label,
      text: ball.text,
      commentary: ball.commentary,
      wicket: Boolean(ball.wicket),
    }))
  const overMap = new Map<string, number>()
  for (const ball of events) {
    const key = `${ball.innings}:${ball.over}`
    overMap.set(key, (overMap.get(key) ?? 0) + ball.runs)
  }
  const overTotals = [...overMap.entries()].map(([key, runs]) => {
    const [innings, over] = key.split(':').map(Number)
    return { innings, over, runs }
  })
  return buildFacts({ match, recentBalls, leaderboard, overTotals })
}

test('rules moderation blocks abuse, threats, hate, sexual content and spam', () => {
  const blocked: [string, string][] = [
    ['you are an idiot', 'harassment'],
    ['What a stupid umpire', 'harassment'],
    ['idiot', 'abuse'],
    ['fuck you', 'abuse'],
    ['y0u are an idi0t', 'harassment'],
    ['you are a b!tch', 'abuse'],
    ['tu chutiya hai', 'abuse'],
    ['I will kill you', 'threat'],
    ['go die', 'threat'],
    ['kys', 'abuse'],
    ['send nudes', 'sexual'],
    ['check https://spam.example', 'spam'],
    ['call me 9876543210 now', 'spam'],
    ['aaaaaaaaaaaaaaaaaaaa', 'spam'],
  ]
  for (const [text, expected] of blocked) {
    const verdict = rulesModeration(text)
    assert.equal(verdict.allowed, false, `expected blocked: ${text}`)
    assert.equal(verdict.category, expected, `category for: ${text}`)
  }
})

test('rules moderation leaves ordinary cricket banter alone', () => {
  const allowed = [
    'What a shot!',
    'Great over, keeper!',
    'That was a terrible field placement',
    'this pitch is trash for bowlers',
    'We need 40 off 12 — come on Chargers!',
    'That six was insane',
    'Bowler needs to bowl fuller',
    'How did the umpire give that out?',
    'I love this finish',
    'Mavericks 120/4 at 9 overs?',
  ]
  for (const text of allowed) {
    const verdict = rulesModeration(text)
    assert.equal(verdict.allowed, true, `expected allowed: ${text}`)
  }
})

test('rules commentary is a single grounded line in one unit', () => {
  const rng = mulberry32(5)
  const { events } = makeBallEvents(createMatchState(1, rng), 40, 9)
  for (const ball of events) {
    const line = rulesCommentary(ball)
    assert.ok(line.length > 10 && line.length < 220, 'one readable line')
    assert.ok(!line.includes('\n'), 'never multi-line')
    assert.ok(line.includes(ball.battingTeam), 'mentions the batting side')
    assert.ok(numbersGrounded(line, ball), `numbers must come from the ball: ${line}`)
    if (ball.wicket) assert.match(line, /WICKET|GONE/)
  }
})

test('numbers guard rejects numbers that are not in the facts', () => {
  const facts = { score: { runs: 84, wickets: 4, overs: '9.2' }, player: 'Aarav Menon', rate: 9.01 }
  assert.equal(numbersGrounded('Aarav Menon is 34 not out.', facts), false)
  assert.equal(numbersGrounded('They are 84/4 after 9.2 overs.', facts), true)
  assert.equal(numbersGrounded('Run rate is 9.01.', facts), true)
  assert.equal(numbersGrounded('Run rate is 9.0.', facts), true) // one-decimal rounding of a real fact
  assert.equal(numbersGrounded('They need 141 to win.', facts), false)
})

test('innings summary comes from the card', () => {
  const rng = mulberry32(21)
  let state = createMatchState(1, rng)
  for (let i = 0; i < 200 && state.phase === 'live'; i += 1) {
    state = playDelivery(state, rng, 1_000_000, TIMINGS).next
  }
  assert.equal(state.phase, 'innings_break')
  const card = toScorecard(state.completed[0], state.teams)
  const summary = rulesInningsSummary(card)
  // totals that appear in the bullets are derived from the card rows
  const grounding = {
    ...card,
    boundaries: {
      fours: card.batting.reduce((sum, b) => sum + b.fours, 0),
      sixes: card.batting.reduce((sum, b) => sum + b.sixes, 0),
    },
  }
  assert.ok(summary.summary.includes(card.teamName))
  assert.equal(summary.highlights.length, 3)
  assert.ok(numbersGrounded(summary.summary, grounding))
  for (const h of summary.highlights) assert.ok(numbersGrounded(h, grounding), `highlight grounded: ${h}`)
})

test('deterministic answers stay grounded through the life of a match', () => {
  const rng = mulberry32(42)
  const leaderboard: LeaderboardRow[] = [
    { rank: 1, userId: 'u1', name: 'Asha', points: 13, exact: 1, near: 1, predictions: 4 },
    { rank: 2, userId: 'u2', name: 'Bilal', points: 3, exact: 0, near: 1, predictions: 2 },
  ]
  let state = createMatchState(1, rng)
  const events: BallEvent[] = []

  const checkAll = (label: string) => {
    const facts = factsFor(state, events, leaderboard)
    const questions = [
      "What's the score?",
      'Who is the top scorer?',
      'Who is the top wicket taker?',
      'What happened on the last ball?',
      'Who is batting now?',
      'Who is bowling?',
      'What is the target?',
      'What is the required rate?',
      'How many balls left?',
      'What was the last wicket?',
      'How many extras?',
      'How many fours and sixes?',
      'Who leads the prediction table?',
      'Who won the match?',
      'Catch me up',
      'What happened in over 2?',
      'What is the partnership?',
      'What was the last over?',
    ]
    for (const question of questions) {
      const answer = answerFromFacts(question, facts)
      if (!answer) continue
      assert.ok(answer.answer.length > 8, `${label}: ${question} answered`)
      assert.ok(numbersGrounded(answer.answer, facts), `${label}: grounded answer for "${question}" -> ${answer.answer}`)
      assert.ok(!answer.answer.includes('undefined') && !answer.answer.includes('NaN'), `${label}: clean text`)
    }
    assert.equal(answerFromFacts('Who is the prime minister of India?', facts), null)
    assert.equal(answerFromFacts('What is the best movie of the year?', facts), null)
  }

  // Innings 1, early
  let step = makeBallEvents(state, 14, 100)
  state = step.state
  events.push(...step.events)
  checkAll('innings 1 early')

  // Innings 1, death overs
  step = makeBallEvents(state, 30, 101)
  state = step.state
  events.push(...step.events)
  checkAll('innings 1 late')

  // Drive until the innings break, checking along the way
  let guard = 0
  while (state.phase === 'live' && guard < 200) {
    guard += 1
    step = makeBallEvents(state, 5, 200 + guard)
    state = step.state
    events.push(...step.events)
  }
  assert.equal(state.phase, 'innings_break')
  checkAll('innings break')

  // Start the chase the same way the engine does
  const chase = createInningsState(1 - state.current.battingTeam, mulberry32(999))
  chase.number = 2
  state = { ...state, current: chase, phase: 'live', breakUntil: null }

  // Chase
  let checkedChase = false
  guard = 0
  while (state.phase !== 'match_end' && guard < 300) {
    guard += 1
    step = makeBallEvents(state, 6, 500 + guard)
    state = step.state
    events.push(...step.events)
    if (!checkedChase && state.phase === 'live' && state.current.legalBalls >= 6) {
      checkAll('chase')
      checkedChase = true
    }
  }
  assert.ok(checkedChase, 'chase had a live checkpoint')
  assert.equal(state.phase, 'match_end')
  checkAll('match end')

  // Specific answer content at the end of the match
  const facts = factsFor(state, events, leaderboard)
  const resultAnswer = answerFromFacts('Who won the match?', facts)
  assert.ok(resultAnswer && resultAnswer.answer.includes(state.result?.text ?? 'never'))
  const summaryAnswer = answerFromFacts('Catch me up', facts)
  assert.ok(summaryAnswer && summaryAnswer.answer.includes(state.result?.text ?? 'never'))
  const leaderboardAnswer = answerFromFacts('Who leads the prediction table?', facts)
  assert.ok(leaderboardAnswer && leaderboardAnswer.answer.includes('Asha (13 pts)'))
  assert.ok(ASK_REFUSAL.includes('live data'))
})

test('top scorer and top wickets answers name the right players', () => {
  const rng = mulberry32(77)
  let state = createMatchState(1, rng)
  const events: BallEvent[] = []
  const step = makeBallEvents(state, 25, 777)
  state = step.state
  events.push(...step.events)
  const facts = factsFor(state, events)
  assert.ok(facts.topScorers.length > 0)
  const top = facts.topScorers[0]
  const scorer = answerFromFacts('Who is the top scorer?', facts)
  assert.ok(scorer && scorer.answer.includes(top.name))
  assert.ok(scorer && scorer.answer.includes(String(top.runs)))

  const bowlers = facts.topWicketTakers.filter((b) => b.wickets > 0)
  const wickets = answerFromFacts('Who has the most wickets?', facts)
  assert.ok(wickets)
  if (bowlers.length > 0) {
    assert.ok(wickets.answer.includes(bowlers[0].name))
  } else {
    assert.match(wickets.answer, /No wickets/)
  }
})
