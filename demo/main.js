// Browser-Demo der Jesus First Camp App (für GitHub Pages)
// Der echte Server-Code (server/*.js) läuft hier direkt im Browser:
//   SQLite → sql.js (WebAssembly), Express/Multer/fs → kleine Ersatzmodule in demo/shims.
// Alle Daten bleiben auf diesem Gerät (IndexedDB). Zwei Bot-Smallgroups spielen mit.
import { initStore, kvGet, kvSet, files, wipe, clearAll } from './store.js';
import { pickWord } from './words.js';
import { coverFiles } from '../public/cover.js';
import { artFiles } from './art.js';
import { CHALLENGE_PRESETS } from '../server/challenge-presets.js';

// Wird die Version erhöht, bekommen alle Demo-Geräte frische Beispieldaten
const SEED_VERSION = 9;

// Einstellungen wie in der .env – im Demo ohne Mails
globalThis.__DEMO_ENV = { DEMO: '1', EMAIL_VERIFICATION: 'off', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin', DATA_DIR: 'data' };

export const DEMO_LOGINS = {
  user: { email: 'lea@demo.ch', password: 'demo1234' },
  admin: { email: 'admin', password: 'admin' },
};

let M;            // geladene Server-Module
let engine;       // Spiel-Engine (server/game.js)
let router;       // API-Router (server/routes.js)
let io;           // Socket.IO-Ersatz
let client = null; // verbundener "Socket" der App

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

// ---------- Speichern ----------
let dirty = false;
let saveTimer = null;
globalThis.__demoMarkDirty = () => {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
};
function saveNow() {
  clearTimeout(saveTimer);
  if (!dirty || !globalThis.__DEMO_DB) return;
  dirty = false;
  const bytes = globalThis.__DEMO_DB.export();
  globalThis.__DEMO_DB.exec('PRAGMA foreign_keys = ON'); // export() setzt Pragmas zurück
  kvSet('db', bytes).catch((e) => console.error('Demo speichern', e));
}

// ---------- "Cookies" (Login-Session) ----------
const cookies = {
  get: (n) => localStorage.getItem(`jfc-demo-cookie:${n}`),
  set: (n, v) => localStorage.setItem(`jfc-demo-cookie:${n}`, v),
  delete: (n) => localStorage.removeItem(`jfc-demo-cookie:${n}`),
};
const cookieHeader = () => {
  const sid = cookies.get('jf_sid');
  return sid ? `jf_sid=${encodeURIComponent(sid)}` : '';
};
const sessionUser = () => M.auth.userFromCookieHeader(cookieHeader());

// Bild-Pfade (/uploads/…) → Blob-URLs aus dem Demo-Speicher
function rewrite(value) {
  if (typeof value === 'string') return value.startsWith('/uploads/') ? files.url(value.slice(9)) : value;
  if (Array.isArray(value)) return value.map(rewrite);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v)]));
  return value;
}

// ---------- API (statt fetch) ----------
export async function api(method, url, body, { asUserId } = {}) {
  const u = new URL(url, location.href);
  const req = {
    method,
    path: u.pathname.replace(/^.*\/api(?=\/)/, ''),
    query: Object.fromEntries(u.searchParams),
    params: {},
    headers: { cookie: cookieHeader() },
    ip: 'demo',
    protocol: location.protocol.replace(':', ''),
    secure: true,
    get: (h) => (String(h).toLowerCase() === 'host' ? location.host : undefined),
    body: body instanceof FormData ? body : body === undefined ? {} : JSON.parse(JSON.stringify(body)),
    rawBody: body,
  };
  let status = 200;
  let payload = null;
  const res = {
    status(code) { status = code; return res; },
    json(obj) { payload = obj; return res; },
    cookie(name, value) { cookies.set(name, value); },
    clearCookie(name) { cookies.delete(name); },
  };
  await sleep(rand(40, 120)); // fühlt sich an wie ein echter Server
  try {
    req.user = asUserId ? M.auth.loadUser(asUserId) : M.auth.userFromCookieHeader(req.headers.cookie);
    const handled = await router.handle(req, res, req.path);
    if (!handled) { status = 404; payload = { error: 'Nicht gefunden' }; }
  } catch (err) {
    status = err.name === 'MulterError' ? 400 : err.status || 500;
    if (status >= 500) console.error(err);
    payload = { error: status >= 500 ? `Fehler im Demo: ${err.message}` : err.message, code: err.code };
  }
  rememberParticipant();
  syncSocketUser();
  if (status >= 400) throw Object.assign(new Error(payload.error), { code: payload.code, status });
  return rewrite(payload ?? { ok: true });
}

// ---------- Socket.IO-Ersatz ----------
function clientRooms() {
  const u = client?.connected ? sessionUser() : null;
  if (!u) return new Set();
  return new Set([`user:${u.id}`, ...(u.group_id ? [`group:${u.group_id}`] : []), ...(u.role === 'admin' ? ['admins'] : [])]);
}
function deliver(event, data) {
  const c = client;
  if (!c?.connected) return;
  const payload = rewrite(JSON.parse(JSON.stringify(data ?? null)));
  setTimeout(() => (c.listeners.get(event) || []).forEach((cb) => cb(payload)), 15);
}
function createIo() {
  const serverSocket = { data: { userId: null }, emit: (ev, d) => deliver(ev, d) };
  return {
    emit: deliver,
    to: (room) => ({ emit: (ev, d) => { if (clientRooms().has(room)) deliver(ev, d); } }),
    in: () => ({ socketsLeave() {}, socketsJoin() {}, disconnectSockets() {} }),
    sockets: { sockets: new Map([['demo', serverSocket]]) },
    serverSocket,
  };
}
function syncSocketUser() {
  io.serverSocket.data.userId = client?.connected ? sessionUser()?.id ?? null : null;
}

export function socket() {
  client?.disconnect();
  const c = {
    connected: false,
    listeners: new Map(),
    on(ev, cb) { if (!c.listeners.has(ev)) c.listeners.set(ev, []); c.listeners.get(ev).push(cb); return c; },
    emit(ev, payload, ack) {
      if (typeof payload === 'function') { ack = payload; payload = undefined; }
      setTimeout(() => handleClientEvent(ev, payload, ack), rand(20, 60));
    },
    disconnect() { c.connected = false; c.listeners.clear(); if (client === c) client = null; syncSocketUser(); },
  };
  client = c;
  setTimeout(() => {
    if (client !== c) return;
    c.connected = true;
    syncSocketUser();
    (c.listeners.get('connect') || []).forEach((cb) => cb());
    const u = sessionUser();
    if (u) deliver('game:state', engine.stateForUser(u));
  }, 30);
  return c;
}

function handleClientEvent(ev, payload, ack) {
  const u = sessionUser();
  const reply = (r) => typeof ack === 'function' && ack(rewrite(r));
  try {
    if (!u) throw new Error('Bitte neu einloggen');
    if (ev === 'game:answer') engine.saveAnswer(u, payload || {});
    else if (ev === 'game:stop') engine.stop(u, payload || {});
    else if (ev === 'game:sync') return reply(engine.stateForUser(u));
    reply({ ok: true });
  } catch (e) {
    reply({ error: e.message });
  }
}

// ---------- Demo-Steuerung ----------
const adminId = () => M.db.one("SELECT id FROM users WHERE role = 'admin' LIMIT 1").id;
function rememberParticipant() {
  const u = sessionUser();
  if (u && u.role === 'user') localStorage.setItem('jfc-demo-last-user', String(u.id));
}

// Zwischen Admin- und Teilnehmer-Ansicht wechseln (ohne Passwort)
export function switchTo(role) {
  let id;
  if (role === 'admin') id = adminId();
  else {
    const last = Number(localStorage.getItem('jfc-demo-last-user'));
    id = (last && M.db.one("SELECT id FROM users WHERE id = ? AND role = 'user'", last)?.id)
      || M.db.one('SELECT id FROM users WHERE username = ?', DEMO_LOGINS.user.email)?.id;
  }
  if (!id) throw new Error('Kein Konto gefunden');
  M.auth.createSession({ secure: true }, { cookie: (n, v) => cookies.set(n, v) }, id);
  syncSocketUser();
}

// Admin-Aktionen aus der Teilnehmer-Ansicht (damit man das Spiel allein testen kann)
export const adminApi = (method, url, body) => api(method, url, body, { asUserId: adminId() });

export function autoScore() {
  const state = engine.stateForUser(M.auth.loadUser(adminId()));
  if (!state.reveal) throw new Error('Gerade gibt es nichts auszuwerten');
  engine.score(Object.fromEntries(state.reveal.map((r) => [r.groupId, r.answers.map((a) => a.suggested)])));
}

export async function reset() {
  saveNow();
  clearInterval(botTimer);
  Object.keys(localStorage).filter((k) => k.startsWith('jfc-demo')).forEach((k) => localStorage.removeItem(k));
  await wipe();
  location.reload();
}

// ---------- Bots: zwei Smallgroups spielen Stadt Land Youth mit ----------
const plans = new Map();
let botTimer = null;
const botGroups = () => M.db.all(`SELECT g.id AS groupId, MIN(u.id) AS userId FROM users u JOIN groups g ON g.id = u.group_id
  WHERE u.username LIKE '%@bot.demo' GROUP BY g.id ORDER BY g.id`);

// Open Lobby: jeder Bot spielt für sich
const botUsers = () => M.db.all("SELECT id AS userId, group_id AS groupId FROM users WHERE username LIKE '%@bot.demo' ORDER BY id");
const botsOf = (g) => (g.mode === 'solo' ? botUsers() : botGroups());
const botJoined = (g, b) => (g.mode === 'solo'
  ? M.db.one('SELECT 1 FROM game_solo WHERE game_id = ? AND user_id = ?', g.id, b.userId)
  : M.db.one('SELECT 1 FROM game_groups WHERE game_id = ? AND group_id = ?', g.id, b.groupId));

function makePlan(g, round, categories) {
  return botsOf(g).map((b, n) => {
    const strong = n === 0; // der erste Bot ist schnell und drückt STOPP
    const skill = strong ? 0.97 : 0.6;
    const answers = categories.map((c) => (Math.random() < skill ? pickWord(c, round.letter) : null));
    let t = rand(2500, 5000);
    const steps = answers.map((value, idx) => ({ idx, value })).filter((s) => s.value).sort(() => Math.random() - 0.5)
      .map((s) => { t += strong ? rand(2500, 5500) : rand(4000, 8500); return { ...s, at: t, done: false }; });
    const complete = answers.every(Boolean);
    return { ...b, answers, steps, stopAt: strong && complete ? Math.max(t + rand(3000, 6000), 35000) : null };
  });
}

function botTick() {
  try {
    const g = M.db.one("SELECT * FROM games WHERE status = 'active' ORDER BY id DESC LIMIT 1");
    if (!g) return;
    for (const b of botsOf(g)) {
      if (Date.now() - g.created_at > 1500 && !botJoined(g, b)) {
        engine.join(M.auth.loadUser(b.userId));
      }
    }
    const r = M.db.one('SELECT * FROM rounds WHERE game_id = ? ORDER BY no DESC LIMIT 1', g.id);
    if (!r) return;
    const playing = r.phase === 'playing' || (r.phase === 'countdown' && Date.now() >= r.play_at);
    if (!playing) return;
    if (!plans.has(r.id)) plans.set(r.id, makePlan(g, r, JSON.parse(g.categories)));
    const elapsed = Date.now() - r.play_at;
    for (const p of plans.get(r.id)) {
      if (!botJoined(g, p)) continue;
      const bot = M.auth.loadUser(p.userId);
      for (const s of p.steps) {
        if (s.done || s.at > elapsed) continue;
        s.done = true;
        engine.saveAnswer(bot, { roundId: r.id, idx: s.idx, value: s.value });
      }
      if (p.stopAt && elapsed >= p.stopAt) {
        p.stopAt = null;
        engine.stop(bot, { roundId: r.id, answers: p.answers });
        return;
      }
    }
  } catch (e) {
    if (!/vorbei|Countdown/.test(e.message)) console.warn('Bot:', e.message);
  }
}

// ---------- Beispieldaten ----------
// Generiertes Bild (demo/art.js) im Demo-Speicher ablegen
const fileId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
async function storeArt(scene, seed, label) {
  const art = await artFiles(scene, seed, label);
  const file = `${fileId()}.jpg`;
  const thumb = `${fileId()}.jpg`;
  files.put(file, art.image);
  files.put(thumb, art.thumb);
  return { file, thumb };
}

async function seed() {
  const { run } = M.db;
  const { hashPassword } = M.auth;
  const now = Date.now();
  const H = 3_600_000;
  const secret = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  try { await document.fonts.load('italic 900 40px Archivo'); } catch {}

  const group = (name, code) => run('INSERT INTO groups (name, join_code, created_at) VALUES (?, ?, ?)', name, code, now - 30 * H).id;
  const user = (email, name, gid, pw) => run(`INSERT INTO users (username, display_name, password_hash, group_id, verified, created_at)
    VALUES (?, ?, ?, ?, 1, ?)`, email, name, hashPassword(pw), gid, now - 29 * H).id;
  const g1 = group('Löwen von Juda', 'LWJDA');
  const g2 = group('Davids Crew', 'DVDCR');
  const g3 = group('Salz & Licht', 'SLZLC');
  const lea = user(DEMO_LOGINS.user.email, 'Lea M.', g1, DEMO_LOGINS.user.password);
  user('jonas@demo.ch', 'Jonas K.', g1, secret());
  const noah = user('noah@bot.demo', 'Noah B. 🤖', g2, secret());
  const mia = user('mia@bot.demo', 'Mia S. 🤖', g2, secret());
  const elia = user('elia@bot.demo', 'Elia K. 🤖', g3, secret());
  const sara = user('sara@bot.demo', 'Sara W. 🤖', g3, secret());
  run('UPDATE groups SET created_by = ? WHERE id = ?', lea, g1);
  run('UPDATE groups SET created_by = ? WHERE id = ?', noah, g2);
  run('UPDATE groups SET created_by = ? WHERE id = ?', elia, g3);

  // Die festen Camp-Challenges (server/challenge-presets.js) – im Demo direkt sichtbar
  const challenge = async (n, { title, description, points, variant, kind = 'challenge', groupPhoto, vote, questions = [] }, deadline, plannedAt = null) => {
    // Titelbild im JFC-Stil – derselbe Generator wie im Admin-Formular
    const cover = await coverFiles(title, variant, kind);
    const file = `${fileId()}.jpg`;
    const thumb = `${fileId()}.jpg`;
    files.put(file, cover.image);
    files.put(thumb, cover.thumb);
    // plannedAt: Entwurf, der automatisch freigeschaltet wird (zeigt das geplante Freischalten im Admin-Bereich)
    return run(`INSERT INTO challenges (title, description, points, deadline, published, kind, group_photo, questions,
      vote, publish_at, publish_announce, publish_push, image, thumb, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`, title, description, points, deadline, plannedAt ? 0 : 1, kind, groupPhoto ? 1 : 0,
    JSON.stringify(questions), vote ? 1 : 0, plannedAt, file, thumb, now - (12 + n) * H).id;
  };
  // Deadlines nach Slug (alles andere ohne Deadline)
  const deadlineOf = { 'camp-news': now + 30 * H, 'no-talent-talent-show': now + 2 * 24 * H, 'black-stories-quiz': now + 10 * H,
    'wer-bin-ich-quiz': now + 34 * H, 'rainbow-hunt': now + 20 * H };
  const plannedOf = { 'task-countdown-2027': now + 26 * H };
  const ids = {};
  for (const [n, p] of CHALLENGE_PRESETS.entries()) ids[p.slug] = await challenge(n, p, deadlineOf[p.slug] ?? null, plannedOf[p.slug] ?? null);
  const preset = (slug) => ({ id: ids[slug], title: CHALLENGE_PRESETS.find((p) => p.slug === slug).title });

  // Ankündigungen: eine neue Challenge + das Quick-Event "Ping Pong Battle"
  const admin = M.db.one("SELECT id FROM users WHERE role = 'admin'").id;
  run(`INSERT INTO announcements (title, body, kind, link, pushed, created_by, created_at) VALUES (?, ?, 'challenge', ?, 1, ?, ?)`,
    'Neue Challenge: Rainbow Hunt', 'Findet sieben Gegenstände in den Farben des Regenbogens und legt sie in der richtigen Reihenfolge nebeneinander.',
    `#/challenges/${ids['rainbow-hunt']}`, admin, now - 3 * H);
  const battle = new Date(now + 90 * 60_000);
  battle.setMinutes(Math.ceil(battle.getMinutes() / 15) * 15, 0, 0);
  run(`INSERT INTO announcements (title, body, kind, event_at, location, pushed, created_by, created_at) VALUES (?, ?, 'event', ?, ?, 1, ?, ?)`,
    'Ping Pong Battle gegen ICF München 🏓',
    'Spontanes Turnier: Wir fordern die Crew vom ICF München heraus! Jede Smallgroup schickt 2 Leute an den Tisch. Zuschauen und Anfeuern ausdrücklich erwünscht – für Siege gibt es Bonuspunkte.',
    battle.getTime(), 'Foyer The Hall', admin, now - 10 * 60_000);

  // Einreichungen der Bot-Smallgroups mit generierten Bildern passend zur Challenge
  const submit = async (cid, title, scene, gid, uid, groupName, count, points, comment, { task = false, groupPhoto = false, answers = [] } = {}) => {
    const sid = run('INSERT INTO submissions (challenge_id, group_id, comment, points, answers, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      cid, gid, comment, points, JSON.stringify(answers), now - 2 * H).id;
    for (let i = 0; i < count; i++) {
      const img = await storeArt(scene, gid * 10 + cid + i, groupName.toUpperCase());
      run('INSERT INTO photos (submission_id, user_id, file, thumb, created_at) VALUES (?, ?, ?, ?, ?)', sid, uid, img.file, img.thumb, now - 2 * H + i);
      // Start-Challenge: Foto wird Profilbild der Smallgroup (Kopie, wie auf dem Server)
      if (groupPhoto && i === 0) {
        const copy = `${fileId()}.jpg`;
        const full = `${fileId()}.jpg`;
        files.put(copy, files.map.get(img.thumb));
        files.put(full, files.map.get(img.file));
        run('UPDATE groups SET image = ?, image_full = ?, image_src = ? WHERE id = ?', copy, full, img.file, gid);
      }
    }
    if (points !== null) {
      run(`INSERT INTO points (group_id, amount, reason, source, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        gid, points, `${task ? 'Task' : 'Challenge'}: ${title}`, task ? 'bonus' : 'challenge', `submission:${sid}`, now - H);
    }
  };
  // Start-Challenge: zwei Bot-Smallgroups haben schon ein Gruppenbild (Lea's Smallgroup noch nicht → Hinweis auf der Startseite)
  const start = preset('start-jfc-gruppenbild');
  await submit(start.id, start.title, 'jfcgroup', g2, noah, 'Davids Crew', 1, 50, 'JFC aus Schildern 🙌', { groupPhoto: true });
  await submit(start.id, start.title, 'jfcgroup', g3, elia, 'Salz & Licht', 1, null, 'Unser JFC-Gruppenbild', { groupPhoto: true });
  // Task: Worship-Flashmob von Davids Crew (bewertet → Bonuspunkte)
  const flash = preset('task-worship-flashmob');
  await submit(flash.id, flash.title, 'flashmob', g2, mia, 'Davids Crew', 1, 100, 'Über 40 Leute im Foyer 🎶', { task: true });
  const news = preset('camp-news');
  const rainbow = preset('rainbow-hunt');
  const black = preset('black-stories-quiz');
  const who = preset('wer-bin-ich-quiz');
  await submit(news.id, news.title, 'news', g2, noah, 'Davids Crew', 1, 90, 'Unsere Sendung mit Wetterbericht aus dem Foyer 🎤');
  await submit(rainbow.id, rainbow.title, 'rainbow', g2, mia, 'Davids Crew', 1, 70, 'Alle sieben gefunden 🌈');
  await submit(rainbow.id, rainbow.title, 'rainbow', g3, elia, 'Salz & Licht', 1, null, 'Indigo war am schwierigsten 😅');
  // Antwortfelder: Salz & Licht wartet auf die Bewertung (Admin sieht den Abgleich mit der Lösung), Davids Crew ist bewertet
  await submit(black.id, black.title, null, g3, sara, 'Salz & Licht', 0, null, '',
    { answers: ['Usa wollte die Bundeslade festhalten', 'Belsazar – die Schrift an der Wand', 'Die Frau von Noah?'] });
  await submit(who.id, who.title, null, g2, noah, 'Davids Crew', 0, 50, '', { answers: ['Josef', 'David', 'Jonas', 'Esther', 'Samson'] });

  // Task «Bibel-TikTok»: zwei Videos sind da und bewerten sich gegenseitig, Leas Smallgroup hat noch nicht bewertet
  const clip = async (name, gid, uid) => {
    const [video, poster] = await Promise.all(['mp4', 'jpg'].map((ext) => fetch(`demo-videos/${name}.${ext}`).then((r) => {
      if (!r.ok) throw new Error(`${name}.${ext}: ${r.status}`);
      return r.blob();
    })));
    const [file, thumb] = [`${fileId()}.mp4`, `${fileId()}.jpg`];
    files.put(file, video);
    files.put(thumb, poster);
    const sid = run('INSERT INTO submissions (challenge_id, group_id, updated_at) VALUES (?, ?, ?)', ids['task-bibel-tiktok'], gid, now - H).id;
    run('INSERT INTO photos (submission_id, user_id, file, thumb, created_at) VALUES (?, ?, ?, ?, ?)', sid, uid, file, thumb, now - H);
    return sid;
  };
  try {
    const david = await clip('david', g2, mia);
    const noahs = await clip('noah', g3, elia);
    const vote = (sid, gid, uid, score) => run('INSERT INTO votes (submission_id, group_id, score, user_id, updated_at) VALUES (?, ?, ?, ?, ?)', sid, gid, score, uid, now - H / 2);
    vote(david, g3, sara, 9);
    vote(noahs, g2, noah, 8);
  } catch (e) { console.warn('Beispiel-Videos fehlen:', e.message); }

  // Fotos vom ICF-Youth-Team (in der Galerie mit Namen "ICF Youth")
  const official = [
    ['smallgroup', 'Smallgroup-Time am Morgen ☕', 20 * H],
    ['opening', 'Camp-Opening in The Hall 🎉', 6 * H],
    ['worship', 'Worship Night – was für ein Abend! 🔥', 1 * H],
  ];
  for (const [i, [scene, caption, ago]] of official.entries()) {
    const img = await storeArt(scene, 100 + i);
    run('INSERT INTO gallery_photos (user_id, official, file, thumb, caption, created_at) VALUES (?, 1, ?, ?, ?, ?)', admin, img.file, img.thumb, caption, now - ago);
  }

  // Schnappschüsse von Teilnehmenden (ohne Challenge)
  const snapshots = [
    ['selfie', 'Unsere Zimmer-Crew 😄', sara, g3, 'SALZ & LICHT', 4 * H],
    ['flashmob', 'Spontan-Worship im Foyer 🎶', mia, g2, 'DAVIDS CREW', 2.5 * H],
    ['fireworks', 'Happy New Year! 🎆', mia, g2, 'DAVIDS CREW', 0.4 * H],
  ];
  for (const [i, [scene, caption, uid, gid, label, ago]] of snapshots.entries()) {
    const img = await storeArt(scene, 200 + i, label);
    run('INSERT INTO gallery_photos (user_id, group_id, official, file, thumb, caption, created_at) VALUES (?, ?, 0, ?, ?, ?, ?)',
      uid, gid, img.file, img.thumb, caption, now - ago);
  }
  run(`INSERT INTO points (group_id, amount, reason, source, created_at) VALUES (?, 20, 'Zusatz-Challenge: Pünktlich beim Morgenprogramm', 'bonus', ?)`, g3, now - 3 * H);
  run(`INSERT INTO points (group_id, amount, reason, source, created_at) VALUES (?, 10, 'Bei der Abendaktion dabei', 'bonus', ?)`, g1, now - 3 * H);
}

// ---------- Start ----------
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`${src} konnte nicht geladen werden`));
    document.head.append(s);
  });
}

export async function init() {
  await initStore();
  await loadScript('sql-wasm.js');
  globalThis.__SQL = await globalThis.initSqlJs({ locateFile: (f) => f });
  if ((await kvGet('seedVersion')) !== SEED_VERSION) {
    // Alte Demo-Daten (z.B. mit den früheren bunten Platzhalter-Bildern) verwerfen
    await clearAll();
    Object.keys(localStorage).filter((k) => k.startsWith('jfc-demo')).forEach((k) => localStorage.removeItem(k));
  }
  globalThis.__DEMO_DB_BYTES = await kvGet('db');
  await files.loadAll();
  // Server-Module erst jetzt laden (sie öffnen beim Import die Datenbank)
  const [db, auth, game, routes] = await Promise.all([
    import('../server/db.js'), import('../server/auth.js'), import('../server/game.js'), import('../server/routes.js'),
  ]);
  M = { db, auth, game, routes };
  auth.ensureAdmin();
  io = createIo();
  engine = game.createGame(io);
  router = routes.apiRouter({ io, game: engine });
  if (!db.one('SELECT 1 FROM groups LIMIT 1')) await seed();
  await kvSet('seedVersion', SEED_VERSION);
  engine.resume();
  saveNow();
  botTimer = setInterval(botTick, 1000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
  window.addEventListener('pagehide', saveNow);
}
