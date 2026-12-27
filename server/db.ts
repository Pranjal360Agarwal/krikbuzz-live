import { Pool, type PoolClient, type QueryResultRow } from 'pg'

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 12,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
})

pool.on('error', (err) => {
  console.error('[Krikbuzz][db] idle client error:', err.message)
})

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY,
    email text NOT NULL UNIQUE,
    name text NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    user_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS matches (
    id text PRIMARY KEY,
    name text NOT NULL,
    status text NOT NULL DEFAULT 'live',
    cycle integer NOT NULL DEFAULT 1,
    next_seq integer NOT NULL DEFAULT 0,
    state jsonb NOT NULL DEFAULT '{}'::jsonb,
    lease_owner text,
    lease_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE matches ADD COLUMN IF NOT EXISTS lease_owner text`,
  `ALTER TABLE matches ADD COLUMN IF NOT EXISTS lease_until timestamptz`,
  `CREATE TABLE IF NOT EXISTS balls (
    id bigserial PRIMARY KEY,
    match_id text NOT NULL,
    seq integer NOT NULL,
    cycle integer NOT NULL,
    innings integer NOT NULL,
    over integer NOT NULL,
    ball_in_over integer NOT NULL,
    legal boolean NOT NULL,
    runs integer NOT NULL,
    bat_runs integer NOT NULL,
    extra text,
    wicket boolean NOT NULL DEFAULT false,
    wicket_kind text,
    batter text,
    non_striker text,
    bowler text,
    batting_team text,
    payload jsonb NOT NULL,
    commentary text,
    commentary_source text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (match_id, seq)
  )`,
  `CREATE INDEX IF NOT EXISTS balls_match_seq_idx ON balls (match_id, seq)`,
  `CREATE INDEX IF NOT EXISTS balls_match_cycle_idx ON balls (match_id, cycle, innings, over)`,
  `CREATE TABLE IF NOT EXISTS predictions (
    id bigserial PRIMARY KEY,
    match_id text NOT NULL,
    cycle integer NOT NULL,
    innings integer NOT NULL,
    over integer NOT NULL,
    user_id text NOT NULL,
    bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
    points integer,
    settled boolean NOT NULL DEFAULT false,
    actual_runs integer,
    created_at timestamptz NOT NULL DEFAULT now(),
    settled_at timestamptz,
    UNIQUE (match_id, cycle, innings, over, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS predictions_match_user_idx ON predictions (match_id, user_id)`,
  `CREATE INDEX IF NOT EXISTS predictions_open_idx ON predictions (match_id, cycle, innings, over) WHERE settled = false`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id bigserial PRIMARY KEY,
    match_id text NOT NULL,
    user_id text NOT NULL,
    name text NOT NULL,
    text text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS chat_match_idx ON chat_messages (match_id, id DESC)`,
  `CREATE TABLE IF NOT EXISTS innings_summaries (
    id bigserial PRIMARY KEY,
    match_id text NOT NULL,
    cycle integer NOT NULL,
    innings integer NOT NULL,
    summary text NOT NULL,
    highlights jsonb NOT NULL DEFAULT '[]'::jsonb,
    source text NOT NULL DEFAULT 'rules',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (match_id, cycle, innings)
  )`,
]

export async function ensureSchema() {
  for (const statement of SCHEMA_STATEMENTS) {
    await pool.query(statement)
  }
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await pool.query<T>(text, params)
  return result.rows
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // connection may already be gone; the original error is the useful one
    }
    throw error
  } finally {
    client.release()
  }
}
