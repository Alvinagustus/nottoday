-- Optional hashed room passcode for Team Rooms (SHA-256 hex digest)
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS room_passcode VARCHAR(128);
