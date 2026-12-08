DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS "pgcrypto";
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS ai_audit_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_label VARCHAR(120) NOT NULL,
  weekly_north_star TEXT NOT NULL,
  model_used VARCHAR(60) NOT NULL,
  latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
  total_tasks INTEGER NOT NULL CHECK (total_tasks >= 0),
  aligned_count INTEGER NOT NULL CHECK (aligned_count >= 0),
  bounced_count INTEGER NOT NULL CHECK (bounced_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_audit_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES ai_audit_runs(id) ON DELETE CASCADE,
  task_title TEXT NOT NULL,
  alignment_score INTEGER NOT NULL CHECK (alignment_score BETWEEN 0 AND 100),
  verdict VARCHAR(20) NOT NULL CHECK (verdict IN ('ALIGNED', 'SCOPE_CREEP', 'BUSYWORK')),
  diagnosis TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(32) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  weekly_north_star TEXT NOT NULL,
  room_passcode VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS icebox_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  bounce_category VARCHAR(20) NOT NULL CHECK (bounce_category IN ('SCOPE_CREEP', 'BUSYWORK')),
  alignment_score INTEGER NOT NULL DEFAULT 20 CHECK (alignment_score BETWEEN 0 AND 100),
  diagnosis TEXT,
  parked_label VARCHAR(40) NOT NULL DEFAULT 'TODAY',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS daily_manifests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  member_name VARCHAR(80) NOT NULL,
  member_role VARCHAR(40) NOT NULL DEFAULT 'BUILDER',
  manifest_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_sealed BOOLEAN NOT NULL DEFAULT FALSE,
  sealed_at TIMESTAMPTZ,
  bounced_count INTEGER NOT NULL DEFAULT 0 CHECK (bounced_count >= 0),
  focus_score INTEGER NOT NULL DEFAULT 0 CHECK (focus_score BETWEEN 0 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, member_name, manifest_date)
);

CREATE TABLE IF NOT EXISTS manifest_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id UUID NOT NULL REFERENCES daily_manifests(id) ON DELETE CASCADE,
  slot_order SMALLINT NOT NULL CHECK (slot_order BETWEEN 1 AND 4),
  task_title TEXT NOT NULL,
  alignment_score INTEGER NOT NULL DEFAULT 85 CHECK (alignment_score BETWEEN 0 AND 100),
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  proof_url TEXT,
  proof_note TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (manifest_id, slot_order)
);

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

CREATE INDEX IF NOT EXISTS idx_ai_audit_items_run_id
  ON ai_audit_items (run_id);

CREATE INDEX IF NOT EXISTS idx_icebox_items_workspace_created
  ON icebox_items (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_manifests_workspace_date
  ON daily_manifests (workspace_id, manifest_date DESC);

CREATE INDEX IF NOT EXISTS idx_manifest_slots_manifest_order
  ON manifest_slots (manifest_id, slot_order ASC);

CREATE INDEX IF NOT EXISTS idx_team_notifications_workspace_created
  ON team_notifications (workspace_id, created_at DESC);

-- Idempotent seed data for default workspace (core-product-w50)
INSERT INTO workspaces (id, slug, name, weekly_north_star)
VALUES (
  '11111111-1111-4111-8111-111111111101',
  'core-product-w50',
  'CORE PRODUCT TEAM / W50',
  'Ship Stripe Checkout MVP & complete 3 user interviews before Friday 17:00'
)
ON CONFLICT DO NOTHING;

INSERT INTO daily_manifests (
  id,
  workspace_id,
  member_name,
  member_role,
  manifest_date,
  is_sealed,
  sealed_at,
  bounced_count,
  focus_score
)
SELECT
  v.id,
  w.id,
  v.member_name,
  v.member_role,
  CURRENT_DATE,
  TRUE,
  NOW(),
  v.bounced_count,
  v.focus_score
FROM (
  VALUES
    ('22222222-2222-4222-8222-222222222101'::uuid, 'Maya Lin', 'PRODUCT DESIGN', 4, 94),
    ('22222222-2222-4222-8222-222222222102'::uuid, 'Rafi Pratama', 'SYSTEMS ENG', 6, 91),
    ('22222222-2222-4222-8222-222222222103'::uuid, 'Sinta Wijaya', 'FRONTEND ENG', 3, 89)
) AS v(id, member_name, member_role, bounced_count, focus_score)
JOIN workspaces w ON w.slug = 'core-product-w50'
ON CONFLICT DO NOTHING;

INSERT INTO manifest_slots (id, manifest_id, slot_order, task_title, alignment_score, completed)
SELECT v.id, v.manifest_id, v.slot_order, v.task_title, v.alignment_score, v.completed
FROM (
  VALUES
    ('44444444-4444-4444-8444-444444444101'::uuid, '22222222-2222-4222-8222-222222222101'::uuid, 1::smallint, 'Finalize mobile checkout error-state hierarchy', 95, TRUE),
    ('44444444-4444-4444-8444-444444444102'::uuid, '22222222-2222-4222-8222-222222222101'::uuid, 2::smallint, 'Co-lead beta user interview #2 with Alex', 94, TRUE),
    ('44444444-4444-4444-8444-444444444103'::uuid, '22222222-2222-4222-8222-222222222101'::uuid, 3::smallint, 'QA touch-target spacing on payment sheet', 93, FALSE),
    ('44444444-4444-4444-8444-444444444201'::uuid, '22222222-2222-4222-8222-222222222102'::uuid, 1::smallint, 'Deploy Postgres connection pooler config to production', 92, TRUE),
    ('44444444-4444-4444-8444-444444444202'::uuid, '22222222-2222-4222-8222-222222222102'::uuid, 2::smallint, 'Verify webhook retry backoff on 502 responses', 90, FALSE),
    ('44444444-4444-4444-8444-444444444301'::uuid, '22222222-2222-4222-8222-222222222103'::uuid, 1::smallint, 'Hook up Stripe Elements card validation feedback', 91, TRUE),
    ('44444444-4444-4444-8444-444444444302'::uuid, '22222222-2222-4222-8222-222222222103'::uuid, 2::smallint, 'Eliminate layout shift on order summary drawer', 89, TRUE),
    ('44444444-4444-4444-8444-444444444303'::uuid, '22222222-2222-4222-8222-222222222103'::uuid, 3::smallint, 'Run Lighthouse accessibility pass on checkout route', 87, FALSE)
) AS v(id, manifest_id, slot_order, task_title, alignment_score, completed)
JOIN daily_manifests dm ON dm.id = v.manifest_id
ON CONFLICT DO NOTHING;

INSERT INTO icebox_items (
  id,
  workspace_id,
  title,
  bounce_category,
  alignment_score,
  diagnosis,
  parked_label
)
SELECT v.id, w.id, v.title, v.bounce_category, v.alignment_score, v.diagnosis, v.parked_label
FROM (
  VALUES
    (
      '33333333-3333-4333-8333-333333333101'::uuid,
      'Dark mode high-contrast theme switcher',
      'BUSYWORK',
      14,
      'Deferred during W50 Tuesday Gate — cosmetic enhancement.',
      'DEC 04 • 08:45'
    ),
    (
      '33333333-3333-4333-8333-333333333102'::uuid,
      'Automated Slack webhook digest for failed charges',
      'SCOPE_CREEP',
      26,
      'Deferred during W50 Wednesday Gate — post-launch ops tooling.',
      'DEC 04 • 09:12'
    )
) AS v(id, title, bounce_category, alignment_score, diagnosis, parked_label)
JOIN workspaces w ON w.slug = 'core-product-w50'
ON CONFLICT DO NOTHING;
