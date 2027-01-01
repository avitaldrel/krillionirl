-- Which kinds of phones play, and what broke on them. Never who or which room.
-- `id` is the same random number as in `outcomes` for somebody who got in, so a
-- phone that crashes again and again in one game counts as one.
CREATE TABLE devices (
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  model TEXT NOT NULL,
  os TEXT NOT NULL,
  browser TEXT NOT NULL,
  place TEXT NOT NULL,
  PRIMARY KEY (id, kind)
) WITHOUT ROWID;

CREATE TABLE device_totals (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  model TEXT NOT NULL,
  os TEXT NOT NULL,
  browser TEXT NOT NULL,
  place TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, kind, model, os, browser, place)
) WITHOUT ROWID;

CREATE TRIGGER device_added AFTER INSERT ON devices BEGIN
  INSERT INTO device_totals VALUES (new.day, new.kind, new.model, new.os, new.browser, new.place, 1)
    ON CONFLICT DO UPDATE SET n = n + 1;
END;
