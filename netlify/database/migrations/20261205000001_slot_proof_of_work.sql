ALTER TABLE manifest_slots
  ADD COLUMN IF NOT EXISTS proof_url TEXT,
  ADD COLUMN IF NOT EXISTS proof_note TEXT,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

-- Backfill realistic Ship Proof Receipts on completed demo teammate slots
UPDATE manifest_slots
SET
  proof_url = COALESCE(proof_url, 'https://www.figma.com/file/nottoday-checkout-error-states'),
  proof_note = COALESCE(proof_note, 'Published mobile error-state frames & handoff specs in Figma.'),
  completed_at = COALESCE(completed_at, NOW() - INTERVAL '2 hours')
WHERE id = '44444444-4444-4444-8444-444444444101'::uuid;

UPDATE manifest_slots
SET
  proof_url = COALESCE(proof_url, 'https://www.loom.com/share/beta-interview-02-notes'),
  proof_note = COALESCE(proof_note, 'Logged 4 checkout friction clips + timestamped takeaways.'),
  completed_at = COALESCE(completed_at, NOW() - INTERVAL '1 hour')
WHERE id = '44444444-4444-4444-8444-444444444102'::uuid;

UPDATE manifest_slots
SET
  proof_url = COALESCE(proof_url, 'https://github.com/acme/checkout/pull/418'),
  proof_note = COALESCE(proof_note, 'Merged PR #418 enabling pooled Postgres connections in prod.'),
  completed_at = COALESCE(completed_at, NOW() - INTERVAL '95 minutes')
WHERE id = '44444444-4444-4444-8444-444444444201'::uuid;

UPDATE manifest_slots
SET
  proof_url = COALESCE(proof_url, 'https://github.com/acme/checkout/pull/421'),
  proof_note = COALESCE(proof_note, 'Wired inline card error messages & verified declined test cards.'),
  completed_at = COALESCE(completed_at, NOW() - INTERVAL '70 minutes')
WHERE id = '44444444-4444-4444-8444-444444444301'::uuid;

UPDATE manifest_slots
SET
  proof_url = COALESCE(proof_url, 'https://github.com/acme/checkout/pull/424'),
  proof_note = COALESCE(proof_note, 'Reserved drawer skeleton height; CLS dropped from 0.14 to 0.00.'),
  completed_at = COALESCE(completed_at, NOW() - INTERVAL '35 minutes')
WHERE id = '44444444-4444-4444-8444-444444444302'::uuid;
