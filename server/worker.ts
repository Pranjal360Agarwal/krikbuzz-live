import { AiService } from './ai'
import { ensureSchema, pool } from './db'
import { MatchEngine } from './engine'
import type { EventPublisher } from './hub'

const env = process.env as Record<string, string | undefined>
env.NODE_ENV ??= 'development'
if (process.env.NODE_ENV !== 'production') {
  try {
    process.loadEnvFile('.env.development.local')
  } catch {
    // A local env file is optional; production receives variables from its host.
  }
}

const publisher: EventPublisher = {
  broadcast: () => {},
}

async function main(): Promise<void> {
  await ensureSchema()

  const ai = new AiService()
  const engine = new MatchEngine(publisher, ai)
  await engine.init()
  void ai.probe()

  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    await engine.close()
    await pool.end()
  }

  process.on('SIGTERM', () => void shutdown())
  process.on('SIGINT', () => void shutdown())
}

main().catch(async (error) => {
  console.error('[Krikbuzz][worker] startup failed:', error)
  await pool.end().catch(() => {})
  process.exitCode = 1
})
