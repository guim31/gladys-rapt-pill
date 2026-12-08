// -----------------------------------------------------------------------------
// Small persistence under /data (the only writable path of the container),
// in `rapt-state.json`:
//   - `credentials`: a fingerprint (SHA-256, truncated) of the username and
//     API secret the rest belongs to — never the credentials themselves;
//   - `token`: the access token and its expiry, so a restart does not ask
//     for a new one (the RAPT wiki asks to reuse tokens);
//   - `pills`: per hydrometer id, the gravity history of the last four days,
//     the original gravity seen by the integration and the alert memory, so
//     a restart neither loses the plateau in progress nor repeats an alert.
// Losing the file is harmless: one more token, one telemetry request per Pill.
// (Adapted from guim31/gladys-airthings.)
// -----------------------------------------------------------------------------

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'rapt-store' });
const FILE_NAME = 'rapt-state.json';

export class Store {
  constructor(directory = process.env.RAPT_DATA_DIR || '/data') {
    this.directory = directory;
    this.path = join(directory, FILE_NAME);
    this.pending = null;
    this.writing = null;
  }

  async load() {
    try {
      const data = JSON.parse(await readFile(this.path, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (err) {
      if (err.code !== 'ENOENT') {
        logger.warn(`Cannot read ${this.path}: ${err.message}`);
      }
      return {};
    }
  }

  // Writes are coalesced and atomic (temporary file + rename): a crash never
  // leaves half a JSON file behind.
  save(data) {
    this.latest = data;
    if (!this.pending) {
      // Chained after the write in progress, if any: one writer at a time.
      this.pending = (this.writing ?? Promise.resolve()).then(async () => {
        const snapshot = this.latest;
        this.pending = null;
        try {
          await mkdir(this.directory, { recursive: true });
          const temporary = `${this.path}.tmp`;
          // Owner only: the file holds an access token.
          await writeFile(temporary, JSON.stringify(snapshot), { mode: 0o600 });
          await rename(temporary, this.path);
        } catch (err) {
          logger.warn(`Cannot write ${this.path}: ${err.message}`);
        }
      });
      this.writing = this.pending;
    }
    return this.pending;
  }

  /** Resolves once every write requested so far is on disk. */
  flush() {
    return this.writing ?? Promise.resolve();
  }
}
