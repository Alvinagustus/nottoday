CREATE TABLE IF NOT EXISTS team_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sender_name VARCHAR(80) NOT NULL,
  recipient_name VARCHAR(80) NOT NULL,
  kind VARCHAR(30) NOT NULL CHECK (kind IN ('EOD_SUMMARY', 'HANDOFF_TAG', 'OVERLAP_ALERT', 'LEADER_NUDGE', 'TASK_AVAILABLE')),
  message TEXT NOT NULL,
  related_task TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_team_notifications_workspace_created
  ON team_notifications (workspace_id, created_at DESC);
