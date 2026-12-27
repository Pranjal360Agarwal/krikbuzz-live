-- Krikbuzz Live schema (idempotent; also applied automatically by server/db.ts on boot)

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS matches (
  id text PRIMARY KEY,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'live',
  cycle integer NOT NULL DEFAULT 1,
  next_seq integer NOT NULL DEFAULT 0,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  lease_owner text,          -- instance currently simulating this match
  lease_until timestamptz,   -- lease expiry; another instance takes over when it lapses
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS balls (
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
);
CREATE INDEX IF NOT EXISTS balls_match_seq_idx ON balls (match_id, seq);
CREATE INDEX IF NOT EXISTS balls_match_cycle_idx ON balls (match_id, cycle, innings, over);

CREATE TABLE IF NOT EXISTS predictions (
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
);
CREATE INDEX IF NOT EXISTS predictions_match_user_idx ON predictions (match_id, user_id);
CREATE INDEX IF NOT EXISTS predictions_open_idx ON predictions (match_id, cycle, innings, over) WHERE settled = false;

CREATE TABLE IF NOT EXISTS chat_messages (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL,
  user_id text NOT NULL,
  name text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_match_idx ON chat_messages (match_id, id DESC);

CREATE TABLE IF NOT EXISTS innings_summaries (
  id bigserial PRIMARY KEY,
  match_id text NOT NULL,
  cycle integer NOT NULL,
  innings integer NOT NULL,
  summary text NOT NULL,
  highlights jsonb NOT NULL DEFAULT '[]'::jsonb,
  source text NOT NULL DEFAULT 'rules',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, cycle, innings)
);
