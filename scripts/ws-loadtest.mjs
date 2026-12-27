/**
 * Fan-out load test: opens N WebSocket fans on the live demo match and verifies
 * that every client receives the same, gap-free ball stream within one second.
 *
 *   node scripts/ws-loadtest.mjs [clients=50] [balls=3] [base=http://localhost:3000]
 */
import WebSocket from 'ws'

const BASE = process.argv[4] || process.env.TEST_BASE_URL || 'http://localhost:3000'
const WS_BASE = BASE.replace(/^http/, 'ws')
const CLIENT_COUNT = Number(process.argv[2] ?? 50)
const TARGET_BALLS = Number(process.argv[3] ?? 3)
const TIMEOUT_MS = 25_000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function percentile(sorted, p) {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[Math.max(0, index)]
}

async function main() {
  const res = await fetch(`${BASE}/api/matches/demo`)
  if (!res.ok) throw new Error(`GET /api/matches/demo -> ${res.status}`)
  const { match } = await res.json()
  const startSeq = match.latestSeq
  console.log(`[loadtest] ${CLIENT_COUNT} clients, waiting for ${TARGET_BALLS} live balls from seq ${startSeq} (${BASE})`)

  const clients = []
  const latencies = []
  const sockets = []

  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    const record = { id: i, seqs: [], latencies: [], errors: [] }
    clients.push(record)
    const socket = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${startSeq}`)
    sockets.push(socket)
    socket.on('message', (raw) => {
      let event
      try {
        event = JSON.parse(String(raw))
      } catch {
        return
      }
      if (event.type !== 'ball') return
      record.seqs.push(event.seq)
      const latency = Date.now() - Date.parse(event.createdAt)
      record.latencies.push(latency)
      latencies.push(latency)
    })
    socket.on('error', (error) => record.errors.push(String(error?.message ?? error)))
  }

  const deadline = Date.now() + TIMEOUT_MS
  while (Date.now() < deadline && clients.some((client) => client.seqs.length < TARGET_BALLS)) {
    await sleep(150)
  }

  for (const socket of sockets) {
    try {
      socket.close()
    } catch {
      // ignore
    }
  }

  const expected = Array.from({ length: TARGET_BALLS }, (_, i) => startSeq + i + 1)
  let incomplete = 0
  let outOfOrder = 0
  let mismatched = 0
  for (const client of clients) {
    if (client.seqs.length < TARGET_BALLS) incomplete += 1
    for (let i = 1; i < client.seqs.length; i += 1) {
      if (client.seqs[i] !== client.seqs[i - 1] + 1) outOfOrder += 1
    }
    for (let i = 0; i < Math.min(TARGET_BALLS, client.seqs.length); i += 1) {
      if (client.seqs[i] !== expected[i]) mismatched += 1
    }
  }

  latencies.sort((a, b) => a - b)
  const total = latencies.length
  const slow = latencies.filter((value) => value >= 1000).length
  const summary = {
    clients: CLIENT_COUNT,
    targetBalls: TARGET_BALLS,
    expectedSeqs: expected,
    ballDeliveries: total,
    incompleteClients: incomplete,
    outOfOrderDeliveries: outOfOrder,
    mismatchedDeliveries: mismatched,
    latencyMs: {
      min: latencies[0] ?? null,
      p50: total ? percentile(latencies, 50) : null,
      p95: total ? percentile(latencies, 95) : null,
      p99: total ? percentile(latencies, 99) : null,
      max: latencies[total - 1] ?? null,
      mean: total ? Math.round((latencies.reduce((sum, v) => sum + v, 0) / total) * 10) / 10 : null,
    },
    deliveriesOver1s: slow,
  }
  console.log(JSON.stringify(summary, null, 2))

  const ok = incomplete === 0 && outOfOrder === 0 && mismatched === 0 && slow === 0 && total >= CLIENT_COUNT * TARGET_BALLS
  console.log(ok ? '[loadtest] PASS — every client received every ball in order within 1s' : '[loadtest] FAIL')
  process.exit(ok ? 0 : 1)
}

main().catch((error) => {
  console.error('[loadtest] error:', error)
  process.exit(1)
})
