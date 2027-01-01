// Datenbank: SQLite (in Node.js eingebaut, keine Extra-Installation nötig)
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');

db.exec(`
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  join_code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,  -- Login: E-Mail-Adresse (Admin: "admin")
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  hash TEXT PRIMARY KEY,         -- sha256 des Tokens aus dem Mail-Link
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,         -- verify | reset
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS challenges (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  deadline INTEGER,
  published INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  comment TEXT NOT NULL DEFAULT '',
  points INTEGER,
  updated_at INTEGER NOT NULL,
  UNIQUE (challenge_id, group_id)
);
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY,
  submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  file TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gallery_photos (   -- Fotos ohne Challenge: vom ICF Youth (official=1) oder Schnappschüsse (official=0)
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  file TEXT NOT NULL,
  thumb TEXT,
  caption TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS announcements (    -- Ankündigungen & Quick-Events auf der Startseite
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'info',          -- info | event | challenge
  event_at INTEGER,
  location TEXT NOT NULL DEFAULT '',
  link TEXT,                                  -- z.B. #/challenges/5
  pushed INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (   -- Geräte mit aktivierten Push-Benachrichtigungen
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS points (
  id INTEGER PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  source TEXT NOT NULL,          -- challenge | game | bonus
  ref TEXT,                      -- z.B. submission:5 oder round:3
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS points_group ON points(group_id);
CREATE INDEX IF NOT EXISTS points_ref ON points(ref);
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  categories TEXT NOT NULL,      -- JSON-Array
  time_limit INTEGER NOT NULL DEFAULT 0,
  letters TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',  -- active | finished
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS game_groups (
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, group_id)
);
CREATE TABLE IF NOT EXISTS game_players (    -- wer pro Smallgroup mitschreiben darf (max. games.max_players)
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  no INTEGER NOT NULL,
  letter TEXT NOT NULL,
  phase TEXT NOT NULL,           -- countdown | playing | stopped | scored
  play_at INTEGER NOT NULL,
  ends_at INTEGER,
  stopped_at INTEGER,
  stopped_by INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS answers (
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  points INTEGER,
  PRIMARY KEY (round_id, group_id, idx)
);
`);

// Spalten nachträglich ergänzen, damit bestehende Datenbanken weiter funktionieren
function addColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
addColumn('users', 'verified', 'INTEGER NOT NULL DEFAULT 0');
addColumn('groups', 'created_by', 'INTEGER');
addColumn('photos', 'thumb', 'TEXT');
addColumn('challenges', 'thumb', 'TEXT');
addColumn('gallery_photos', 'official', 'INTEGER NOT NULL DEFAULT 1');
addColumn('gallery_photos', 'group_id', 'INTEGER REFERENCES groups(id) ON DELETE SET NULL');
addColumn('games', 'max_players', 'INTEGER NOT NULL DEFAULT 0'); // 0 = unbegrenzt
addColumn('games', 'rounds', 'INTEGER NOT NULL DEFAULT 0');      // Runden pro Spiel (1–3), 0 = unbegrenzt (Spiele von vor dem Update)
addColumn('challenges', 'kind', "TEXT NOT NULL DEFAULT 'challenge'"); // challenge | task (Bonus-Task, ganzes Camp)
addColumn('challenges', 'group_photo', 'INTEGER NOT NULL DEFAULT 0');   // 1 = hochgeladenes Foto wird Smallgroup-Bild
addColumn('groups', 'image', 'TEXT');                                    // Profilbild der Smallgroup (Datei in UPLOAD_DIR)
addColumn('groups', 'image_src', 'TEXT');                                // Foto (Dateiname), aus dem das Profilbild stammt
addColumn('groups', 'image_full', 'TEXT');                               // Profilbild in voller Grösse (Grossansicht in der Rangliste)
addColumn('challenges', 'questions', "TEXT NOT NULL DEFAULT '[]'");     // Antwortfelder: JSON [{ q: Frage, a: Lösung (nur Admin) }]
addColumn('challenges', 'publish_at', 'INTEGER');                        // Entwurf automatisch freischalten (Zeitpunkt)
addColumn('challenges', 'publish_announce', 'INTEGER NOT NULL DEFAULT 0'); // … dann auf der Startseite ankündigen
addColumn('challenges', 'publish_push', 'INTEGER NOT NULL DEFAULT 0');     // … dann Push an alle
addColumn('submissions', 'answers', "TEXT NOT NULL DEFAULT '[]'");       // Antworten der Smallgroup: JSON ["…", "…"]
addColumn('challenges', 'vote', 'INTEGER NOT NULL DEFAULT 0');            // 1 = Smallgroups bewerten gegenseitig ihre Videos (1–10)
addColumn('challenges', 'vote_closed_at', 'INTEGER');                     // Abstimmung beendet, Punkte vergeben
db.exec(`CREATE TABLE IF NOT EXISTS votes (   -- Note einer Smallgroup für das Video einer anderen
  submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,                      -- 1–10
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (submission_id, group_id)
)`);
addColumn('games', 'mode', "TEXT NOT NULL DEFAULT 'groups'");           // groups = Smallgroups (zählt in der Rangliste) | solo = Open Lobby
addColumn('rounds', 'stopped_user', 'INTEGER REFERENCES users(id) ON DELETE SET NULL'); // Open Lobby: wer STOPP gedrückt hat
db.exec(`CREATE TABLE IF NOT EXISTS game_solo (   -- Open Lobby: wer mitspielt (jede Person für sich)
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE TABLE IF NOT EXISTS solo_answers (          -- Open Lobby: Antworten pro Person (sonst Tabelle answers)
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  points INTEGER,
  PRIMARY KEY (round_id, user_id, idx)
)`);
db.exec("UPDATE users SET verified = 1 WHERE role = 'admin'");

const num = (v) => (typeof v === 'bigint' ? Number(v) : v);

export const one = (sql, ...p) => db.prepare(sql).get(...p);
export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const run = (sql, ...p) => {
  const r = db.prepare(sql).run(...p);
  return { changes: num(r.changes), id: num(r.lastInsertRowid) };
};

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Tägliches Backup der Datenbank nach DATA_DIR/backups (die letzten 14 Tage bleiben)
export function backupDatabase() {
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(dir, `app-${day}.db`);
  if (fs.existsSync(file)) return null;
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = fs.readdirSync(dir).filter((f) => /^app-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -14);
  old.forEach((f) => fs.rmSync(path.join(dir, f), { force: true }));
  return file;
}

export function getSetting(key, fallback = null) {
  const row = one('SELECT value FROM settings WHERE key = ?', key);
  return row ? JSON.parse(row.value) : fallback;
}
export function setSetting(key, value) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key, JSON.stringify(value));
}
