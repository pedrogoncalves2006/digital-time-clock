import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  is_active     INTEGER NOT NULL DEFAULT 1,
  start_time    TEXT    NOT NULL DEFAULT '08:00',
  end_time      TEXT    NOT NULL DEFAULT '17:00',
  tolerance_min INTEGER NOT NULL DEFAULT 10,
  created_at    TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Each row is one face sample: 128 numbers as JSON. Photos are never stored.
CREATE TABLE IF NOT EXISTS faces (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  descriptor   TEXT    NOT NULL,
  consented_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_faces_user ON faces(user_id);

-- Each row is one work period: a clock-in and its matching clock-out.
CREATE TABLE IF NOT EXISTS records (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES users(id),
  work_date        TEXT    NOT NULL,
  clock_in         TEXT    NOT NULL,
  clock_out        TEXT,
  scheduled_start  TEXT    NOT NULL,
  is_late          INTEGER NOT NULL DEFAULT 0,
  minutes_late     INTEGER NOT NULL DEFAULT 0,
  clock_in_method  TEXT    NOT NULL CHECK (clock_in_method IN ('face', 'password')),
  clock_out_method TEXT    CHECK (clock_out_method IN ('face', 'password'))
);
CREATE INDEX IF NOT EXISTS idx_records_user ON records(user_id, work_date);
CREATE INDEX IF NOT EXISTS idx_records_work_date ON records(work_date);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method     TEXT    NOT NULL CHECK (method IN ('face', 'password')),
  expires_at INTEGER NOT NULL
);
`;

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

export function runTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
