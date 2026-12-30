// Die festen Camp-Challenges und Tasks als Entwürfe anlegen (nur Admin sieht sie).
// Der Admin schaltet sie im richtigen Moment frei – auf Wunsch mit Ankündigung und Push.
// Jede Vorlage wird nur einmal angelegt (Setting presetSlugs). Kommen später neue Vorlagen dazu,
// landen sie beim nächsten Update auch auf einem bestehenden Server als Entwurf – gelöschte kommen nicht zurück.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { UPLOAD_DIR, one, all, run, tx, getSetting, setSetting } from './db.js';
import { CHALLENGE_PRESETS } from './challenge-presets.js';

const PRESET_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'presets');

// Ersetzte Vorlagen: Ist der Entwurf noch unverändert (Titel + Text wie damals, nie freigeschaltet, keine Einreichungen),
// wird er beim Update entfernt. Was der Admin bearbeitet oder freigeschaltet hat, bleibt.
// fp = sha256(title + "\n" + description), erste 16 Zeichen
const RETIRED_PRESETS = [
  { slug: 'kreuzwortraetsel-des-tages', title: 'Kreuzworträtsel des Tages', fp: '8bdd63ac1bcfbb0e' }, // gestrichen (zu kompliziert)
  { slug: 'wer-bin-ich-raetsel', title: 'Wer bin ich-Rätsel', fp: '9b209a9671f0f421' }, // → wer-bin-ich-quiz mit Antwortfeldern
  { slug: 'black-story-bible-edition', title: 'Black Story, Bible Edition', fp: '0d65dd49e21171a6' }, // → black-stories-quiz
];
const fingerprint = (title, description) => crypto.createHash('sha256').update(`${title}\n${description}`).digest('hex').slice(0, 16);

function retirePresets() {
  const done = getSetting('presetRetired', []);
  const todo = RETIRED_PRESETS.filter((r) => !done.includes(r.slug));
  if (!todo.length) return 0;
  let removed = 0;
  for (const r of todo) {
    const rows = all(`SELECT c.id, c.title, c.description, c.image, c.thumb FROM challenges c
      WHERE c.title = ? AND c.published = 0 AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.challenge_id = c.id)`, r.title);
    for (const c of rows.filter((x) => fingerprint(x.title, x.description) === r.fp)) {
      run('DELETE FROM challenges WHERE id = ?', c.id);
      for (const f of [c.image, c.thumb]) if (f) fs.rmSync(path.join(UPLOAD_DIR, path.basename(f)), { force: true });
      removed++;
    }
  }
  setSetting('presetRetired', [...done, ...todo.map((r) => r.slug)]);
  return removed;
}

// Diese Vorlagen gab es schon vor presetSlugs – auf bestehenden Servern nicht nochmals anlegen
const FIRST_PRESETS = ['camp-news', 'no-talent-talent-show', 'kreuzwortraetsel-des-tages', 'wer-bin-ich-raetsel',
  'black-story-bible-edition', 'rainbow-hunt'];

export function seedPresetChallenges() {
  if (process.env.PRESET_CHALLENGES === 'off') return 0;
  const retired = retirePresets();
  if (retired) console.log(`  ✔ ${retired} alte Vorlage(n) entfernt (Kreuzworträtsel, Rätsel ohne Antwortfelder)`);
  let done = getSetting('presetSlugs', null);
  if (!done) {
    // Älterer Stand: wurden die ersten Vorlagen schon angelegt (oder bewusst übersprungen), gelten sie als erledigt
    done = getSetting('presetChallenges') || one('SELECT 1 FROM challenges LIMIT 1') ? [...FIRST_PRESETS] : [];
  }
  const todo = CHALLENGE_PRESETS.filter((c) => !done.includes(c.slug));
  const copy = (name) => {
    const src = path.join(PRESET_DIR, name);
    if (!fs.existsSync(src)) return null;
    const file = `${crypto.randomBytes(16).toString('hex')}.jpg`;
    fs.copyFileSync(src, path.join(UPLOAD_DIR, file));
    return file;
  };
  const t = Date.now();
  tx(() => todo.forEach((c, i) => {
    run(`INSERT INTO challenges (title, description, points, deadline, published, kind, group_photo, questions, vote, image, thumb, created_at)
         VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?)`,
    c.title, c.description, c.points, c.kind === 'task' ? 'task' : 'challenge', c.groupPhoto ? 1 : 0, JSON.stringify(c.questions || []), c.vote ? 1 : 0,
    copy(`${c.slug}.jpg`), copy(`${c.slug}-thumb.jpg`), t - i);
  }));
  setSetting('presetSlugs', [...done, ...todo.map((c) => c.slug)]);
  setSetting('presetChallenges', 1);
  return todo.length;
}
