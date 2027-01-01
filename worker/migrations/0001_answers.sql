-- What people answered. Nothing here leads back to a person, a room or a photo.
-- `batch` is a random id made for one round, so sending a round twice is harmless.
CREATE TABLE answers (
  batch TEXT NOT NULL,
  n INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  judge TEXT NOT NULL,
  object TEXT NOT NULL,
  votes INTEGER NOT NULL,
  players INTEGER NOT NULL,
  time INTEGER NOT NULL,
  PRIMARY KEY (batch, n)
) WITHOUT ROWID;
