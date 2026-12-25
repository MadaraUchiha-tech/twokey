-- Arguments and log entries are stored as canonical JSON text, not jsonb: a person approves the hash of
-- this exact text, so the database must not be free to rewrite it.

CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  log_seq bigint NOT NULL DEFAULT 0,
  log_hash text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz  -- set for demo workspaces only
);

CREATE TABLE people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
  name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  UNIQUE (workspace_id, name)
);

CREATE TABLE agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
  name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  UNIQUE (workspace_id, name)
);

CREATE TABLE servers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
  name text NOT NULL CHECK (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  url text NOT NULL,
  token_env text,  -- the name of an environment variable, never the token itself
  UNIQUE (workspace_id, name)
);

CREATE TABLE tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES servers ON DELETE CASCADE,
  name text NOT NULL,
  definition text NOT NULL,
  definition_hash text NOT NULL,
  trusted_definition text,  -- what a person last reviewed
  trusted_hash text,
  UNIQUE (server_id, name)
);

CREATE TABLE rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
  position int NOT NULL,
  name text NOT NULL,
  tool text NOT NULL,
  conditions jsonb NOT NULL DEFAULT '[]',
  action text NOT NULL CHECK (action IN ('allow', 'hold', 'deny')),
  approvals int NOT NULL DEFAULT 1 CHECK (approvals BETWEEN 1 AND 5),
  UNIQUE (workspace_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES agents ON DELETE CASCADE,
  tool_id uuid NOT NULL REFERENCES tools ON DELETE CASCADE,
  tool_name text NOT NULL,
  args text NOT NULL,
  review_hash text NOT NULL,  -- covers the tool name, its definition and the arguments
  reason text NOT NULL,
  held boolean NOT NULL,
  approvals_needed int NOT NULL,
  status text NOT NULL CHECK (status IN
    ('held', 'approved', 'running', 'done', 'failed', 'unknown', 'denied', 'expired')),
  result text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  started_at timestamptz,
  finished_at timestamptz
);
CREATE INDEX calls_recent ON calls (workspace_id, created_at DESC);
-- An agent that repeats itself while it waits gets the same call back, not a second one to approve.
CREATE UNIQUE INDEX calls_one_open ON calls (agent_id, review_hash)
  WHERE held AND status IN ('held', 'approved', 'running');

CREATE TABLE decisions (
  call_id uuid NOT NULL REFERENCES calls ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people ON DELETE CASCADE,
  approve boolean NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (call_id, person_id)
);

CREATE TABLE log (
  workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
  seq bigint NOT NULL,
  entry text NOT NULL,
  hash text NOT NULL,
  PRIMARY KEY (workspace_id, seq)
);

CREATE FUNCTION refuse_log_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('twokey.purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'the log can only be added to';
END $$;
CREATE TRIGGER log_append_only BEFORE UPDATE OR DELETE ON log
  FOR EACH ROW EXECUTE FUNCTION refuse_log_change();
