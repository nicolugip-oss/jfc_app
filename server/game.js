// "Stadt Land Youth" – Live-Spiel für alle gleichzeitig, in zwei Spielarten:
// Smallgroups gegeneinander (Punkte zählen in der Rangliste) oder Open Lobby (jede Person für sich, ohne Rangliste).
// Der Server ist die einzige Wahrheit: Er wählt den Buchstaben, startet den
// Countdown, nimmt Antworten an und stoppt die Runde für alle.
import { one, all, run, tx } from './db.js';
import { loadUser, HttpError } from './auth.js';

export const ROLL_MS = 2500;      // Buchstabe "würfelt" sich aus
export const COUNTDOWN_MS = 5000; // danach 5 … 4 … 3 … 2 … 1
const GRACE_MS = 1500;            // letzte Tipper nach STOPP noch speichern
export const DEFAULT_CATEGORIES = [
  'Ort in der Bibel', 'Land', 'Fluss', 'Biblische Person', 'Worship-Song', 'Essen', 'Tier', 'Promi',
];
export const DEFAULT_LETTERS = 'ABCDEFGHIJKLMNOPRSTUVWZ';
// Punkte pro Kategorie – bewusst klein, damit das Spiel neben den Challenges nicht alles entscheidet
export const SCORING = { only: 5, unique: 2, dup: 1 };
export const MAX_ROUNDS = 3;
export const DEFAULT_ROUNDS = 2;
export const MAX_SOLO_ROUNDS = 20; // Open Lobby: auch mehr Runden oder unbegrenzt (0), die Punkte zählen ja nirgends sonst

// Wer gegeneinander spielt («Seite»): eine Smallgroup oder in der Open Lobby eine Person
const MODES = {
  groups: { members: 'game_groups', answers: 'answers', key: 'group_id', table: 'groups', label: 'name', stopper: 'stopped_by' },
  solo: { members: 'game_solo', answers: 'solo_answers', key: 'user_id', table: 'users', label: 'display_name', stopper: 'stopped_user' },
};
const isSolo = (g) => g?.mode === 'solo';
const modeOf = (g) => (isSolo(g) ? MODES.solo : MODES.groups);
const sideOf = (g, user) => (isSolo(g) ? user.id : user.group_id);

const bad = (m) => new HttpError(400, m);

export function normalize(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
}

// Nur der Anfangsbuchstabe («B», «B.», «B B») ist keine Antwort
export function onlyLetter(value) {
  const n = normalize(value);
  return !!n && n.split(' ').every((w) => w.length === 1);
}

// 5 = als einzige Seite eine Antwort in dieser Kategorie, 2 = Wort hat sonst niemand,
// 1 = mindestens eine andere Seite hat dasselbe Wort, 0 = leer/falscher Buchstabe/nur der Anfangsbuchstabe
export function suggestPoints(letter, categoryCount, sideIds, answers) {
  const L = normalize(letter);
  const out = {};
  for (const id of sideIds) out[id] = Array(categoryCount).fill(0);
  for (let i = 0; i < categoryCount; i++) {
    const words = new Map(); // Seite → gültiges Wort
    const count = new Map(); // Wort → wie oft
    for (const id of sideIds) {
      const n = normalize(answers[id]?.[i]);
      if (!n.startsWith(L) || !n || onlyLetter(n)) continue;
      words.set(id, n);
      count.set(n, (count.get(n) || 0) + 1);
    }
    for (const [id, n] of words) out[id][i] = words.size === 1 ? SCORING.only : count.get(n) > 1 ? SCORING.dup : SCORING.unique;
  }
  return out;
}

export function createGame(io) {
  let timer = null;
  let pendingBroadcast = null;
  const now = () => Date.now();

  const activeGame = () => one("SELECT * FROM games WHERE status = 'active' ORDER BY id DESC LIMIT 1");
  const lastRound = (gameId) => one('SELECT * FROM rounds WHERE game_id = ? ORDER BY no DESC LIMIT 1', gameId);
  const effectivePhase = (r) => (r.phase === 'countdown' && now() >= r.play_at ? 'playing' : r.phase);
  const isJoined = (g, user) => {
    const m = modeOf(g);
    const id = sideOf(g, user);
    return !!id && !!one(`SELECT 1 FROM ${m.members} WHERE game_id = ? AND ${m.key} = ?`, g.id, id);
  };
  const sidesOf = (g) => {
    const m = modeOf(g);
    return all(`SELECT t.id, t.${m.label} AS name FROM ${m.members} x JOIN ${m.table} t ON t.id = x.${m.key}
                WHERE x.game_id = ? ORDER BY x.joined_at, t.id`, g.id);
  };
  const totalsOf = (g) => {
    const m = modeOf(g);
    return Object.fromEntries(all(`SELECT a.${m.key} AS id, SUM(a.points) AS total FROM ${m.answers} a JOIN rounds r ON r.id = a.round_id
      WHERE r.game_id = ? AND r.phase = 'scored' GROUP BY a.${m.key}`, g.id).map((t) => [t.id, t.total || 0]));
  };

  // ---------- Zustand, der an die Handys geschickt wird ----------
  // Regeln für die Startseite: Punkte und Runden (ohne laufendes Spiel: wie beim letzten Spiel)
  function rules(g) {
    const last = g || one('SELECT rounds, categories, mode FROM games ORDER BY id DESC LIMIT 1');
    let cats = DEFAULT_CATEGORIES.length;
    try { if (last) cats = JSON.parse(last.categories).length; } catch { /* Standard */ }
    const solo = isSolo(last);
    return { scoring: SCORING, rounds: g || solo ? last.rounds || 0 : last?.rounds || DEFAULT_ROUNDS, categories: cats, solo };
  }

  // Open Lobby zählt nicht in der Rangliste → den Endstand nach dem Spiel weiter zeigen (bis zum nächsten Spiel)
  function lastResult() {
    const g = one('SELECT * FROM games ORDER BY id DESC LIMIT 1');
    if (!isSolo(g) || !one("SELECT 1 FROM rounds WHERE game_id = ? AND phase = 'scored'", g.id)) return null;
    const totals = totalsOf(g);
    return {
      title: g.title,
      rounds: one("SELECT COUNT(*) AS n FROM rounds WHERE game_id = ? AND phase = 'scored'", g.id).n,
      ranking: sidesOf(g).map((x) => ({ ...x, total: totals[x.id] || 0 })).sort((a, b) => b.total - a.total),
    };
  }

  function baseState() {
    const g = activeGame();
    if (!g) return { game: null, rules: rules(null), last: lastResult() };
    const m = modeOf(g);
    const categories = JSON.parse(g.categories);
    const groups = sidesOf(g); // in der Open Lobby: die Personen
    // Wer pro Smallgroup mitschreibt (Plätze)
    const players = {};
    for (const p of all(`SELECT gp.group_id, u.id, u.display_name AS name FROM game_players gp JOIN users u ON u.id = gp.user_id
                         WHERE gp.game_id = ? ORDER BY gp.joined_at`, g.id)) {
      (players[p.group_id] ||= []).push({ id: p.id, name: p.name });
    }
    groups.forEach((gr) => { gr.players = players[gr.id]?.length || 0; });
    const totals = totalsOf(g);
    const usedLetters = all('SELECT letter FROM rounds WHERE game_id = ? ORDER BY no', g.id).map((r) => r.letter);
    const r = lastRound(g.id);
    const state = {
      game: { id: g.id, title: g.title, categories, timeLimit: g.time_limit, maxPlayers: g.max_players, rounds: g.rounds || 0, solo: isSolo(g) },
      rules: rules(g), groups, totals, usedLetters, round: null, progress: null, reveal: null, _answers: {}, _players: players,
    };
    if (!r) return state;

    const phase = effectivePhase(r);
    const stopper = sideName(g, r[m.stopper]);
    state.round = {
      id: r.id, no: r.no, letter: r.letter, phase,
      playAt: r.play_at, endsAt: r.ends_at, stoppedAt: r.stopped_at,
      stoppedBy: stopper, stoppedById: r[m.stopper],
    };
    const answers = {};
    const stored = {};
    for (const a of all(`SELECT ${m.key} AS id, idx, value, points FROM ${m.answers} WHERE round_id = ?`, r.id)) {
      (answers[a.id] ||= Array(categories.length).fill(''))[a.idx] = a.value;
      (stored[a.id] ||= Array(categories.length).fill(null))[a.idx] = a.points;
    }
    state._answers = answers;

    if (phase === 'stopped' || phase === 'scored') {
      const ids = groups.map((x) => x.id);
      const suggested = suggestPoints(r.letter, categories.length, ids, answers);
      state.reveal = groups.map((gr) => ({
        groupId: gr.id,
        name: gr.name,
        answers: categories.map((_, i) => ({
          value: answers[gr.id]?.[i] || '',
          suggested: suggested[gr.id][i],
          zero: onlyLetter(answers[gr.id]?.[i]), // steht sofort auf 0, nicht erst nach der Auswertung
          points: phase === 'scored' ? (stored[gr.id]?.[i] ?? 0) : null,
        })),
      }));
    } else {
      state.progress = groups.map((gr) => ({
        groupId: gr.id,
        filled: (answers[gr.id] || []).filter((v) => v && v.trim()).length,
      }));
    }
    return state;
  }

  const sideName = (g, id) => {
    const m = modeOf(g);
    return (id && one(`SELECT ${m.label} AS name FROM ${m.table} WHERE id = ?`, id)?.name) || null;
  };

  function stateFor(user, base) {
    const { _answers, _players, ...s } = base;
    const solo = !!s.game?.solo;
    s.serverNow = now();
    s.isAdmin = user.role === 'admin';
    s.myGroupId = solo ? user.id : user.group_id; // meine Seite: Smallgroup oder (Open Lobby) ich selbst
    s.joined = !!(s.game && s.groups.some((g) => g.id === s.myGroupId));
    if (s.game) {
      // Plätze in der eigenen Smallgroup: wer schreibt mit, darf ich, ist noch etwas frei?
      const max = s.game.maxPlayers;
      s.myPlayers = _players?.[user.group_id] || [];
      s.mySeat = s.myPlayers.some((p) => p.id === user.id);
      s.seatsFree = max ? Math.max(0, max - s.myPlayers.length) : null;
      s.canWrite = s.joined && (solo || (!s.isAdmin && (!max || s.mySeat))); // in der Open Lobby darf auch der Admin mitspielen
    }
    if (s.game && s.round) {
      s.myAnswers = s.game.categories.map((_, i) => _answers?.[s.myGroupId]?.[i] || '');
    }
    if (s.reveal && !s.isAdmin) s.reveal = s.reveal.map((row) => ({ ...row, answers: row.answers.map(({ suggested, ...a }) => a) }));
    return s;
  }

  function broadcast() {
    clearTimeout(pendingBroadcast);
    pendingBroadcast = null;
    const base = baseState();
    for (const [, sock] of io.sockets.sockets) {
      const u = loadUser(sock.data.userId);
      if (u) sock.emit('game:state', stateFor(u, base));
    }
  }
  // Für Tipp-Fortschritt: höchstens 1× pro Sekunde an alle senden
  function broadcastSoon() {
    if (!pendingBroadcast) pendingBroadcast = setTimeout(broadcast, 1000);
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    const g = activeGame();
    const r = g && lastRound(g.id);
    if (!r) return;
    if (r.phase === 'countdown') {
      timer = setTimeout(() => {
        run("UPDATE rounds SET phase = 'playing' WHERE id = ? AND phase = 'countdown'", r.id);
        broadcast();
        schedule();
      }, Math.max(0, r.play_at - now()));
    } else if (r.phase === 'playing' && r.ends_at) {
      timer = setTimeout(() => stopRound(r.id, null), Math.max(0, r.ends_at - now()));
    }
  }

  function stopRound(roundId, side) {
    const g = one('SELECT g.* FROM games g JOIN rounds r ON r.game_id = g.id WHERE r.id = ?', roundId);
    const res = run(`UPDATE rounds SET phase = 'stopped', stopped_at = ?, ${modeOf(g).stopper} = ?
                     WHERE id = ? AND phase IN ('countdown', 'playing')`, now(), side, roundId);
    if (!res.changes) return;
    clearTimeout(timer);
    io.emit('game:stopped', { roundId, by: sideName(g, side) });
    broadcast();
  }

  function saveAnswerRow(g, roundId, side, idx, value) {
    const m = modeOf(g);
    run(`INSERT INTO ${m.answers} (round_id, ${m.key}, idx, value) VALUES (?, ?, ?, ?)
         ON CONFLICT(round_id, ${m.key}, idx) DO UPDATE SET value = excluded.value`,
    roundId, side, idx, value);
  }

  function playableRound(user, roundId, { allowGrace = false } = {}) {
    const g = activeGame();
    if (!g) throw bad('Es läuft gerade kein Spiel');
    const r = lastRound(g.id);
    if (!r || r.id !== roundId) throw bad('Diese Runde ist vorbei');
    if (!isJoined(g, user)) throw bad(isSolo(g) ? 'Du bist dem Spiel nicht beigetreten' : 'Deine Smallgroup ist dem Spiel nicht beigetreten');
    if (g.max_players && !hasSeat(g.id, user)) {
      throw bad(`Für eure Smallgroup schreiben schon ${g.max_players === 1 ? 'eine Person' : `${g.max_players} Personen`} – du kannst live zuschauen und mithelfen 👀`);
    }
    const phase = effectivePhase(r);
    const inGrace = allowGrace && phase === 'stopped' && now() - r.stopped_at < GRACE_MS;
    if (phase !== 'playing' && !inGrace) throw bad(phase === 'countdown' ? 'Noch nicht – Countdown läuft!' : 'STOPP – die Runde ist vorbei');
    return { g, r, categories: JSON.parse(g.categories) };
  }

  const cleanAnswer = (v) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 60);

  const hasSeat = (gameId, user) =>
    !!one('SELECT 1 FROM game_players WHERE game_id = ? AND user_id = ? AND group_id = ?', gameId, user.id, user.group_id);

  // Platz zum Mitschreiben nehmen (sofern noch einer frei ist)
  function takeSeat(g, user, { quiet = false } = {}) {
    if (!g.max_players || hasSeat(g.id, user)) return true;
    const taken = one('SELECT COUNT(*) AS n FROM game_players WHERE game_id = ? AND group_id = ?', g.id, user.group_id).n;
    if (taken >= g.max_players) {
      if (quiet) return false;
      throw bad(`Für eure Smallgroup schreiben schon ${g.max_players === 1 ? 'eine Person' : `${g.max_players} Personen`}. Jemand muss zuerst seinen Platz freigeben.`);
    }
    // Falls die Person vorher in einer anderen Smallgroup mitschrieb
    run('DELETE FROM game_players WHERE game_id = ? AND user_id = ?', g.id, user.id);
    run('INSERT INTO game_players (game_id, user_id, group_id, joined_at) VALUES (?, ?, ?, ?)', g.id, user.id, user.group_id, now());
    return true;
  }

  return {
    broadcast,
    stateForUser: (user) => stateFor(user, baseState()),
    resume: schedule,

    create({ title, categories, timeLimit, letters, maxPlayers, rounds, mode }) {
      if (activeGame()) throw bad('Es läuft schon ein Spiel – beende es zuerst');
      const cats = (Array.isArray(categories) ? categories : String(categories || '').split('\n'))
        .map((c) => String(c).trim()).filter(Boolean).slice(0, 15);
      if (cats.length < 2) throw bad('Mindestens 2 Kategorien angeben');
      const L = [...new Set(String(letters || DEFAULT_LETTERS).toUpperCase().replace(/[^A-ZÄÖÜ]/g, ''))].join('');
      if (!L) throw bad('Mindestens einen Buchstaben angeben');
      const limit = Math.max(0, Math.min(1800, parseInt(timeLimit, 10) || 0));
      const solo = mode === 'solo';
      const seats = solo ? 0 : Math.max(0, Math.min(20, parseInt(maxPlayers, 10) || 0)); // 0 = unbegrenzt
      const n = solo ? Math.max(0, Math.min(MAX_SOLO_ROUNDS, parseInt(rounds, 10) || 0)) // 0 = bis der Admin das Spiel beendet
        : Math.max(1, Math.min(MAX_ROUNDS, parseInt(rounds, 10) || DEFAULT_ROUNDS));
      const name = String(title || 'Stadt Land Youth').trim().slice(0, 60) || 'Stadt Land Youth';
      run('INSERT INTO games (title, categories, time_limit, letters, max_players, rounds, mode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        name, JSON.stringify(cats), limit, L, seats, n, solo ? 'solo' : 'groups', now());
      broadcast();
      return { title: name, maxPlayers: seats, rounds: n, solo };
    },

    // Smallgroup tritt bei – wer beitritt, schreibt auch gleich mit. Open Lobby: jede Person tritt für sich bei (auch ohne Smallgroup)
    join(user) {
      const g = activeGame();
      if (!g) throw bad('Es läuft gerade kein Spiel');
      if (isSolo(g)) {
        run('INSERT OR IGNORE INTO game_solo (game_id, user_id, joined_at) VALUES (?, ?, ?)', g.id, user.id, now());
        // Wer beitritt, sieht es sofort; die anderen gesammelt (viele treten gleichzeitig bei)
        io.to(`user:${user.id}`).emit('game:state', stateFor(user, baseState()));
        return broadcastSoon();
      }
      if (!user.group_id) throw bad('Du bist in keiner Smallgroup');
      tx(() => {
        run('INSERT OR IGNORE INTO game_groups (game_id, group_id, joined_at) VALUES (?, ?, ?)', g.id, user.group_id, now());
        takeSeat(g, user, { quiet: true });
      });
      broadcast();
    },

    takeSeat(user) {
      const g = activeGame();
      if (!g) throw bad('Es läuft gerade kein Spiel');
      if (isSolo(g)) throw bad('In der Open Lobby spielt jede Person für sich');
      if (!isJoined(g, user)) throw bad('Deine Smallgroup ist noch nicht beigetreten');
      tx(() => takeSeat(g, user));
      broadcast();
    },

    releaseSeat(user) {
      const g = activeGame();
      if (!g) throw bad('Es läuft gerade kein Spiel');
      run('DELETE FROM game_players WHERE game_id = ? AND user_id = ?', g.id, user.id);
      broadcast();
    },

    kick(side) {
      const g = activeGame();
      if (!g) throw bad('Es läuft gerade kein Spiel');
      const m = modeOf(g);
      run(`DELETE FROM ${m.members} WHERE game_id = ? AND ${m.key} = ?`, g.id, side);
      if (!isSolo(g)) run('DELETE FROM game_players WHERE game_id = ? AND group_id = ?', g.id, side);
      broadcast();
    },

    startRound() {
      const g = activeGame();
      if (!g) throw bad('Es läuft gerade kein Spiel');
      const r = lastRound(g.id);
      if (r && r.phase !== 'scored') throw bad('Bitte zuerst die aktuelle Runde auswerten (oder verwerfen)');
      if (g.rounds && (r?.no || 0) >= g.rounds) throw bad(`${g.rounds === 1 ? 'Die Runde ist' : `Alle ${g.rounds} Runden sind`} gespielt – beende das Spiel`);
      const joined = one(`SELECT COUNT(*) AS n FROM ${modeOf(g).members} WHERE game_id = ?`, g.id).n;
      if (!joined) throw bad(isSolo(g) ? 'Noch niemand ist beigetreten' : 'Noch keine Smallgroup ist beigetreten');
      const used = new Set(all('SELECT letter FROM rounds WHERE game_id = ?', g.id).map((x) => x.letter));
      let pool = [...g.letters].filter((l) => !used.has(l));
      if (!pool.length) pool = [...g.letters];
      const letter = pool[Math.floor(Math.random() * pool.length)];
      const playAt = now() + ROLL_MS + COUNTDOWN_MS;
      run(`INSERT INTO rounds (game_id, no, letter, phase, play_at, ends_at, created_at)
           VALUES (?, ?, ?, 'countdown', ?, ?, ?)`,
        g.id, (r?.no || 0) + 1, letter, playAt, g.time_limit ? playAt + g.time_limit * 1000 : null, now());
      broadcast();
      schedule();
    },

    saveAnswer(user, { roundId, idx, value }) {
      const { g, r, categories } = playableRound(user, roundId, { allowGrace: true });
      const i = Number(idx);
      if (!Number.isInteger(i) || i < 0 || i >= categories.length) throw bad('Ungültige Kategorie');
      const v = cleanAnswer(value);
      saveAnswerRow(g, r.id, sideOf(g, user), i, v);
      if (!isSolo(g)) io.to(`group:${user.group_id}`).emit('game:answer', { roundId: r.id, idx: i, value: v, by: user.id });
      broadcastSoon();
    },

    stop(user, { roundId, answers }) {
      const { g, r, categories } = playableRound(user, roundId);
      const side = sideOf(g, user);
      const list = categories.map((_, i) => cleanAnswer(answers?.[i]));
      tx(() => list.forEach((v, i) => saveAnswerRow(g, r.id, side, i, v)));
      const missing = list.filter((v) => !v.trim()).length;
      if (missing) throw bad(`Noch ${missing} Feld${missing > 1 ? 'er' : ''} leer – zuerst alles ausfüllen!`);
      stopRound(r.id, side);
    },

    forceStop() {
      const g = activeGame();
      const r = g && lastRound(g.id);
      if (!r) throw bad('Keine laufende Runde');
      stopRound(r.id, null);
    },

    discardRound() {
      const g = activeGame();
      const r = g && lastRound(g.id);
      if (!r) throw bad('Keine Runde vorhanden');
      tx(() => {
        run('DELETE FROM points WHERE ref = ?', `round:${r.id}`);
        run('DELETE FROM rounds WHERE id = ?', r.id);
      });
      clearTimeout(timer);
      io.emit('refresh', 'points');
      broadcast();
    },

    // Punkte pro Seite und Kategorie. Nur Smallgroup-Spiele zählen in der Rangliste (Tabelle points)
    score(pointsBySide) {
      const g = activeGame();
      const r = g && lastRound(g.id);
      if (!r || !['stopped', 'scored'].includes(r.phase)) throw bad('Es gibt gerade keine Runde zum Auswerten');
      const categories = JSON.parse(g.categories);
      const m = modeOf(g);
      tx(() => {
        run('DELETE FROM points WHERE ref = ?', `round:${r.id}`);
        for (const { id } of sidesOf(g)) {
          let sum = 0;
          categories.forEach((_, i) => {
            const p = Math.max(-100, Math.min(100, parseInt(pointsBySide?.[id]?.[i], 10) || 0));
            sum += p;
            run(`INSERT INTO ${m.answers} (round_id, ${m.key}, idx, value, points) VALUES (?, ?, ?, '', ?)
                 ON CONFLICT(round_id, ${m.key}, idx) DO UPDATE SET points = excluded.points`, r.id, id, i, p);
          });
          if (sum && !isSolo(g)) {
            run(`INSERT INTO points (group_id, amount, reason, source, ref, created_at) VALUES (?, ?, ?, 'game', ?, ?)`,
              id, sum, `${g.title} · Runde ${r.no} (${r.letter})`, `round:${r.id}`, now());
          }
        }
        run("UPDATE rounds SET phase = 'scored' WHERE id = ?", r.id);
      });
      io.emit('refresh', 'points');
      broadcast();
    },

    finish() {
      const g = activeGame();
      if (!g) throw bad('Es läuft gerade kein Spiel');
      const r = lastRound(g.id);
      if (r && ['countdown', 'playing'].includes(r.phase)) throw bad('Zuerst die laufende Runde stoppen');
      run("UPDATE games SET status = 'finished' WHERE id = ?", g.id);
      clearTimeout(timer);
      broadcast();
    },
  };
}
