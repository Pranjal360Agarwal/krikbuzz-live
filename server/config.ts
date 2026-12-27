export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  demoMatchId: 'demo',
  ballIntervalMs: Number(process.env.BALL_INTERVAL_MS || 2500),
  inningsBreakMs: Number(process.env.INNINGS_BREAK_MS || 9000),
  matchEndMs: Number(process.env.MATCH_END_MS || 12000),
  chatRateLimit: { max: 5, windowMs: 10_000 },
  sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  askRateLimit: { max: 12, windowMs: 60_000 },
  authRateLimit: { max: 40, windowMs: 60_000 },
  admin: {
    email: 'admin@krikbuzz.live',
    password: 'Krikbuzz#Admin1',
    name: 'Match Admin',
  },
  demoFan: {
    email: 'fan@krikbuzz.live',
    password: 'Krikbuzz#Fan123',
    name: 'Demo Fan',
  },
} as const
