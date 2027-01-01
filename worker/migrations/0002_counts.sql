-- How many people got in, and why others could not. Never who, where or which room.
-- `id` is a random number for one attempt, so a repeated report changes nothing.
CREATE TABLE outcomes (
  id TEXT PRIMARY KEY,
  step INTEGER NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL,
  phone TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE totals (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL,
  phone TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, kind, reason, phone)
) WITHOUT ROWID;

CREATE TRIGGER outcome_added AFTER INSERT ON outcomes BEGIN
  INSERT INTO totals VALUES (new.day, new.kind, new.reason, new.phone, 1)
    ON CONFLICT DO UPDATE SET n = n + 1;
END;

-- Somebody who failed and then got in moves from one total to the other.
CREATE TRIGGER outcome_changed AFTER UPDATE ON outcomes BEGIN
  UPDATE totals SET n = n - 1
    WHERE day = old.day AND kind = old.kind AND reason = old.reason AND phone = old.phone;
  INSERT INTO totals VALUES (new.day, new.kind, new.reason, new.phone, 1)
    ON CONFLICT DO UPDATE SET n = n + 1;
END;
