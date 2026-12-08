import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const DATA_DIR = process.env.PEPTILOG_DATA_DIR || '/data';
const STATE_FILE = path.join(DATA_DIR, 'peptilog-state.json');
const OPTIONS_FILE = path.join(DATA_DIR, 'options.json');
const PORT = Number(process.env.PORT || 8099);
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function readAddonOptions() {
  try {
    if (fs.existsSync(OPTIONS_FILE)) {
      return JSON.parse(fs.readFileSync(OPTIONS_FILE, 'utf-8'));
    }
  } catch (err) {
    console.warn('Could not read /data/options.json, using defaults:', err.message);
  }
  return { persist_on_server: true };
}

const options = readAddonOptions();
const persistOnServer = options.persist_on_server !== false;

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

function serveStaticFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl =
    ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  // Health endpoint
  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, persistOnServer });
  }

  // Persistent state API backed by Home Assistant's /data volume
  if (pathname === '/api/state') {
    if (!persistOnServer) {
      return sendJson(res, 404, { error: 'Server-side persistence disabled in add-on options' });
    }

    if (req.method === 'GET') {
      try {
        if (!fs.existsSync(STATE_FILE)) {
          return sendJson(res, 404, { error: 'No saved state yet' });
        }
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(raw);
      } catch (err) {
        console.error('Error reading state file:', err);
        sendJson(res, 500, { error: 'Failed to read state' });
      }
      return;
    }

    if (req.method === 'PUT') {
      try {
        const body = await readRequestBody(req);
        const parsed = JSON.parse(body);
        if (!parsed || !Array.isArray(parsed.users)) {
          return sendJson(res, 400, { error: 'Invalid state payload' });
        }
        fs.mkdirSync(DATA_DIR, { recursive: true });
        const tmpFile = `${STATE_FILE}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(parsed, null, 2), 'utf-8');
        fs.renameSync(tmpFile, STATE_FILE);
        return sendJson(res, 200, { ok: true });
      } catch (err) {
        console.error('Error saving state file:', err);
        return sendJson(res, 400, { error: 'Failed to save state' });
      }
    }

    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('Method Not Allowed');
    return;
  }

  // Static file resolution (prevent directory traversal)
  const safeRelative = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(DIST_DIR, safeRelative === '/' ? 'index.html' : safeRelative);

  if (candidate.startsWith(DIST_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return serveStaticFile(res, candidate);
  }

  // SPA fallback
  return serveStaticFile(res, path.join(DIST_DIR, 'index.html'));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[PeptiLog] Home Assistant Add-on listening on http://0.0.0.0:${PORT} (server persistence: ${persistOnServer ? STATE_FILE : 'disabled'})`
  );
});
