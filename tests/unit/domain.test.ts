import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BUCKETS,
  checkPredictionAllowed,
  createInningsState,
  createMatchState,
  formatOvers,
  getPredictionWindow,
  playDelivery,
  pointsFor,
  runsToBucket,
  type BallDraft,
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

type Driven = { state: LiveState; balls: BallDraft[]; settles: { innings: number; over: number; runs: number }[] }

function driveMatch(seed: number): Driven {
  const rng = mulberry32(seed)
  let state = createMatchState(1, rng)
  const balls: BallDraft[] = []
  const settles: { innings: number; over: number; runs: number }[] = []
  let guard = 0
  while (state.phase !== 'match_end' && guard < 600) {
    guard += 1
    if (state.phase === 'innings_break') {
      const chase = createInningsState(1 - state.current.battingTeam, rng)
      chase.number = 2
      state.current = chase
      state.phase = 'live'
      state.breakUntil = null
      continue
    }
    const result = playDelivery(state, rng, 1_000_000, TIMINGS)
    balls.push(result.ball)
    if (result.settle) settles.push(result.settle)
    state = result.next
  }
  assert.equal(state.phase, 'match_end', 'match should finish within the guard')
  return { state, balls, settles }
}

/** Advance a fresh innings by `count` deliveries (stops early if the innings ends). */
function advance(state: LiveState, count: number, rng: () => number): LiveState {
  let current = state
  for (let i = 0; i < count; i += 1) {
    if (current.phase !== 'live') break
    current = playDelivery(current, rng, 1_000_000, TIMINGS).next
  }
  return current
}

test('buckets map runs to the right range and adjacent buckets score 3', () => {
  assert.deepEqual([...BUCKETS], ['0-5', '6-10', '11+'])
  assert.equal(runsToBucket(0), '0-5')
  assert.equal(runsToBucket(5), '0-5')
  assert.equal(runsToBucket(6), '6-10')
  assert.equal(runsToBucket(10), '6-10')
  assert.equal(runsToBucket(11), '11+')
  assert.equal(runsToBucket(23), '11+')

  assert.equal(pointsFor('0-5', '0-5'), 10)
  assert.equal(pointsFor('6-10', '6-10'), 10)
  assert.equal(pointsFor('11+', '11+'), 10)
  assert.equal(pointsFor('0-5', '6-10'), 3)
  assert.equal(pointsFor('6-10', '0-5'), 3)
  assert.equal(pointsFor('6-10', '11+'), 3)
  assert.equal(pointsFor('11+', '6-10'), 3)
  assert.equal(pointsFor('0-5', '11+'), 0)
  assert.equal(pointsFor('11+', '0-5'), 0)
})

test('formatOvers renders legal balls as over.ball', () => {
  assert.equal(formatOvers(0), '0.0')
  assert.equal(formatOvers(6), '1.0')
  assert.equal(formatOvers(17), '2.5')
  assert.equal(formatOvers(60), '10.0')
})

test('prediction window locks when an over starts', () => {
  const rng = mulberry32(7)
  const fresh = createMatchState(1, rng)
  // Before the first ball, over 1 is still callable and later overs are allowed too
  assert.equal(checkPredictionAllowed(fresh, 1, 1).ok, true)
  assert.equal(checkPredictionAllowed(fresh, 1, 10).ok, true)
  assert.equal(checkPredictionAllowed(fresh, 2, 1).ok, false)
  assert.equal(checkPredictionAllowed(fresh, 1, 11).ok, false)
  assert.equal(checkPredictionAllowed(fresh, 1, 0).ok, false)
  assert.deepEqual(getPredictionWindow(fresh), { innings: 1, over: 1 })

  // First legal delivery bowled: over 1 is locked, over 2 is the open window
  let afterOne = advance(fresh, 1, rng)
  while (afterOne.phase === 'live' && afterOne.current.legalBalls === 0) {
    afterOne = advance(afterOne, 1, rng)
  }
  assert.equal(afterOne.phase, 'live')
  const locked = checkPredictionAllowed(afterOne, 1, 1)
  assert.equal(locked.ok, false)
  assert.equal(locked.ok === false && locked.status, 409)
  assert.equal(locked.ok === false && locked.code, 'locked')
  assert.equal(checkPredictionAllowed(afterOne, 1, 2).ok, true)
  assert.deepEqual(getPredictionWindow(afterOne), { innings: 1, over: 2 })

  // Complete over 1: over 1 stays locked, over 2 remains open
  const afterOver = advance(afterOne, 20, rng) // guarantees we are past the first over boundary
  const state = afterOver.phase === 'live' ? afterOver : afterOne
  if (state.phase === 'live' && state.current.legalBalls >= 6) {
    assert.equal(checkPredictionAllowed(state, 1, 1).ok, false)
    const nextOver = Math.floor(state.current.legalBalls / 6) + 1
    if (state.current.thisOver.deliveries.length === 0) {
      assert.equal(checkPredictionAllowed(state, 1, nextOver).ok, true)
    } else {
      assert.equal(checkPredictionAllowed(state, 1, nextOver).ok, false)
      assert.equal(checkPredictionAllowed(state, 1, nextOver + 1).ok, true)
    }
  }
})

test('prediction rules around the innings break and the result', () => {
  const rng = mulberry32(11)
  const state = createMatchState(1, rng)
  // Forge a break state: innings 1 finished, target set
  const breakState: LiveState = {
    ...state,
    phase: 'innings_break',
    breakUntil: Date.now() + 9000,
    target: 120,
    completed: [structuredClone(state.current)],
  }
  assert.deepEqual(getPredictionWindow(breakState), { innings: 2, over: 1 })
  assert.equal(checkPredictionAllowed(breakState, 1, 5).ok, false)
  const allowedChase = checkPredictionAllowed(breakState, 2, 1)
  assert.equal(allowedChase.ok, true)
  const notStarted = checkPredictionAllowed(breakState, 2, 11)
  assert.equal(notStarted.ok, false)
  assert.equal(notStarted.ok === false && notStarted.code, 'out_of_range')

  const ended: LiveState = { ...breakState, phase: 'match_end', endUntil: Date.now() + 12000 }
  assert.equal(getPredictionWindow(ended), null)
  const closed = checkPredictionAllowed(ended, 2, 1)
  assert.equal(closed.ok, false)
  assert.equal(closed.ok === false && closed.code, 'closed')

  // Innings 3 never exists
  assert.equal(checkPredictionAllowed(state, 3, 1).ok, false)
})

test('a full simulated match keeps every scorebook invariant', () => {
  for (let seed = 1; seed <= 25; seed += 1) {
    const { state, balls, settles } = driveMatch(seed)
    assert.equal(state.completed.length, 2, `seed ${seed}: both innings completed`)
    assert.equal(state.current.number, 2)

    // Every ball sequence number is sequential and every innings matches its card
    balls.forEach((ball, index) => {
      if (index > 0 && ball.innings === balls[index - 1].innings) {
        assert.ok(ball.over >= balls[index - 1].over, `seed ${seed}: overs never go backwards`)
      }
    })

    for (const innings of state.completed) {
      const innBalls = balls.filter((b) => b.innings === innings.number)
      const legal = innBalls.filter((b) => b.legal)
      assert.equal(legal.length, innings.legalBalls, `seed ${seed}: legal ball count`)
      assert.ok(innings.legalBalls <= 60, `seed ${seed}: never more than 10 overs`)

      // Runs: bat runs + extras == total, and no ball scored more than 6 off the bat
      const batRuns = innBalls.reduce((sum, b) => sum + b.batRuns, 0)
      const wides = innBalls.filter((b) => b.extra === 'wide').length
      const noballs = innBalls.filter((b) => b.extra === 'noball').length
      assert.equal(wides, innings.extras.wides, `seed ${seed}: wide count`)
      assert.equal(noballs, innings.extras.noballs, `seed ${seed}: no-ball count`)
      assert.equal(batRuns + wides + noballs, innings.runs, `seed ${seed}: total adds up`)
      for (const b of innBalls) {
        assert.ok([0, 1, 2, 3, 4, 6].includes(b.batRuns), `seed ${seed}: legal bat runs`)
        assert.equal(b.runs, b.batRuns + (b.extra ? 1 : 0), `seed ${seed}: ball runs = bat + extra`)
        assert.equal(b.legal, b.extra === null, `seed ${seed}: extras are not legal balls`)
        if (b.extra === 'wide') assert.equal(b.batRuns, 0)
      }

      // Batting card reconciliation
      const cardRuns = innings.batters.reduce((sum, b) => sum + b.runs, 0)
      const cardBalls = innings.batters.reduce((sum, b) => sum + b.balls, 0)
      const cardFours = innings.batters.reduce((sum, b) => sum + b.fours, 0)
      const cardSixes = innings.batters.reduce((sum, b) => sum + b.sixes, 0)
      assert.equal(cardRuns, batRuns, `seed ${seed}: batter runs sum`)
      assert.equal(cardBalls, legal.length + noballs, `seed ${seed}: balls faced = legal + no-balls`)
      assert.equal(cardFours, innBalls.filter((b) => b.label === '4').length)
      assert.equal(cardSixes, innBalls.filter((b) => b.label === '6').length)
      for (const b of innings.batters) {
        if (b.out) assert.ok(b.dismissal && b.dismissal.length > 0, `seed ${seed}: dismissal text`)
        else assert.equal(b.dismissal, null)
      }
      assert.equal(innings.wickets, innings.batters.filter((b) => b.out).length)

      // Bowling card reconciliation
      const bowlerBalls = innings.bowlers.reduce((sum, b) => sum + b.balls, 0)
      const bowlerRuns = innings.bowlers.reduce((sum, b) => sum + b.runs, 0)
      const bowlerWickets = innings.bowlers.reduce((sum, b) => sum + b.wickets, 0)
      assert.equal(bowlerBalls, legal.length, `seed ${seed}: bowler balls = legal deliveries`)
      assert.equal(bowlerRuns, innings.runs, `seed ${seed}: bowler runs = innings runs`)
      assert.equal(bowlerWickets, innings.wickets, `seed ${seed}: bowler wickets = wickets`)
      for (const b of innings.bowlers) {
        assert.ok(b.balls <= 12, `seed ${seed}: no bowler exceeds the 2-over quota`)
      }
      assert.ok(
        innings.bowlers.filter((b) => b.balls > 0).length >= 4,
        `seed ${seed}: bowling is shared around`,
      )

      // Fall of wickets lines up with the wicket balls
      const wicketBalls = innBalls.filter((b) => b.wicket)
      assert.equal(wicketBalls.length, innings.fallOfWickets.length)
      innings.fallOfWickets.forEach((fow, index) => {
        assert.equal(fow.wicket, index + 1)
        assert.equal(fow.batter, wicketBalls[index].wicket?.batter)
        assert.equal(fow.score, wicketBalls[index].score.runs)
      })

      // Over structure: at most 6 legal balls per over; only the final over may be partial
      const overMap = new Map<number, BallDraft[]>()
      for (const b of innBalls) {
        const list = overMap.get(b.over) ?? []
        list.push(b)
        overMap.set(b.over, list)
      }
      const overNumbers = [...overMap.keys()].sort((a, b) => a - b)
      overNumbers.forEach((overNo, index) => {
        const group = overMap.get(overNo) ?? []
        const legalInOver = group.filter((b) => b.legal).length
        assert.ok(legalInOver <= 6, `seed ${seed}: max 6 legal balls in an over`)
        const isLast = index === overNumbers.length - 1
        if (!isLast) assert.equal(legalInOver, 6, `seed ${seed}: completed overs have 6 legal balls`)
        // ballInOver counts legal balls 1..6; extras repeat the upcoming legal ball number
        let legalSeen = 0
        for (const b of group) {
          const expected = b.legal ? legalSeen + 1 : legalSeen + 1
          assert.equal(b.ballInOver, Math.min(6, expected), `seed ${seed}: ballInOver sequence`)
          if (b.legal) legalSeen += 1
        }
      })

      // Every over that had a ball was settled exactly once with its true run total
      for (const overNo of overNumbers) {
        const total = (overMap.get(overNo) ?? []).reduce((sum, b) => sum + b.runs, 0)
        const matching = settles.filter((s) => s.innings === innings.number && s.over === overNo)
        assert.equal(matching.length, 1, `seed ${seed}: over ${overNo} settled once`)
        assert.equal(matching[0].runs, total, `seed ${seed}: settle runs = over runs`)
      }
      assert.equal(
        settles.filter((s) => s.innings === innings.number).length,
        overNumbers.length,
        `seed ${seed}: one settlement per bowled over`,
      )
    }

    // Strike and bowler transitions
    for (let i = 1; i < balls.length; i += 1) {
      const prev = balls[i - 1]
      const next = balls[i]
      if (prev.innings !== next.innings) continue // new innings resets the crease

      if (next.over === prev.over) {
        if (prev.wicket) continue // a fresh batter walked in
        const swapped = prev.legal && (prev.label === '1' || prev.label === '3')
        if (swapped) {
          assert.equal(next.batter, prev.nonStriker, `seed ${seed}: odd runs swap strike`)
          assert.equal(next.nonStriker, prev.batter)
        } else {
          assert.equal(next.batter, prev.batter, `seed ${seed}: strike stays on even/extra balls`)
          assert.equal(next.nonStriker, prev.nonStriker)
        }
      } else if (next.over === prev.over + 1) {
        // End of over: strike swaps. If the last ball also rotated strike (1 or 3 runs)
        // the two swaps cancel out, so the same batter faces next.
        const oddRuns = prev.legal && (prev.label === '1' || prev.label === '3')
        const expectedStriker = oddRuns ? prev.batter : prev.nonStriker
        assert.equal(next.batter, expectedStriker, `seed ${seed}: strike after the end of the over`)
        assert.notEqual(next.bowler, prev.bowler, `seed ${seed}: bowlers cannot bowl consecutive overs`)
        assert.equal(next.ballInOver, 1)
        assert.equal(prev.ballInOver, 6)
      }
    }

    // Result is consistent with the chase equation
    const first = state.completed[0]
    const second = state.completed[1]
    assert.equal(state.target, first.runs + 1)
    assert.ok(state.result, `seed ${seed}: result recorded`)
    const chasingTeam = state.teams[second.battingTeam]
    const defendingTeam = state.teams[1 - second.battingTeam]
    if (second.runs >= (state.target ?? Infinity)) {
      assert.equal(state.result?.winnerIndex, second.battingTeam)
      assert.match(state.result?.text ?? '', new RegExp(`${chasingTeam.name} won by \\d+ wicket`))
    } else if (second.runs === (state.target ?? 0) - 1) {
      assert.equal(state.result?.winnerIndex, null)
      assert.equal(state.result?.text, 'Match tied')
    } else {
      assert.equal(state.result?.winnerIndex, 1 - second.battingTeam)
      const margin = (state.target ?? 0) - 1 - second.runs
      assert.equal(state.result?.text, `${defendingTeam.name} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`)
    }
    // Chase stops the moment the target is reached
    assert.ok(second.runs >= (state.target ?? 0) || second.wickets >= 10 || second.legalBalls >= 60)
  }
})

test('an innings never continues after wickets, overs or the target are exhausted', () => {
  for (let seed = 100; seed < 110; seed += 1) {
    const { balls } = driveMatch(seed)
    const secondInnings = balls.filter((b) => b.innings === 2)
    const last = secondInnings[secondInnings.length - 1]
    assert.ok(last)
    assert.equal(last.inningsEnded, true)
    assert.equal(last.matchEnded, true)
    assert.ok(last.result, 'final ball carries the result')
  }
})
