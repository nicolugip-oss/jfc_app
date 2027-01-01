// REST-API für Login, Smallgroups, Challenges, Galerie, Punkte und Admin-Funktionen
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { one, all, run, tx, UPLOAD_DIR, getSetting, setSetting } from './db.js';
import {
  HttpError, hashPassword, hashPasswordAsync, verifyPasswordAsync, createSession, destroySession,
  requireUser, requireAdmin, createToken, consumeToken, limit,
} from './auth.js';
import { verifyMail, resetMail, sendMail, checkMail, mailConfigured } from './mail.js';
import { DEFAULT_CATEGORIES, DEFAULT_LETTERS } from './game.js';
import { initPush, pushPublicKey, allowedEndpoint, sendPush } from './push.js';

const bad = (m) => new HttpError(400, m);
const now = () => Date.now();
const MIN = 60_000;
const VERIFY_TTL = 7 * 24 * 60 * MIN;
const RESET_TTL = 2 * 60 * MIN;
const verificationOn = () => process.env.EMAIL_VERIFICATION !== 'off';

function text(v, { name, min = 1, max = 200 }) {
  const s = String(v ?? '').trim();
  if (s.length < min) throw bad(min <= 1 ? `${name} fehlt` : `${name}: mindestens ${min} Zeichen`);
  if (s.length > max) throw bad(`${name}: höchstens ${max} Zeichen`);
  return s;
}
const int = (v, def = 0) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : def);
function email(v) {
  const e = String(v ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) || e.length > 120) throw bad('Bitte eine gültige E-Mail-Adresse angeben');
  return e;
}
function password(v) {
  const pw = String(v || '');
  if (pw.length < 8) throw bad('Passwort: mindestens 8 Zeichen');
  if (pw.length > 200) throw bad('Passwort ist zu lang');
  return pw;
}
const appUrl = (req) => (process.env.APP_URL || (process.env.DOMAIN ? `https://${process.env.DOMAIN}` : `${req.protocol}://${req.get('host')}`)).replace(/\/$/, '');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newJoinCode() {
  for (;;) {
    const code = Array.from(crypto.randomBytes(5), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
    if (!one('SELECT 1 FROM groups WHERE join_code = ?', code)) return code;
  }
}
function createGroup(name, createdBy = null) {
  const n = text(name, { name: 'Smallgroup-Name', min: 2, max: 40 });
  if (one('SELECT 1 FROM groups WHERE name = ?', n)) throw bad('Diesen Smallgroup-Namen gibt es schon – frag deine Smallgroup nach dem Einladungslink');
  return run('INSERT INTO groups (name, join_code, created_by, created_at) VALUES (?, ?, ?, ?)', n, newJoinCode(), createdBy, now()).id;
}
function groupByCode(code) {
  const g = one('SELECT id FROM groups WHERE join_code = ?', String(code || '').trim().toUpperCase());
  if (!g) throw new HttpError(404, 'Diesen Smallgroup-Code gibt es nicht');
  return g.id;
}
function resolveGroup({ groupMode, groupName, groupCode }, userId = null) {
  if (groupMode === 'create') return createGroup(groupName, userId);
  if (groupMode === 'join') return groupByCode(groupCode);
  throw bad('Bitte eine Smallgroup erstellen oder beitreten');
}

// ---------- Uploads ----------
// Fotos (werden im Browser verkleinert) und Videos (z.B. für «Camp News»), max. MAX_VIDEO_MB pro Datei
export const MAX_UPLOAD_MB = Math.max(15, Number(process.env.MAX_VIDEO_MB) || 200);
const EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/heic': '.heic',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'video/x-m4v': '.mp4',
};
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (EXT[file.mimetype] || '.img')),
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 20 },
  // Videos nur als Hauptdatei, Vorschaubilder (thumbs) immer als Bild
  fileFilter: (_req, file, cb) => cb(null, /^image\//.test(file.mimetype) || (file.fieldname === 'photos' && file.mimetype in EXT)),
});
// SQL-Ausdruck: ist die Datei ein Video?
const isVideoName = (f) => /\.(mp4|mov|webm)$/.test(f || '');
const imgUrl = (col) => `CASE WHEN ${col} IS NULL THEN NULL ELSE '/uploads/' || ${col} END`;
const isVideo = (col) => `(${col} LIKE '%.mp4' OR ${col} LIKE '%.mov' OR ${col} LIKE '%.webm')`;
const removeFile = (f) => f && fs.rm(path.join(UPLOAD_DIR, path.basename(f)), { force: true }, () => {});
const uploadedFiles = (req) => [
  ...(Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat()),
  ...(req.file ? [req.file] : []),
];
const cleanupUploads = (req) => uploadedFiles(req).forEach((f) => removeFile(f.filename));
// Profilbild der Smallgroup: Kopie des Fotos anlegen (bleibt, auch wenn das Challenge-Foto gelöscht wird)
// src = Vorschaubild (für die runden Bilder), srcFile = Challenge-Foto in voller Grösse (für die Grossansicht).
// Wird das Challenge-Foto gelöscht, verschwindet auch das Profilbild.
const copyUpload = (src) => {
  const file = crypto.randomBytes(16).toString('hex') + (path.extname(src) || '.jpg');
  fs.copyFileSync(path.join(UPLOAD_DIR, path.basename(src)), path.join(UPLOAD_DIR, file));
  return file;
};
function setGroupImage(groupId, src, srcFile) {
  const image = copyUpload(src);
  const full = srcFile && srcFile !== src ? copyUpload(srcFile) : null;
  const old = one('SELECT image, image_full FROM groups WHERE id = ?', groupId);
  run('UPDATE groups SET image = ?, image_full = ?, image_src = ? WHERE id = ?', image, full, srcFile, groupId);
  removeFile(old?.image);
  removeFile(old?.image_full);
}
function clearGroupImage(where, ...params) {
  const gs = all(`SELECT id, image, image_full FROM groups WHERE image IS NOT NULL AND ${where}`, ...params);
  for (const g of gs) {
    run('UPDATE groups SET image = NULL, image_full = NULL, image_src = NULL WHERE id = ?', g.id);
    removeFile(g.image);
    removeFile(g.image_full);
  }
  return gs.length;
}
// Gruppenbilder von vor diesem Update hatten nur das Vorschaubild → Grossansicht aus dem Original-Foto nachrüsten
function backfillGroupImages() {
  for (const g of all('SELECT id, image_src FROM groups WHERE image IS NOT NULL AND image_full IS NULL AND image_src IS NOT NULL')) {
    if (!fs.existsSync(path.join(UPLOAD_DIR, path.basename(g.image_src)))) continue;
    run('UPDATE groups SET image_full = ? WHERE id = ?', copyUpload(g.image_src), g.id);
  }
}

// ---------- Abfragen ----------
// Antwortfelder einer Challenge: [{ q: Frage/Aufgabe, a: Lösung }] – die Lösung sieht nur der Admin (bzw. alle nach der Deadline)
const parseJson = (v, fallback) => { try { const x = JSON.parse(v); return Array.isArray(x) ? x : fallback; } catch { return fallback; } };
const parseQuestions = (v) => parseJson(v, []).filter((x) => x && typeof x.q === 'string')
  .map((x) => ({ q: x.q, a: typeof x.a === 'string' ? x.a : '' }));
const parseAnswers = (v) => parseJson(v, []).map((x) => (typeof x === 'string' ? x : ''));
// Eingereicht = mindestens ein Foto/Video oder eine Antwort
const SUBMITTED = (s) => `(${s}.answers <> '[]' OR EXISTS (SELECT 1 FROM photos px WHERE px.submission_id = ${s}.id))`;
function meData(u) {
  const group = u.group_id ? one(`SELECT id, name, join_code AS code, created_by, ${imgUrl('image')} AS image,
    ${imgUrl('COALESCE(image_full, image)')} AS imageFull FROM groups WHERE id = ?`, u.group_id) : null;
  if (group) {
    group.members = all('SELECT id, display_name AS name FROM users WHERE group_id = ? ORDER BY display_name', group.id);
    group.isCreator = group.created_by === u.id;
    delete group.created_by;
  }
  return { user: { id: u.id, email: u.username, name: u.display_name, role: u.role }, group };
}

function leaderboard() {
  return all(`SELECT g.id, g.name, ${imgUrl('g.image')} AS image, ${imgUrl('COALESCE(g.image_full, g.image)')} AS imageFull,
      COALESCE(SUM(p.amount), 0) AS total,
      COALESCE(SUM(CASE WHEN p.source = 'challenge' THEN p.amount END), 0) AS challenge,
      COALESCE(SUM(CASE WHEN p.source = 'game' THEN p.amount END), 0) AS game,
      COALESCE(SUM(CASE WHEN p.source = 'bonus' THEN p.amount END), 0) AS bonus,
      (SELECT COUNT(*) FROM users u WHERE u.group_id = g.id) AS members
    FROM groups g LEFT JOIN points p ON p.group_id = g.id
    GROUP BY g.id ORDER BY total DESC, g.name COLLATE NOCASE`);
}

const PHOTO_COLS = `p.id, '/uploads/' || p.file AS url, '/uploads/' || COALESCE(p.thumb, p.file) AS thumb, u.display_name AS by,
  ${isVideo('p.file')} AS video`;
const photosOf = (submissionId) => all(`SELECT ${PHOTO_COLS}
  FROM photos p LEFT JOIN users u ON u.id = p.user_id WHERE p.submission_id = ? ORDER BY p.id`, submissionId);

function submissionsFor(where, ...params) {
  const subs = all(`SELECT s.id, s.challenge_id AS challengeId, c.title AS challengeTitle, c.points AS maxPoints, c.kind,
      s.group_id AS groupId, g.name AS groupName, s.comment, s.points, s.updated_at AS updatedAt, s.answers, c.questions
    FROM submissions s JOIN groups g ON g.id = s.group_id JOIN challenges c ON c.id = s.challenge_id
    WHERE ${where} AND ${SUBMITTED('s')}
    ORDER BY (s.points IS NOT NULL), s.updated_at DESC`, ...params);
  for (const s of subs) {
    s.photos = photosOf(s.id);
    s.questions = parseQuestions(s.questions);
    s.answers = parseAnswers(s.answers);
  }
  return subs;
}

// ---------- Tasks mit Abstimmung: jede Smallgroup gibt jedem fremden Video 1–10 ----------
// Punkte nach Durchschnitt; bei gleichem Durchschnitt zählt, wer mehr Bewertungen hat, sonst geteilter Platz
export const VOTE_PRIZES = [30, 20, 15];
export const VOTE_REST = 5;
const HAS_VIDEO = (s) => `EXISTS (SELECT 1 FROM photos pv WHERE pv.submission_id = ${s}.id AND ${isVideo('pv.file')})`;
function voteRanking(challengeId) {
  const rows = all(`SELECT s.id, s.group_id AS groupId, g.name AS groupName, s.points,
      COUNT(v.group_id) AS votes, AVG(v.score) AS avg
    FROM submissions s JOIN groups g ON g.id = s.group_id LEFT JOIN votes v ON v.submission_id = s.id
    WHERE s.challenge_id = ? AND ${HAS_VIDEO('s')} GROUP BY s.id`, challengeId);
  rows.sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0) || b.votes - a.votes || a.id - b.id);
  rows.forEach((x, i) => {
    const prev = rows[i - 1];
    // Ohne Bewertung kein Platz (gibt die Punkte für «alle anderen»)
    x.place = !x.votes ? null : prev && prev.avg === x.avg && prev.votes === x.votes ? prev.place : i + 1;
    x.prize = x.place && x.place <= VOTE_PRIZES.length ? VOTE_PRIZES[x.place - 1] : VOTE_REST;
  });
  return rows;
}
// Alles für die Task-Seite: Videos aller Smallgroups, eigene Noten, Resultat (Admin immer, alle anderen erst am Schluss)
function voteState(c, user) {
  const admin = user.role === 'admin';
  const gid = user.group_id ?? -1;
  const showResult = admin || !!c.voteClosedAt;
  const media = new Map();
  for (const p of all(`SELECT ${PHOTO_COLS}, p.submission_id AS sid FROM photos p JOIN submissions s ON s.id = p.submission_id
      LEFT JOIN users u ON u.id = p.user_id WHERE s.challenge_id = ? AND ${isVideo('p.file')} ORDER BY p.id`, c.id)) {
    if (!media.has(p.sid)) media.set(p.sid, p);
  }
  const my = new Map(all(`SELECT v.submission_id AS sid, v.score, u.display_name AS by FROM votes v JOIN submissions s ON s.id = v.submission_id
    LEFT JOIN users u ON u.id = v.user_id WHERE s.challenge_id = ? AND v.group_id = ?`, c.id, gid).map((v) => [v.sid, v]));
  const ranking = voteRanking(c.id);
  const videos = ranking.map((x) => {
    const p = media.get(x.id);
    return {
      id: x.id, groupId: x.groupId, groupName: x.groupName, mine: x.groupId === gid,
      photoId: p.id, url: p.url, thumb: p.thumb, myScore: my.get(x.id)?.score ?? null, myBy: my.get(x.id)?.by ?? null,
      ...(showResult ? { avg: x.avg, votes: x.votes, place: x.place, prize: c.voteClosedAt ? x.points ?? 0 : x.prize } : {}),
    };
  });
  // Während der Abstimmung: jede Smallgroup beginnt bei einem anderen Video, damit alle etwa gleich viele Bewertungen bekommen
  if (!showResult) {
    const key = (v) => (v.id * 7919 + gid * 104729) % 1009;
    videos.sort((a, b) => key(a) - key(b) || a.id - b.id);
  }
  const out = { closedAt: c.voteClosedAt, prizes: VOTE_PRIZES, rest: VOTE_REST, videos };
  if (admin) {
    // Wer hat noch nicht alle Videos bewertet?
    out.missing = all(`SELECT g.name, (SELECT COUNT(*) FROM submissions s WHERE s.challenge_id = ? AND s.group_id <> g.id AND ${HAS_VIDEO('s')}
        AND NOT EXISTS (SELECT 1 FROM votes v WHERE v.submission_id = s.id AND v.group_id = g.id)) AS open
      FROM groups g WHERE EXISTS (SELECT 1 FROM users u WHERE u.group_id = g.id) ORDER BY g.name COLLATE NOCASE`, c.id).filter((g) => g.open);
  }
  return out;
}

function parseDeadline(v) {
  if (!v) return null;
  const t = new Date(v).getTime();
  if (!Number.isFinite(t)) throw bad('Ungültige Deadline');
  return t;
}

async function sendVerification(req, user) {
  const token = createToken(user.id, 'verify', VERIFY_TTL);
  await verifyMail(user.username, user.display_name, `${appUrl(req)}/bestaetigen/${token}`);
}
// Mail ging nicht raus → verständliche Meldung statt «Serverfehler» (Grund steht im Log)
const mailDown = () => {
  throw new HttpError(503, 'Die Mail konnte gerade nicht gesendet werden. Versuch es in ein paar Minuten nochmals – oder melde dich beim Camp-Team, es kann dein Konto auch direkt freischalten.');
};

// Zeit für Push-Texte, in Schweizer Zeit
const fmtEvent = (ts) => new Date(ts).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function apiRouter({ io, game }) {
  const r = express.Router();
  // Änderungen live an alle melden. Mehrere Meldungen zum selben Thema innert 300 ms → nur eine,
  // damit bei vielen Uploads gleichzeitig nicht 170 Handys mehrmals pro Sekunde neu laden.
  const pendingTopics = new Set();
  let flushTimer = null;
  const refresh = (topic) => {
    pendingTopics.add(topic);
    flushTimer ||= setTimeout(() => {
      flushTimer = null;
      const topics = [...pendingTopics];
      pendingTopics.clear();
      for (const t of topics) io.emit('refresh', t);
    }, 300);
  };
  initPush();
  try { backfillGroupImages(); } catch (e) { console.error('Gruppenbilder nachrüsten:', e.message); }

  // Ankündigung speichern, live an alle in der App melden und optional als Push verschicken
  async function announce({ title, body = '', kind = 'info', eventAt = null, location = '', link = null, push = false, userId }) {
    const id = run(`INSERT INTO announcements (title, body, kind, event_at, location, link, pushed, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, title, body, kind, eventAt, location, link, push ? 1 : 0, userId, now()).id;
    refresh('announcements');
    io.emit('announcement:new', { id, title, kind, userId });
    let pushResult = null;
    if (push) {
      const icon = kind === 'event' ? '⚡ ' : kind === 'challenge' ? '📸 ' : '📢 ';
      const details = [eventAt ? `🕒 ${fmtEvent(eventAt)}` : '', location ? `📍 ${location}` : ''].filter(Boolean).join('  ');
      pushResult = await sendPush({
        title: icon + title,
        body: [details, body].filter(Boolean).join('\n').slice(0, 200),
        url: link || '#/',
        tag: `ann-${id}`,
      }, { excludeUserId: userId });
    }
    return { id, push: pushResult };
  }
  const moveSocketsToGroup = (userId, oldGroup, newGroup) => {
    if (oldGroup) io.in(`user:${userId}`).socketsLeave(`group:${oldGroup}`);
    if (newGroup) io.in(`user:${userId}`).socketsJoin(`group:${newGroup}`);
  };

  // ---------- Öffentlich ----------
  r.get('/config', (req, res) => {
    res.json({
      registrationCode: !!process.env.REGISTRATION_CODE,
      emailVerification: verificationOn(),
      leaderboardHidden: getSetting('leaderboardHidden', false),
      defaults: { categories: DEFAULT_CATEGORIES, letters: DEFAULT_LETTERS },
      maxUploadMb: MAX_UPLOAD_MB,
      appUrl: process.env.APP_URL || process.env.DOMAIN ? appUrl(req) : null, // für den QR-Code
    });
  });

  // Einladungslink: Name der Smallgroup anzeigen
  r.get('/invite/:code', (req, res) => {
    limit(`invite:${req.ip}`, 300, 10 * MIN);
    const g = one('SELECT name FROM groups WHERE join_code = ?', String(req.params.code || '').trim().toUpperCase());
    if (!g) throw new HttpError(404, 'Dieser Einladungslink ist ungültig');
    res.json({ name: g.name });
  });

  r.post('/register', async (req, res) => {
    limit(`register:${req.ip}`, 300, 10 * MIN);
    const b = req.body || {};
    const code = process.env.REGISTRATION_CODE;
    if (code && String(b.regCode || '').trim().toLowerCase() !== code.trim().toLowerCase()) {
      throw new HttpError(403, 'Der Camp-Code stimmt nicht');
    }
    const name = text(b.displayName, { name: 'Name', min: 2, max: 40 });
    const mail = email(b.email);
    const pw = password(b.password);
    const existing = one('SELECT verified FROM users WHERE username = ?', mail);
    if (existing) {
      throw Object.assign(new HttpError(409, existing.verified
        ? 'Mit dieser E-Mail gibt es schon ein Konto – logge dich ein oder setze dein Passwort zurück.'
        : 'Mit dieser E-Mail gibt es schon ein Konto, das noch nicht bestätigt ist.'), { code: existing.verified ? 'exists' : 'unverified' });
    }
    const verified = verificationOn() ? 0 : 1;
    const pwHash = await hashPasswordAsync(pw);
    if (one('SELECT 1 FROM users WHERE username = ?', mail)) throw new HttpError(409, 'Mit dieser E-Mail gibt es schon ein Konto – logge dich ein.');
    const userId = tx(() => {
      const id = run(`INSERT INTO users (username, display_name, password_hash, verified, created_at) VALUES (?, ?, ?, ?, ?)`,
        mail, name, pwHash, verified, now()).id;
      // «Ohne Smallgroup» geht auch, z.B. nur für die Open Lobby von Stadt Land Youth (beitreten kann man später auf der Startseite)
      if (b.groupMode !== 'none') run('UPDATE users SET group_id = ? WHERE id = ?', resolveGroup(b, id), id);
      return id;
    });
    refresh('groups');
    if (verified) {
      createSession(req, res, userId);
      return res.json({ ok: true, verify: false });
    }
    let mailError = false;
    try {
      await sendVerification(req, one('SELECT id, username, display_name FROM users WHERE id = ?', userId));
    } catch {
      mailError = true; // Details stehen im Log (sendMail)
    }
    res.json({ ok: true, verify: true, email: mail, mailError });
  });

  r.post('/login', async (req, res) => {
    const login = String(req.body?.email || '').trim().toLowerCase();
    limit(`login-ip:${req.ip}`, 600, MIN);
    limit(`login:${login}`, 10, 10 * MIN, 'Zu viele Versuche für dieses Konto – warte 10 Minuten oder setze dein Passwort zurück.');
    const u = one('SELECT id, password_hash, verified FROM users WHERE username = ?', login);
    if (!u || !(await verifyPasswordAsync(String(req.body?.password || ''), u.password_hash))) throw new HttpError(401, 'E-Mail oder Passwort falsch');
    if (!u.verified) {
      throw Object.assign(new HttpError(403, 'Bitte bestätige zuerst deine E-Mail-Adresse (Link in der Mail).'), { code: 'unverified' });
    }
    createSession(req, res, u.id);
    res.json({ ok: true });
  });

  r.post('/resend', async (req, res) => {
    const mail = email(req.body?.email);
    limit(`mail-ip:${req.ip}`, 200, 10 * MIN);
    limit(`mail:${mail}`, 3, 15 * MIN, 'Wir haben dir gerade schon Mails geschickt – schau auch im Spam-Ordner nach und versuche es in 15 Minuten nochmals.');
    const u = one('SELECT id, username, display_name, verified FROM users WHERE username = ?', mail);
    if (u && !u.verified) await sendVerification(req, u).catch(mailDown);
    res.json({ ok: true }); // absichtlich gleiche Antwort, egal ob das Konto existiert
  });

  r.post('/verify', (req, res) => {
    limit(`token:${req.ip}`, 200, 10 * MIN);
    const userId = consumeToken(String(req.body?.token || ''), 'verify');
    if (!userId) throw bad('Dieser Bestätigungslink ist ungültig oder abgelaufen. Logge dich ein, um einen neuen zu bekommen.');
    run('UPDATE users SET verified = 1 WHERE id = ?', userId);
    createSession(req, res, userId);
    refresh('groups');
    res.json({ ok: true });
  });

  r.post('/forgot', async (req, res) => {
    const mail = email(req.body?.email);
    limit(`mail-ip:${req.ip}`, 200, 10 * MIN);
    limit(`mail:${mail}`, 3, 15 * MIN, 'Wir haben dir gerade schon Mails geschickt – schau auch im Spam-Ordner nach und versuche es in 15 Minuten nochmals.');
    const u = one("SELECT id, username, display_name FROM users WHERE username = ? AND role = 'user'", mail);
    if (u) {
      const token = createToken(u.id, 'reset', RESET_TTL);
      await resetMail(u.username, u.display_name, `${appUrl(req)}/passwort-neu/${token}`).catch(mailDown);
    }
    res.json({ ok: true });
  });

  r.post('/reset', async (req, res) => {
    limit(`token:${req.ip}`, 200, 10 * MIN);
    const pwHash = await hashPasswordAsync(password(req.body?.password));
    const userId = consumeToken(String(req.body?.token || ''), 'reset');
    if (!userId) throw bad('Dieser Link ist ungültig oder abgelaufen. Fordere einfach einen neuen an.');
    run('UPDATE users SET password_hash = ?, verified = 1 WHERE id = ?', pwHash, userId);
    run('DELETE FROM sessions WHERE user_id = ?', userId);
    createSession(req, res, userId);
    res.json({ ok: true });
  });

  r.post('/logout', (req, res) => {
    destroySession(req, res);
    res.json({ ok: true });
  });

  // ---------- Eingeloggt ----------
  r.get('/me', (req, res) => res.json(req.user ? meData(req.user) : { user: null }));

  r.post('/me/group', requireUser, (req, res) => {
    if (req.user.role === 'admin') throw bad('Admins sind in keiner Smallgroup');
    const old = req.user.group_id;
    const groupId = tx(() => resolveGroup(req.body || {}, req.user.id));
    run('UPDATE users SET group_id = ? WHERE id = ?', groupId, req.user.id);
    moveSocketsToGroup(req.user.id, old, groupId);
    refresh('groups');
    game.broadcast();
    res.json({ ok: true });
  });

  r.get('/leaderboard', requireUser, (req, res) => {
    const hidden = getSetting('leaderboardHidden', false);
    if (hidden && req.user.role !== 'admin') return res.json({ hidden: true, groups: [] });
    res.json({ hidden, groups: leaderboard() });
  });

  r.get('/groups/:id/points', requireUser, (req, res) => {
    const id = int(req.params.id);
    if (req.user.role !== 'admin' && req.user.group_id !== id) throw new HttpError(403, 'Nur für die eigene Smallgroup');
    res.json(all('SELECT id, amount, reason, source, created_at AS createdAt FROM points WHERE group_id = ? ORDER BY id DESC', id));
  });

  r.get('/challenges', requireUser, (req, res) => {
    const admin = req.user.role === 'admin';
    res.json(all(`SELECT c.id, c.title, c.description, c.points, c.deadline, c.published, c.kind, c.group_photo AS groupPhoto,
        ${admin ? 'c.publish_at AS publishAt,' : ''} json_array_length(c.questions) AS questionCount,
        c.vote, c.vote_closed_at AS voteClosedAt,
        CASE WHEN c.vote = 1 AND c.vote_closed_at IS NULL THEN (SELECT COUNT(*) FROM submissions sv
          WHERE sv.challenge_id = c.id AND sv.group_id <> ? AND ${HAS_VIDEO('sv')}
          AND NOT EXISTS (SELECT 1 FROM votes v WHERE v.submission_id = sv.id AND v.group_id = ?)) ELSE 0 END AS toRate,
        CASE WHEN s.answers IS NOT NULL AND s.answers <> '[]' THEN 1 ELSE 0 END AS myAnswers,
        CASE WHEN c.image IS NULL THEN NULL ELSE '/uploads/' || c.image END AS image,
        CASE WHEN c.image IS NULL THEN NULL ELSE '/uploads/' || COALESCE(c.thumb, c.image) END AS thumb,
        s.points AS myPoints,
        (SELECT COUNT(*) FROM photos p WHERE p.submission_id = s.id) AS myPhotos,
        CASE WHEN c.vote = 1 THEN 0 ELSE (SELECT COUNT(*) FROM submissions s2 WHERE s2.challenge_id = c.id AND s2.points IS NULL AND ${SUBMITTED('s2')}) END AS pending,
        (SELECT COUNT(*) FROM submissions s3 WHERE s3.challenge_id = c.id AND ${SUBMITTED('s3')}) AS submitted
      FROM challenges c LEFT JOIN submissions s ON s.challenge_id = c.id AND s.group_id = ?
      ${admin ? '' : 'WHERE c.published = 1'}
      ORDER BY c.created_at DESC`, req.user.group_id ?? -1, req.user.group_id ?? -1, req.user.group_id ?? -1));
  });

  r.get('/challenges/:id', requireUser, (req, res) => {
    const admin = req.user.role === 'admin';
    const c = one(`SELECT id, title, description, points, deadline, published, kind, group_photo AS groupPhoto, questions,
        publish_at AS publishAt, publish_announce AS publishAnnounce, publish_push AS publishPush, vote, vote_closed_at AS voteClosedAt,
        CASE WHEN image IS NULL THEN NULL ELSE '/uploads/' || image END AS image
      FROM challenges WHERE id = ? ${admin ? '' : 'AND published = 1'}`, int(req.params.id));
    if (!c) throw new HttpError(404, 'Challenge nicht gefunden');
    // Lösungen: Admin immer, alle anderen erst nach der Deadline
    const showSolutions = admin || (c.deadline && now() > c.deadline);
    c.questions = parseQuestions(c.questions).map((x) => (showSolutions ? x : { q: x.q }));
    if (!admin) { delete c.publishAt; delete c.publishAnnounce; delete c.publishPush; }
    const mine = req.user.group_id
      ? one('SELECT id, comment, points, answers FROM submissions WHERE challenge_id = ? AND group_id = ?', c.id, req.user.group_id)
      : null;
    if (mine) {
      mine.photos = photosOf(mine.id);
      mine.answers = parseAnswers(mine.answers);
    }
    res.json({ challenge: c, mine, all: admin ? submissionsFor('s.challenge_id = ?', c.id) : undefined, voting: c.vote ? voteState(c, req.user) : undefined });
  });

  r.post('/challenges/:id/photos', requireUser, upload.fields([{ name: 'photos', maxCount: 10 }, { name: 'thumbs', maxCount: 10 }]), (req, res) => {
    const photos = req.files?.photos || [];
    const thumbs = req.files?.thumbs || [];
    let newGroupImage = false;
    try {
      if (!req.user.group_id) throw bad('Du bist in keiner Smallgroup');
      const c = one('SELECT id, deadline, group_photo, vote, vote_closed_at FROM challenges WHERE id = ? AND published = 1', int(req.params.id));
      if (!c) throw new HttpError(404, 'Challenge nicht gefunden');
      if (c.deadline && now() > c.deadline) throw bad('Die Deadline für diese Challenge ist vorbei');
      if (!photos.length) throw bad('Bitte mindestens ein Bild auswählen');
      if (c.vote) {
        if (c.vote_closed_at) throw bad('Die Abstimmung ist schon beendet');
        if (photos.some((f) => !isVideoName(f.filename))) throw bad('Bitte ein Video hochladen (kein Foto)');
        if (photos.length > 1 || one(`SELECT 1 FROM submissions s WHERE s.challenge_id = ? AND s.group_id = ? AND ${HAS_VIDEO('s')}`, c.id, req.user.group_id)) {
          throw bad('Pro Smallgroup zählt ein Video – löscht zuerst euer altes');
        }
      }
      tx(() => {
        run(`INSERT INTO submissions (challenge_id, group_id, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(challenge_id, group_id) DO UPDATE SET updated_at = excluded.updated_at`, c.id, req.user.group_id, now());
        const s = one('SELECT id, points FROM submissions WHERE challenge_id = ? AND group_id = ?', c.id, req.user.group_id);
        if (s.points !== null) throw bad('Eure Einreichung wurde schon bewertet');
        photos.forEach((f, i) => {
          run('INSERT INTO photos (submission_id, user_id, file, thumb, created_at) VALUES (?, ?, ?, ?, ?)',
            s.id, req.user.id, f.filename, thumbs[i]?.filename ?? null, now());
        });
        thumbs.slice(photos.length).forEach((f) => removeFile(f.filename));
        // Start-Challenge: das erste Foto wird das Profilbild der Smallgroup (Kopie, bleibt auch wenn das Foto gelöscht wird)
        const firstImg = c.group_photo ? photos.findIndex((f) => !isVideoName(f.filename)) : -1;
        if (firstImg >= 0) {
          setGroupImage(req.user.group_id, thumbs[firstImg]?.filename || photos[firstImg].filename, photos[firstImg].filename);
          newGroupImage = true;
        }
        if (typeof req.body?.comment === 'string' && req.body.comment.trim()) {
          run('UPDATE submissions SET comment = ? WHERE id = ?', req.body.comment.trim().slice(0, 500), s.id);
        }
      });
    } catch (e) {
      cleanupUploads(req);
      throw e;
    }
    refresh('submissions');
    if (newGroupImage) { refresh('groups'); refresh('points'); }
    // Live-Hinweis an alle: "Davids Crew hat ein neues Foto hochgeladen"
    const info = one('SELECT g.name AS groupName, c.title AS challengeTitle FROM groups g, challenges c WHERE g.id = ? AND c.id = ?',
      req.user.group_id, int(req.params.id));
    io.emit('photo:new', { ...info, count: photos.length, videos: photos.filter((f) => isVideoName(f.filename)).length, userId: req.user.id });
    res.json({ ok: true });
  });

  // Antwortfelder ausfüllen (jede Person der Smallgroup kann speichern, bis zur Bewertung bzw. Deadline)
  r.put('/challenges/:id/answers', requireUser, (req, res) => {
    if (!req.user.group_id) throw bad('Du bist in keiner Smallgroup');
    const c = one('SELECT id, deadline, questions FROM challenges WHERE id = ? AND published = 1', int(req.params.id));
    if (!c) throw new HttpError(404, 'Challenge nicht gefunden');
    if (c.deadline && now() > c.deadline) throw bad('Die Deadline für diese Challenge ist vorbei');
    const n = parseQuestions(c.questions).length;
    if (!n) throw bad('Diese Challenge hat keine Antwortfelder');
    // answers: Liste (alle ersetzen) oder { "0": "…", "3": "…" } (nur diese Felder – so überschreiben sich
    // zwei Personen derselben Smallgroup nicht gegenseitig, wenn sie gleichzeitig verschiedene Felder ausfüllen)
    const raw = req.body?.answers;
    if (!raw || typeof raw !== 'object') throw bad('Keine Antworten erhalten');
    const clean = (v) => String(v ?? '').trim().slice(0, 500);
    let answers;
    tx(() => {
      run(`INSERT INTO submissions (challenge_id, group_id, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(challenge_id, group_id) DO NOTHING`, c.id, req.user.group_id, now());
      const s = one('SELECT id, points, answers FROM submissions WHERE challenge_id = ? AND group_id = ?', c.id, req.user.group_id);
      if (s.points !== null) throw bad('Eure Einreichung wurde schon bewertet');
      const cur = parseAnswers(s.answers);
      answers = Array.from({ length: n }, (_, i) => cur[i] || '');
      if (Array.isArray(raw)) answers = answers.map((_, i) => clean(raw[i]));
      else for (const [k, v] of Object.entries(raw)) { const i = Number(k); if (Number.isInteger(i) && i >= 0 && i < n) answers[i] = clean(v); }
      run('UPDATE submissions SET answers = ?, updated_at = ? WHERE id = ?', answers.some(Boolean) ? JSON.stringify(answers) : '[]', now(), s.id);
    });
    refresh('submissions');
    io.to(`group:${req.user.group_id}`).emit('answers:saved', { challengeId: c.id, userId: req.user.id, by: req.user.display_name });
    res.json({ ok: true, answers });
  });

  r.put('/challenges/:id/comment', requireUser, (req, res) => {
    const s = one('SELECT id FROM submissions WHERE challenge_id = ? AND group_id = ?', int(req.params.id), req.user.group_id ?? -1);
    if (!s) throw bad('Ladet zuerst ein Bild hoch oder speichert eure Antworten');
    run('UPDATE submissions SET comment = ?, updated_at = ? WHERE id = ?', String(req.body?.comment || '').trim().slice(0, 500), now(), s.id);
    res.json({ ok: true });
  });

  r.delete('/photos/:id', requireUser, (req, res) => {
    const p = one(`SELECT p.id, p.file, p.thumb, p.submission_id, s.group_id, s.points FROM photos p JOIN submissions s ON s.id = p.submission_id WHERE p.id = ?`, int(req.params.id));
    if (!p) throw new HttpError(404, 'Bild nicht gefunden');
    if (req.user.role !== 'admin') {
      if (p.group_id !== req.user.group_id) throw new HttpError(403, 'Nicht eure Einreichung');
      if (p.points !== null) throw bad('Schon bewertet – Bild kann nicht mehr gelöscht werden');
    }
    run('DELETE FROM photos WHERE id = ?', p.id);
    // Die Noten galten diesem Video – ein neues beginnt wieder bei null
    if (isVideoName(p.file)) run('DELETE FROM votes WHERE submission_id = ?', p.submission_id);
    removeFile(p.file);
    removeFile(p.thumb);
    refresh('submissions');
    // Unpassendes Foto gelöscht → auch das Profilbild der Smallgroup, das daraus entstanden ist
    if (clearGroupImage('image_src = ?', p.file)) { refresh('groups'); refresh('points'); }
    res.json({ ok: true });
  });

  // Abstimmung: eine Note (1–10) pro Smallgroup und Video, änderbar bis zum Schluss
  let voteTimer = null;
  r.put('/submissions/:id/vote', requireUser, (req, res) => {
    const gid = req.user.group_id;
    if (!gid) throw bad('Du bist in keiner Smallgroup');
    const s = one(`SELECT s.id, s.group_id, s.challenge_id, c.vote_closed_at FROM submissions s JOIN challenges c ON c.id = s.challenge_id
      WHERE s.id = ? AND c.vote = 1 AND c.published = 1 AND ${HAS_VIDEO('s')}`, int(req.params.id));
    if (!s) throw new HttpError(404, 'Dieses Video gibt es nicht mehr');
    if (s.vote_closed_at) throw bad('Die Abstimmung ist schon beendet');
    if (s.group_id === gid) throw bad('Euer eigenes Video könnt ihr nicht bewerten');
    const score = Number(req.body?.score);
    if (!Number.isInteger(score) || score < 1 || score > 10) throw bad('Bitte 1 bis 10 Punkte geben');
    run(`INSERT INTO votes (submission_id, group_id, score, user_id, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(submission_id, group_id) DO UPDATE SET score = excluded.score, user_id = excluded.user_id, updated_at = excluded.updated_at`,
    s.id, gid, score, req.user.id, now());
    // Nur die eigene Smallgroup und die Admins informieren (nicht alle 170 Handys bei jeder Note)
    io.to(`group:${gid}`).emit('vote:saved', { challengeId: s.challenge_id, id: s.id, score, by: req.user.display_name, userId: req.user.id });
    voteTimer ||= setTimeout(() => { voteTimer = null; io.to('admins').emit('refresh', 'votes'); }, 1000);
    res.json({ ok: true, score });
  });

  // Galerie: selbst geteilte Fotos, neuste zuerst. Arten (kind):
  //   official = vom ICF-Youth-Team, snapshot = Schnappschuss von Teilnehmenden, photo = Challenge-Foto
  //   Standard (?source=gallery): nur official + snapshot – Challenge-Fotos landen NICHT automatisch in der Galerie.
  //   ?source=all|official|snapshots|challenges|community (= Schnappschüsse + Challenge-Fotos), ?challenge=ID
  //   ?before=<createdAt>:<kind>:<id> → nächste Seite
  r.get('/gallery', requireUser, (req, res) => {
    const admin = req.user.role === 'admin';
    const challenge = int(req.query.challenge);
    let source = challenge ? 'challenges' : String(req.query.source || 'gallery');
    if (source === 'groups') source = 'community'; // alter Name
    const wantOfficial = ['gallery', 'all', 'official'].includes(source);
    const wantSnapshots = ['gallery', 'all', 'snapshots', 'community'].includes(source);
    const wantChallenges = ['all', 'challenges', 'community'].includes(source);
    const parts = [];
    const params = [];
    // Spalten überall in derselben Reihenfolge (UNION verbindet nach Position)
    if (wantOfficial || wantSnapshots) {
      const flags = [wantOfficial ? 1 : null, wantSnapshots ? 0 : null].filter((v) => v !== null);
      parts.push(`SELECT CASE WHEN gp.official = 1 THEN 'official' ELSE 'snapshot' END AS kind, gp.id,
          '/uploads/' || gp.file AS url, '/uploads/' || COALESCE(gp.thumb, gp.file) AS thumb,
          CASE WHEN gp.official = 1 THEN 'ICF Youth' ELSE COALESCE(g.name, u.display_name, 'Camp') END AS groupName,
          gp.group_id AS groupId, NULL AS challengeId, gp.caption AS challengeTitle, gp.caption AS caption,
          CASE WHEN gp.official = 1 THEN NULL ELSE u.display_name END AS by, gp.user_id AS userId, gp.created_at AS createdAt,
          ${isVideo('gp.file')} AS video
        FROM gallery_photos gp LEFT JOIN groups g ON g.id = gp.group_id LEFT JOIN users u ON u.id = gp.user_id
        WHERE gp.official IN (${flags.join(', ')})`);
    }
    if (wantChallenges) {
      parts.push(`SELECT 'photo' AS kind, p.id, '/uploads/' || p.file AS url, '/uploads/' || COALESCE(p.thumb, p.file) AS thumb,
          g.name AS groupName, g.id AS groupId, c.id AS challengeId, c.title AS challengeTitle, '' AS caption,
          u.display_name AS by, p.user_id AS userId, p.created_at AS createdAt, ${isVideo('p.file')} AS video
        FROM photos p JOIN submissions s ON s.id = p.submission_id JOIN groups g ON g.id = s.group_id
        JOIN challenges c ON c.id = s.challenge_id LEFT JOIN users u ON u.id = p.user_id
        WHERE ${admin ? '1 = 1' : 'c.published = 1'}${challenge ? ' AND c.id = ?' : ''}`);
      if (challenge) params.push(challenge);
    }
    if (!parts.length) throw bad('Unbekannte Auswahl');
    let sql = `SELECT kind, id, url, thumb, groupName, groupId, challengeId, challengeTitle, caption, by, userId, createdAt, video
      FROM (${parts.join(' UNION ALL ')})`;
    const [t, k, i] = String(req.query.before || '').split(':');
    if (t && k && i) {
      sql += ' WHERE createdAt < ? OR (createdAt = ? AND (kind > ? OR (kind = ? AND id < ?)))';
      params.push(int(t), int(t), k, k, int(i));
    }
    const max = Math.min(100, Math.max(1, int(req.query.limit, 60)));
    const photos = all(`${sql} ORDER BY createdAt DESC, kind ASC, id DESC LIMIT ?`, ...params, max);
    const first = !req.query.before;
    res.json({
      photos,
      more: photos.length === max,
      challenges: first ? all(`SELECT c.id, c.title, COUNT(p.id) AS count
        FROM challenges c JOIN submissions s ON s.challenge_id = c.id JOIN photos p ON p.submission_id = s.id
        ${admin ? '' : 'WHERE c.published = 1'} GROUP BY c.id ORDER BY c.created_at DESC`) : undefined,
      officialCount: first ? one('SELECT COUNT(*) AS n FROM gallery_photos WHERE official = 1').n : undefined,
      snapshotCount: first ? one('SELECT COUNT(*) AS n FROM gallery_photos WHERE official = 0').n : undefined,
    });
  });

  // Schnappschüsse: alle können Camp-Fotos teilen (ohne Challenge)
  r.post('/gallery', requireUser, upload.fields([{ name: 'photos', maxCount: 10 }, { name: 'thumbs', maxCount: 10 }]), (req, res) => {
    const photos = req.files?.photos || [];
    const thumbs = req.files?.thumbs || [];
    const official = req.user.role === 'admin' ? 1 : 0;
    let caption = '';
    try {
      limit(`snapshot:${req.user.id}`, 40, 10 * MIN, 'Du hast gerade sehr viele Fotos geteilt – warte kurz und versuch es dann nochmals.');
      if (!photos.length) throw bad('Bitte mindestens ein Bild auswählen');
      caption = String(req.body?.caption || '').trim().slice(0, 120);
      tx(() => photos.forEach((f, i) => {
        run('INSERT INTO gallery_photos (user_id, group_id, official, file, thumb, caption, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          req.user.id, official ? null : req.user.group_id, official, f.filename, thumbs[i]?.filename ?? null, caption, now());
      }));
      thumbs.slice(photos.length).forEach((f) => removeFile(f.filename));
    } catch (e) { cleanupUploads(req); throw e; }
    refresh('gallery');
    const groupName = req.user.group_id ? one('SELECT name FROM groups WHERE id = ?', req.user.group_id)?.name : null;
    const videos = photos.filter((f) => isVideoName(f.filename)).length;
    io.emit('photo:new', official
      ? { official: true, groupName: 'ICF Youth', caption, count: photos.length, videos, userId: req.user.id }
      : { snapshot: true, groupName: groupName || req.user.display_name, by: req.user.display_name, caption, count: photos.length, videos, userId: req.user.id });
    res.json({ ok: true });
  });

  // Foto ohne Challenge löschen: eigene Schnappschüsse oder als Admin alles
  r.delete('/gallery/:id', requireUser, (req, res) => {
    const p = one('SELECT id, file, thumb, user_id FROM gallery_photos WHERE id = ?', int(req.params.id));
    if (!p) throw new HttpError(404, 'Foto nicht gefunden');
    if (req.user.role !== 'admin' && p.user_id !== req.user.id) throw new HttpError(403, 'Du kannst nur deine eigenen Fotos löschen');
    run('DELETE FROM gallery_photos WHERE id = ?', p.id);
    removeFile(p.file);
    removeFile(p.thumb);
    refresh('gallery');
    res.json({ ok: true });
  });

  // ---------- Ankündigungen ----------
  r.get('/announcements', requireUser, (req, res) => {
    const max = Math.min(50, Math.max(1, int(req.query.limit, 20)));
    res.json({
      items: all(`SELECT id, title, body, kind, event_at AS eventAt, location, link, pushed, created_at AS createdAt
        FROM announcements ORDER BY created_at DESC, id DESC LIMIT ?`, max),
      total: one('SELECT COUNT(*) AS n FROM announcements').n,
    });
  });

  // ---------- Push-Benachrichtigungen ----------
  r.get('/push/key', requireUser, (req, res) => res.json({ publicKey: pushPublicKey() }));
  r.post('/push/subscribe', requireUser, (req, res) => {
    const b = req.body || {};
    const endpoint = String(b.endpoint || '');
    const p256dh = String(b.keys?.p256dh || '');
    const auth = String(b.keys?.auth || '');
    if (!allowedEndpoint(endpoint) || !p256dh || !auth || endpoint.length > 1000 || p256dh.length > 200 || auth.length > 100) {
      throw bad('Dieses Gerät kann keine Push-Benachrichtigungen empfangen');
    }
    run(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      req.user.id, endpoint, p256dh, auth, now());
    res.json({ ok: true });
  });
  r.post('/push/unsubscribe', requireUser, (req, res) => {
    run('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', String(req.body?.endpoint || ''), req.user.id);
    res.json({ ok: true });
  });

  // ---------- Stadt Land Youth ----------
  r.post('/game/join', requireUser, (req, res) => { game.join(req.user); res.json({ ok: true }); });
  r.post('/game/seat', requireUser, (req, res) => { game.takeSeat(req.user); res.json({ ok: true }); });
  r.post('/game/seat/release', requireUser, (req, res) => { game.releaseSeat(req.user); res.json({ ok: true }); });

  // ---------- Admin ----------
  const a = express.Router();
  a.use(requireAdmin);

  // Challenges
  const isOn = (v) => v === '1' || v === true;
  const challengeFields = (b) => ({
    title: text(b.title, { name: 'Titel', max: 80 }),
    description: String(b.description || '').trim().slice(0, 4000),
    points: isOn(b.vote) ? VOTE_PRIZES[0] : Math.max(0, Math.min(10000, int(b.points))),
    vote: isOn(b.vote) ? 1 : 0,
    deadline: parseDeadline(b.deadline),
    published: b.published === '0' || b.published === false ? 0 : 1,
    kind: b.kind === 'task' ? 'task' : 'challenge',
    groupPhoto: b.groupPhoto === '1' || b.groupPhoto === true ? 1 : 0,
    questions: JSON.stringify(parseQuestions(typeof b.questions === 'string' ? b.questions : JSON.stringify(b.questions || []))
      .map((x) => ({ q: x.q.trim().slice(0, 1500), a: x.a.trim().slice(0, 300) })).filter((x) => x.q).slice(0, 30)),
    // Geplantes Freischalten (nur für Entwürfe); Ankündigung/Push dann gemäss den Häkchen
    publishAt: b.published === '0' || b.published === false ? parseDeadline(b.publishAt) : null,
    publishAnnounce: b.announce === '1' ? 1 : 0,
    publishPush: b.push === '1' ? 1 : 0,
  });
  const coverUpload = upload.fields([{ name: 'image', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]);
  // Neue (sichtbare) Challenge auf Wunsch auf der Startseite ankündigen und/oder per Push melden
  const announceNew = ({ id, f, wantAnnounce, wantPush, userId }) => {
    if (!f.published || (!wantAnnounce && !wantPush)) return null;
    return announce({
      title: `${f.kind === 'task' ? 'Neuer Task' : 'Neue Challenge'}: ${f.title}`,
      body: f.description.replace(/\s+/g, ' ').slice(0, 160),
      kind: 'challenge',
      link: `#/challenges/${id}`,
      push: wantPush,
      userId,
    });
  };
  const announceChallenge = (req, id, f) => announceNew({
    id, f, wantAnnounce: req.body?.announce === '1', wantPush: req.body?.push === '1', userId: req.user.id,
  });
  // Geplantes Freischalten: alle 20 s (und gleich beim Start) fällige Entwürfe veröffentlichen
  async function publishDue() {
    const due = all(`SELECT id, title, description, kind, publish_announce, publish_push FROM challenges
      WHERE published = 0 AND publish_at IS NOT NULL AND publish_at <= ?`, now());
    if (!due.length) return;
    const adminId = one("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1")?.id ?? null;
    for (const c of due) {
      run('UPDATE challenges SET published = 1, publish_at = NULL, created_at = ? WHERE id = ? AND published = 0', now(), c.id);
      console.log(`⏰ Automatisch freigeschaltet: ${c.title}`);
      await announceNew({ id: c.id, f: { ...c, published: 1 }, wantAnnounce: !!c.publish_announce, wantPush: !!c.publish_push, userId: adminId })
        ?.catch((e) => console.error('Ankündigung fehlgeschlagen:', e.message));
    }
    refresh('challenges');
    refresh('gallery');
  }
  const publishTick = () => publishDue().catch((e) => console.error('Geplantes Freischalten:', e.message));
  setTimeout(publishTick, 1000);
  setInterval(publishTick, 20_000).unref?.();
  a.post('/challenges', coverUpload, async (req, res) => {
    let id;
    let f;
    try {
      f = challengeFields(req.body || {});
      const img = req.files?.image?.[0]?.filename ?? null;
      const thumb = img ? req.files?.thumb?.[0]?.filename ?? null : null;
      id = run(`INSERT INTO challenges (title, description, points, deadline, published, kind, group_photo, questions,
                      publish_at, publish_announce, publish_push, vote, image, thumb, created_at)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, f.title, f.description, f.points, f.deadline, f.published, f.kind,
      f.groupPhoto, f.questions, f.publishAt, f.publishAnnounce, f.publishPush, f.vote, img, thumb, now()).id;
      refresh('challenges');
    } catch (e) { cleanupUploads(req); throw e; }
    const ann = await announceChallenge(req, id, f);
    res.json({ ok: true, id, push: ann?.push ?? null });
  });
  a.put('/challenges/:id', coverUpload, async (req, res) => {
    try {
      const c = one('SELECT id, image, thumb FROM challenges WHERE id = ?', int(req.params.id));
      if (!c) throw new HttpError(404, 'Challenge nicht gefunden');
      const f = challengeFields(req.body || {});
      let { image, thumb } = c;
      const newImg = req.files?.image?.[0]?.filename;
      if (newImg || req.body?.removeImage === '1') {
        removeFile(c.image);
        removeFile(c.thumb);
        image = newImg ?? null;
        thumb = newImg ? req.files?.thumb?.[0]?.filename ?? null : null;
      }
      run(`UPDATE challenges SET title = ?, description = ?, points = ?, deadline = ?, published = ?, kind = ?, group_photo = ?,
        questions = ?, publish_at = ?, publish_announce = ?, publish_push = ?, vote = ?, image = ?, thumb = ? WHERE id = ?`,
      f.title, f.description, f.points, f.deadline, f.published, f.kind, f.groupPhoto, f.questions,
      f.publishAt, f.publishAnnounce, f.publishPush, f.vote, image, thumb, c.id);
      refresh('challenges');
      refresh('gallery');
      const ann = await announceChallenge(req, c.id, f);
      res.json({ ok: true, push: ann?.push ?? null });
    } catch (e) { cleanupUploads(req); throw e; }
  });
  // Entwurf mit einem Tipp freischalten – auf Wunsch mit Ankündigung und Push
  a.post('/challenges/:id/publish', async (req, res) => {
    const c = one('SELECT id, title, description, published, kind FROM challenges WHERE id = ?', int(req.params.id));
    if (!c) throw new HttpError(404, 'Challenge nicht gefunden');
    if (c.published) throw bad('Diese Challenge ist schon sichtbar');
    run('UPDATE challenges SET published = 1, publish_at = NULL, created_at = ? WHERE id = ?', now(), c.id);
    refresh('challenges');
    refresh('gallery');
    const flag = (v) => (v === true || v === '1' ? '1' : '0');
    req.body = { announce: flag(req.body?.announce), push: flag(req.body?.push) };
    const ann = await announceChallenge(req, c.id, { ...c, published: 1 });
    res.json({ ok: true, push: ann?.push ?? null });
  });
  // Entwurf zu einem Zeitpunkt automatisch freischalten lassen (publishAt leer = Planung aufheben)
  a.post('/challenges/:id/schedule', (req, res) => {
    const c = one('SELECT id, published FROM challenges WHERE id = ?', int(req.params.id));
    if (!c) throw new HttpError(404, 'Challenge nicht gefunden');
    if (c.published) throw bad('Diese Challenge ist schon sichtbar');
    const at = parseDeadline(req.body?.publishAt);
    const flag = (v) => (v === true || v === '1' ? 1 : 0);
    run('UPDATE challenges SET publish_at = ?, publish_announce = ?, publish_push = ? WHERE id = ?',
      at, flag(req.body?.announce), flag(req.body?.push), c.id);
    refresh('challenges');
    if (at && at <= now()) publishTick();
    res.json({ ok: true, publishAt: at });
  });
  a.delete('/challenges/:id', (req, res) => {
    const c = one('SELECT id, image, thumb FROM challenges WHERE id = ?', int(req.params.id));
    if (!c) throw new HttpError(404, 'Challenge nicht gefunden');
    const files = all('SELECT p.file, p.thumb FROM photos p JOIN submissions s ON s.id = p.submission_id WHERE s.challenge_id = ?', c.id);
    tx(() => {
      run(`DELETE FROM points WHERE ref IN (SELECT 'submission:' || id FROM submissions WHERE challenge_id = ?)`, c.id);
      run('DELETE FROM challenges WHERE id = ?', c.id);
    });
    files.forEach((f) => { removeFile(f.file); removeFile(f.thumb); });
    removeFile(c.image);
    removeFile(c.thumb);
    refresh('challenges');
    refresh('points');
    refresh('gallery');
    res.json({ ok: true });
  });

  // Ankündigungen & Quick-Events
  a.post('/announcements', async (req, res) => {
    const b = req.body || {};
    const kind = b.kind === 'event' ? 'event' : 'info';
    const result = await announce({
      title: text(b.title, { name: 'Titel', max: 100 }),
      body: String(b.body || '').trim().slice(0, 1000),
      kind,
      eventAt: kind === 'event' ? parseDeadline(b.eventAt) : null,
      location: kind === 'event' ? String(b.location || '').trim().slice(0, 80) : '',
      push: b.push === true || b.push === '1',
      userId: req.user.id,
    });
    res.json({ ok: true, ...result });
  });
  a.delete('/announcements/:id', (req, res) => {
    run('DELETE FROM announcements WHERE id = ?', int(req.params.id));
    refresh('announcements');
    res.json({ ok: true });
  });
  // Live-Status fürs Admin-Dashboard: verbundene Handys, Push-Geräte, Speicher
  let diskCache = null;
  a.get('/status', async (req, res) => {
    if (!diskCache || Date.now() - diskCache.at > 60_000) {
      diskCache = { at: Date.now(), uploadsMb: null, freeMb: null };
      try {
        let bytes = 0;
        for (const f of fs.readdirSync(UPLOAD_DIR)) bytes += fs.statSync(path.join(UPLOAD_DIR, f)).size;
        diskCache.uploadsMb = Math.round(bytes / 1024 / 1024);
        const st = fs.statfsSync(UPLOAD_DIR);
        diskCache.freeMb = Math.round((st.bavail * st.bsize) / 1024 / 1024);
      } catch { /* im Demo nicht verfügbar */ }
    }
    res.json({
      online: io.engine?.clientsCount ?? null,
      people: new Set([...io.sockets.sockets.values()].map((s) => s.data.userId)).size,
      push: one('SELECT COUNT(*) AS devices, COUNT(DISTINCT user_id) AS people FROM push_subscriptions'),
      uploadsMb: diskCache.uploadsMb,
      freeMb: diskCache.freeMb,
      mail: mailConfigured || verificationOn() ? await checkMail() : null, // ohne Mail-Bestätigung kein Hinweis nötig
    });
  });
  // Mailversand prüfen: Anmeldung beim SMTP-Server testen und eine Testmail schicken
  a.post('/mail-test', async (req, res) => {
    limit(`mail-test:${req.ip}`, 10, 10 * MIN);
    const to = email(req.body?.email);
    const check = await checkMail({ force: true });
    if (!check.configured) throw bad('Der Mailversand ist noch nicht eingerichtet (SMTP fehlt in der .env).');
    if (!check.ok) throw new HttpError(502, check.error);
    try {
      await sendMail({
        to,
        subject: 'Testmail – Jesus First Camp',
        title: 'Testmail ✔',
        intro: 'Wenn du diese Mail liest, funktioniert der Mailversand der App: Bestätigungs-Mails und «Passwort vergessen» kommen an.',
        button: 'App öffnen',
        link: appUrl(req),
        outro: 'Diese Mail wurde im Admin-Bereich ausgelöst.',
      });
    } catch (e) {
      throw new HttpError(502, e.hint || e.message);
    }
    res.json({ ok: true, from: check.from });
  });
  a.get('/push/stats', (req, res) => {
    res.json(one('SELECT COUNT(*) AS devices, COUNT(DISTINCT user_id) AS people FROM push_subscriptions'));
  });

  // Fotos vom ICF-Youth-Team (ohne Challenge) – erscheinen in der Galerie und auf der Startseite
  a.post('/gallery', upload.fields([{ name: 'photos', maxCount: 10 }, { name: 'thumbs', maxCount: 10 }]), (req, res) => {
    const photos = req.files?.photos || [];
    const thumbs = req.files?.thumbs || [];
    try {
      if (!photos.length) throw bad('Bitte mindestens ein Bild auswählen');
      const caption = String(req.body?.caption || '').trim().slice(0, 120);
      tx(() => photos.forEach((f, i) => {
        run('INSERT INTO gallery_photos (user_id, file, thumb, caption, created_at) VALUES (?, ?, ?, ?, ?)',
          req.user.id, f.filename, thumbs[i]?.filename ?? null, caption, now());
      }));
      thumbs.slice(photos.length).forEach((f) => removeFile(f.filename));
      refresh('gallery');
      io.emit('photo:new', { official: true, groupName: 'ICF Youth', caption, count: photos.length, videos: photos.filter((f) => isVideoName(f.filename)).length, userId: req.user.id });
      res.json({ ok: true });
    } catch (e) { cleanupUploads(req); throw e; }
  });
  a.put('/gallery/:id', (req, res) => {
    run('UPDATE gallery_photos SET caption = ? WHERE id = ?', String(req.body?.caption || '').trim().slice(0, 120), int(req.params.id));
    refresh('gallery');
    res.json({ ok: true });
  });
  a.delete('/gallery/:id', (req, res) => {
    const p = one('SELECT id, file, thumb FROM gallery_photos WHERE id = ?', int(req.params.id));
    if (!p) throw new HttpError(404, 'Foto nicht gefunden');
    run('DELETE FROM gallery_photos WHERE id = ?', p.id);
    removeFile(p.file);
    removeFile(p.thumb);
    refresh('gallery');
    res.json({ ok: true });
  });

  // Einreichungen bewerten
  a.get('/submissions', (req, res) => {
    // Tasks mit Abstimmung bewerten die Smallgroups selbst → nicht in dieser Liste
    res.json(submissionsFor(req.query.pending === '1' ? 'c.vote = 0 AND s.points IS NULL' : 'c.vote = 0'));
  });
  // Punkte einer Einreichung setzen (null = zurücknehmen); s = { id, group_id, title, kind }
  const setPoints = (s, pts, note = '') => {
    const task = s.kind === 'task';
    run('UPDATE submissions SET points = ? WHERE id = ?', pts, s.id);
    run('DELETE FROM points WHERE ref = ?', `submission:${s.id}`);
    if (pts) {
      run(`INSERT INTO points (group_id, amount, reason, source, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        s.group_id, pts, `${task ? 'Task' : 'Challenge'}: ${s.title}${note}`, task ? 'bonus' : 'challenge', `submission:${s.id}`, now());
    }
  };
  // Die Smallgroup bekommt Bescheid (in der App und per Push)
  const notifyRated = (s, pts, note = '') => {
    const title = `${s.title}${note}`;
    io.to(`group:${s.group_id}`).emit('submission:rated', { title, points: pts, challengeId: s.challenge_id });
    sendPush({ title: s.kind === 'task' ? '✅ Euer Task ist bewertet' : '✅ Eure Challenge ist bewertet', body: `${title}: ${pts > 0 ? `+${pts}` : pts} Punkte`,
      url: `#/challenges/${s.challenge_id}`, tag: `rated-${s.id}` },
    { groupId: s.group_id }).catch((e) => console.error('Push fehlgeschlagen:', e.message));
  };
  a.post('/submissions/:id/points', (req, res) => {
    const s = one(`SELECT s.id, s.group_id, s.points, s.challenge_id, c.title, c.kind, c.vote FROM submissions s JOIN challenges c ON c.id = s.challenge_id WHERE s.id = ?`, int(req.params.id));
    if (!s) throw new HttpError(404, 'Einreichung nicht gefunden');
    if (s.vote) throw bad('Diese Videos bewerten die Smallgroups selbst – beende dafür die Abstimmung');
    const raw = req.body?.points;
    const pts = raw === null || raw === '' || raw === undefined ? null : Math.max(-10000, Math.min(10000, int(raw)));
    tx(() => setPoints(s, pts));
    refresh('points');
    refresh('submissions');
    if (s.points === null && pts !== null) notifyRated(s, pts); // nur bei der ersten Bewertung melden
    res.json({ ok: true });
  });
  // Abstimmung beenden: Rangliste nach Durchschnitt, Punkte vergeben, alle Smallgroups mit Video informieren
  const voteChallenge = (id) => {
    const c = one('SELECT id, title, kind, vote_closed_at FROM challenges WHERE id = ? AND vote = 1', int(id));
    if (!c) throw new HttpError(404, 'Task mit Abstimmung nicht gefunden');
    return c;
  };
  a.post('/challenges/:id/vote/close', (req, res) => {
    const c = voteChallenge(req.params.id);
    if (c.vote_closed_at) throw bad('Die Abstimmung ist schon beendet');
    const ranking = voteRanking(c.id);
    if (!ranking.some((x) => x.votes)) throw bad('Es hat noch keine Smallgroup ein Video bewertet');
    const sub = (x) => ({ id: x.id, group_id: x.groupId, challenge_id: c.id, title: c.title, kind: c.kind });
    const note = (x) => (x.place && x.place <= VOTE_PRIZES.length ? ` (${x.place}. Platz)` : '');
    tx(() => {
      run('UPDATE challenges SET vote_closed_at = ? WHERE id = ?', now(), c.id);
      ranking.forEach((x) => setPoints(sub(x), x.prize, note(x)));
    });
    ranking.forEach((x) => notifyRated(sub(x), x.prize, note(x)));
    ['points', 'submissions', 'challenges'].forEach(refresh);
    res.json({ ok: true, ranking: ranking.map(({ groupName, avg, votes, place, prize }) => ({ groupName, avg, votes, place, prize })) });
  });
  // Doch noch nicht fertig: Punkte zurücknehmen und weiter abstimmen lassen (die Noten bleiben)
  a.post('/challenges/:id/vote/open', (req, res) => {
    const c = voteChallenge(req.params.id);
    if (!c.vote_closed_at) throw bad('Die Abstimmung läuft schon');
    tx(() => {
      run('UPDATE challenges SET vote_closed_at = NULL WHERE id = ?', c.id);
      all('SELECT id, group_id FROM submissions WHERE challenge_id = ?', c.id).forEach((s) => setPoints({ ...s, title: c.title, kind: c.kind }, null));
    });
    ['points', 'submissions', 'challenges'].forEach(refresh);
    res.json({ ok: true });
  });

  // Punkte & Bonus
  a.get('/points', (req, res) => {
    res.json(all(`SELECT p.id, p.amount, p.reason, p.source, p.created_at AS createdAt, g.name AS groupName, g.id AS groupId
      FROM points p JOIN groups g ON g.id = p.group_id ORDER BY p.id DESC LIMIT 300`));
  });
  a.post('/points', (req, res) => {
    const b = req.body || {};
    const groupIds = (Array.isArray(b.groupIds) ? b.groupIds : [b.groupId]).map((x) => int(x, -1));
    const amount = int(b.amount);
    if (!amount) throw bad('Punkte angeben (darf auch negativ sein)');
    const reason = text(b.reason, { name: 'Grund', max: 120 });
    tx(() => groupIds.forEach((gid) => {
      if (!one('SELECT 1 FROM groups WHERE id = ?', gid)) throw bad('Smallgroup nicht gefunden');
      run(`INSERT INTO points (group_id, amount, reason, source, created_at) VALUES (?, ?, ?, 'bonus', ?)`, gid, amount, reason, now());
    }));
    refresh('points');
    res.json({ ok: true });
  });
  a.delete('/points/:id', (req, res) => {
    const p = one('SELECT id, source FROM points WHERE id = ?', int(req.params.id));
    if (!p) throw new HttpError(404, 'Eintrag nicht gefunden');
    if (p.source !== 'bonus') throw bad('Challenge- und Spielpunkte bitte dort ändern, wo sie vergeben wurden');
    run('DELETE FROM points WHERE id = ?', p.id);
    refresh('points');
    res.json({ ok: true });
  });
  a.post('/settings', (req, res) => {
    if ('leaderboardHidden' in (req.body || {})) setSetting('leaderboardHidden', !!req.body.leaderboardHidden);
    refresh('points');
    res.json({ ok: true });
  });

  // Smallgroups & Benutzer
  a.get('/groups', (req, res) => {
    const groups = leaderboard();
    const codes = Object.fromEntries(all('SELECT id, join_code FROM groups').map((g) => [g.id, g.join_code]));
    for (const g of groups) {
      g.code = codes[g.id];
      g.users = all('SELECT id, username AS email, display_name AS name, verified FROM users WHERE group_id = ? ORDER BY display_name', g.id);
    }
    const loose = all(`SELECT id, username AS email, display_name AS name, role, verified FROM users WHERE group_id IS NULL ORDER BY role, display_name`);
    res.json({ groups, loose, mailConfigured });
  });
  a.post('/groups', (req, res) => {
    const id = createGroup(req.body?.name);
    refresh('groups');
    res.json({ ok: true, id });
  });
  a.put('/groups/:id', (req, res) => {
    const name = text(req.body?.name, { name: 'Name', min: 2, max: 40 });
    if (one('SELECT 1 FROM groups WHERE name = ? AND id != ?', name, int(req.params.id))) throw bad('Name schon vergeben');
    run('UPDATE groups SET name = ? WHERE id = ?', name, int(req.params.id));
    refresh('groups');
    game.broadcast();
    res.json({ ok: true });
  });
  // Unpassendes Gruppenbild entfernen
  a.delete('/groups/:id/image', (req, res) => {
    const g = one('SELECT id, image FROM groups WHERE id = ?', int(req.params.id));
    if (!g) throw new HttpError(404, 'Smallgroup nicht gefunden');
    clearGroupImage('id = ?', g.id);
    refresh('groups');
    refresh('points');
    res.json({ ok: true });
  });
  a.delete('/groups/:id', (req, res) => {
    const id = int(req.params.id);
    const files = all('SELECT p.file, p.thumb FROM photos p JOIN submissions s ON s.id = p.submission_id WHERE s.group_id = ?', id);
    const gi = one('SELECT image, image_full FROM groups WHERE id = ?', id);
    removeFile(gi?.image);
    removeFile(gi?.image_full);
    io.in(`group:${id}`).socketsLeave(`group:${id}`);
    run('DELETE FROM groups WHERE id = ?', id);
    files.forEach((f) => { removeFile(f.file); removeFile(f.thumb); });
    refresh('groups');
    refresh('points');
    refresh('gallery');
    game.broadcast();
    res.json({ ok: true });
  });
  a.put('/users/:id', (req, res) => {
    const u = one("SELECT id, group_id FROM users WHERE id = ? AND role = 'user'", int(req.params.id));
    if (!u) throw new HttpError(404, 'Person nicht gefunden');
    const b = req.body || {};
    if ('groupId' in b) {
      const gid = b.groupId ? int(b.groupId) : null;
      if (gid && !one('SELECT 1 FROM groups WHERE id = ?', gid)) throw bad('Smallgroup nicht gefunden');
      run('UPDATE users SET group_id = ? WHERE id = ?', gid, u.id);
      moveSocketsToGroup(u.id, u.group_id, gid);
    }
    if (b.password) {
      run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password(b.password)), u.id);
      run('DELETE FROM sessions WHERE user_id = ?', u.id);
    }
    if (b.verified === true) run('UPDATE users SET verified = 1 WHERE id = ?', u.id);
    refresh('groups');
    game.broadcast();
    res.json({ ok: true });
  });
  a.delete('/users/:id', (req, res) => {
    const u = one("SELECT id FROM users WHERE id = ? AND role = 'user'", int(req.params.id));
    if (!u) throw new HttpError(404, 'Person nicht gefunden');
    io.in(`user:${u.id}`).disconnectSockets(true);
    run('DELETE FROM users WHERE id = ?', u.id);
    refresh('groups');
    game.broadcast();
    res.json({ ok: true });
  });

  // Spielsteuerung
  // Spiel eröffnen (mode: groups | solo = Open Lobby) – auf Wunsch mit Push an alle
  a.post('/game', async (req, res) => {
    const b = req.body || {};
    const g = game.create(b);
    let push = null;
    if (b.push === true || b.push === '1' || b.push === 'on') {
      const seats = g.maxPlayers ? ` Pro Smallgroup schreiben ${g.maxPlayers === 1 ? '1 Handy' : `${g.maxPlayers} Handys`} mit.` : '';
      push = await sendPush({
        title: `🔤 ${g.title} startet!`,
        body: g.solo ? 'Open Lobby: Jede Person spielt für sich. Tritt jetzt bei!'
          : `${g.rounds === 1 ? '1 Runde' : `${g.rounds} Runden`} – tritt jetzt mit deiner Smallgroup bei.${seats}`,
        url: '#/spiel',
        tag: 'game',
      }, { excludeUserId: req.user.id });
    }
    res.json({ ok: true, push });
  });
  a.post('/game/round', (req, res) => { game.startRound(); res.json({ ok: true }); });
  a.post('/game/stop', (req, res) => { game.forceStop(); res.json({ ok: true }); });
  a.post('/game/discard', (req, res) => { game.discardRound(); res.json({ ok: true }); });
  a.post('/game/score', (req, res) => { game.score(req.body?.points); res.json({ ok: true }); });
  a.post('/game/finish', (req, res) => { game.finish(); res.json({ ok: true }); });
  a.post('/game/kick/:groupId', (req, res) => { game.kick(int(req.params.groupId)); res.json({ ok: true }); });

  r.use('/admin', a);
  return r;
}
