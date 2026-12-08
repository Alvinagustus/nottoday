ALTER TABLE manifest_slots
  DROP CONSTRAINT IF EXISTS manifest_slots_slot_order_check;

ALTER TABLE manifest_slots
  ADD CONSTRAINT manifest_slots_slot_order_check
  CHECK (slot_order BETWEEN 1 AND 4);
