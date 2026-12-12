// Beim allerersten Start: die festen Camp-Challenges als Entwürfe anlegen (nur Admin sieht sie).
// Der Admin schaltet sie im richtigen Moment frei – auf Wunsch mit Ankündigung und Push.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { UPLOAD_DIR, one, run, tx, getSetting, setSetting } from './db.js';
import { CHALLENGE_PRESETS } from './challenge-presets.js';

const PRESET_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'presets');

export function seedPresetChallenges() {
  if (getSetting('presetChallenges') || process.env.PRESET_CHALLENGES === 'off') return 0;
  let created = 0;
  if (!one('SELECT 1 FROM challenges LIMIT 1')) {
    const copy = (name) => {
      const src = path.join(PRESET_DIR, name);
      if (!fs.existsSync(src)) return null;
      const file = `${crypto.randomBytes(16).toString('hex')}.jpg`;
      fs.copyFileSync(src, path.join(UPLOAD_DIR, file));
      return file;
    };
    const t = Date.now();
    tx(() => CHALLENGE_PRESETS.forEach((c, i) => {
      run(`INSERT INTO challenges (title, description, points, deadline, published, image, thumb, created_at)
           VALUES (?, ?, ?, NULL, 0, ?, ?, ?)`,
      c.title, c.description, c.points, copy(`${c.slug}.jpg`), copy(`${c.slug}-thumb.jpg`), t - i);
      created++;
    }));
  }
  setSetting('presetChallenges', 1);
  return created;
}
