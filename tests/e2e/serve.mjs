// Serves the freshly built root dist/ through the real add-on server with an empty,
// throwaway /data directory so every Playwright run starts from first-launch state.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pepilog-e2e-data-'));

process.env.PEPTILOG_DIST_DIR = path.join(root, 'dist');
process.env.PEPTILOG_DATA_DIR = dataDir;
process.env.PORT ??= '4317';

const cleanup = () => fs.rmSync(dataDir, { recursive: true, force: true });
process.on('exit', cleanup);

await import('../../peptilog/server.mjs');
