// Ersatz für node:fs im Browser-Demo (nur was der Server-Code braucht)
import { files } from '../store.js';

export default {
  mkdirSync() {},
  existsSync: () => false,
  copyFileSync(src, dest) {
    const blob = files.map.get(String(src).split('/').pop());
    if (blob) files.put(String(dest).split('/').pop(), blob);
  },
  rm(path, _opts, cb) {
    files.remove(String(path).split('/').pop());
    cb?.();
  },
};
