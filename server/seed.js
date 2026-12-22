// Die festen Camp-Challenges und Tasks als Entwürfe anlegen (nur Admin sieht sie).
// Der Admin schaltet sie im richtigen Moment frei – auf Wunsch mit Ankündigung und Push.
// Jede Vorlage wird nur einmal angelegt (Setting presetSlugs). Kommen später neue Vorlagen dazu,
// landen sie beim nächsten Update auch auf einem bestehenden Server als Entwurf – gelöschte kommen nicht zurück.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { UPLOAD_DIR, one, run, tx, getSetting, setSetting } from './db.js';
import { CHALLENGE_PRESETS } from './challenge-presets.js';

const PRESET_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'presets');

// Diese Vorlagen gab es schon vor presetSlugs – auf bestehenden Servern nicht nochmals anlegen
const FIRST_PRESETS = ['camp-news', 'no-talent-talent-show', 'kreuzwortraetsel-des-tages', 'wer-bin-ich-raetsel',
  'black-story-bible-edition', 'rainbow-hunt'];

export function seedPresetChallenges() {
  if (process.env.PRESET_CHALLENGES === 'off') return 0;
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
    run(`INSERT INTO challenges (title, description, points, deadline, published, kind, group_photo, image, thumb, created_at)
         VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?, ?)`,
    c.title, c.description, c.points, c.kind === 'task' ? 'task' : 'challenge', c.groupPhoto ? 1 : 0,
    copy(`${c.slug}.jpg`), copy(`${c.slug}-thumb.jpg`), t - i);
  }));
  setSetting('presetSlugs', [...done, ...todo.map((c) => c.slug)]);
  setSetting('presetChallenges', 1);
  return todo.length;
}
