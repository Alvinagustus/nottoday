-- Ensure room_passcode accommodates 104-char salted scrypt hashes even on upgraded DBs
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS room_passcode VARCHAR(128);
ALTER TABLE workspaces
  ALTER COLUMN room_passcode TYPE VARCHAR(128);

-- Durable workspace member identities & atomic AI quota tracking
CREATE TABLE IF NOT EXISTS workspace_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  member_name VARCHAR(80) NOT NULL,
  member_role VARCHAR(40) NOT NULL DEFAULT 'MEMBER',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, member_name)
);

CREATE TABLE IF NOT EXISTS ai_quota_usage (
  scope_key VARCHAR(120) PRIMARY KEY,
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
