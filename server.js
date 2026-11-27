import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const PORT = Number(process.env.PORT ?? 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';

const CATEGORIES = ['Academics', 'Exams', 'Events', 'Placements', 'Sports', 'Hostel', 'General'];
const PRIORITIES = ['normal', 'high', 'urgent'];

mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'notices.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS notices (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL,
    category   TEXT NOT NULL DEFAULT 'General',
    priority   TEXT NOT NULL DEFAULT 'normal',
    author     TEXT NOT NULL DEFAULT 'Administration',
    pinned     INTEGER NOT NULL DEFAULT 0,
    expires_on TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

/* ------------------------------- seed data ------------------------------- */

const SEED = [
  {
    title: 'Mid-semester examination timetable released',
    body: 'The timetable for the mid-semester examinations (IV and VI semester) is now available at the examination cell and on the department notice boards. Students are advised to verify their registered subjects and report discrepancies to the exam cell before Friday, 5 PM.',
    category: 'Exams',
    priority: 'urgent',
    author: 'Examination Cell',
    pinned: 1,
    expires_on: isoDate(addDays(9)),
  },
  {
    title: 'Placement drive: Infosys — 2 December',
    body: 'Infosys will conduct an on-campus recruitment drive for final-year CSE/ISE students on 2 December. Eligibility: 60% aggregate, no active backlogs. Register on the placement portal by 28 November with an updated resume.',
    category: 'Placements',
    priority: 'high',
    author: 'Training & Placement Cell',
    pinned: 1,
    expires_on: isoDate(addDays(4)),
  },
  {
    title: 'Library timings extended during exams',
    body: 'The central library will remain open from 8 AM to 10 PM between 1 December and 20 December. Reference books will not be issued for home use during this period.',
    category: 'Academics',
    priority: 'normal',
    author: 'Librarian',
    pinned: 0,
    expires_on: isoDate(addDays(21)),
  },
  {
    title: 'Annual sports meet — registrations open',
    body: 'Registrations for the annual sports meet are open until 30 November. Events include athletics, cricket, volleyball, badminton and chess. Team captains must submit participant lists to the physical education department.',
    category: 'Sports',
    priority: 'normal',
    author: 'Sports Committee',
    pinned: 0,
    expires_on: isoDate(addDays(6)),
  },
  {
    title: 'Hostel maintenance: water supply on 29 November',
    body: 'Water supply to blocks A and B will be suspended from 10 AM to 2 PM on 29 November for tank cleaning. Boarders are requested to store water in advance.',
    category: 'Hostel',
    priority: 'high',
    author: 'Hostel Warden',
    pinned: 0,
    expires_on: isoDate(addDays(2)),
  },
];

if (db.prepare('SELECT COUNT(*) AS c FROM notices').get().c === 0) {
  const insert = db.prepare(`
    INSERT INTO notices (title, body, category, priority, author, pinned, expires_on, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const now = new Date().toISOString();
  for (const n of SEED) {
    insert.run(n.title, n.body, n.category, n.priority, n.author, n.pinned, n.expires_on, now, now);
  }
}

/* -------------------------------- helpers -------------------------------- */

function addDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, 'Request body too large.');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.');
  }
}

function isAdmin(req) {
  if (!ADMIN_PASSWORD) return true;
  return req.headers['x-admin-password'] === ADMIN_PASSWORD;
}

function requireAdmin(req) {
  if (!isAdmin(req)) throw new HttpError(401, 'Admin password required.');
}

function validateNotice(payload, { partial = false } = {}) {
  const errors = [];
  const out = {};

  const has = (key) => Object.hasOwn(payload, key) && payload[key] !== undefined;

  if (!partial || has('title')) {
    const title = String(payload.title ?? '').trim();
    if (title.length < 5) errors.push('Title must be at least 5 characters.');
    else if (title.length > 160) errors.push('Title must be 160 characters or fewer.');
    out.title = title;
  }

  if (!partial || has('body')) {
    const body = String(payload.body ?? '').trim();
    if (body.length < 10) errors.push('Notice text must be at least 10 characters.');
    else if (body.length > 5000) errors.push('Notice text must be 5000 characters or fewer.');
    out.body = body;
  }

  if (!partial || has('category')) {
    const category = String(payload.category ?? 'General');
    if (!CATEGORIES.includes(category)) errors.push(`Category must be one of: ${CATEGORIES.join(', ')}.`);
    out.category = category;
  }

  if (!partial || has('priority')) {
    const priority = String(payload.priority ?? 'normal');
    if (!PRIORITIES.includes(priority)) errors.push(`Priority must be one of: ${PRIORITIES.join(', ')}.`);
    out.priority = priority;
  }

  if (!partial || has('author')) {
    const author = String(payload.author ?? '').trim() || 'Administration';
    if (author.length > 80) errors.push('Author must be 80 characters or fewer.');
    out.author = author;
  }

  if (!partial || has('expires_on')) {
    const raw = payload.expires_on;
    if (raw === null || raw === '' || raw === undefined) {
      out.expires_on = null;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(String(raw)) && !Number.isNaN(Date.parse(raw))) {
      out.expires_on = String(raw);
    } else {
      errors.push('Expiry date must use the YYYY-MM-DD format.');
    }
  }

  if (!partial || has('pinned')) {
    out.pinned = payload.pinned ? 1 : 0;
  }

  if (errors.length > 0) throw new HttpError(400, errors.join(' '));
  return out;
}

function rowToNotice(row) {
  const today = isoDate(new Date());
  return {
    ...row,
    pinned: Boolean(row.pinned),
    expired: row.expires_on ? row.expires_on < today : false,
  };
}

/* --------------------------------- routes -------------------------------- */

const ORDER = `
  ORDER BY pinned DESC,
           CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
           datetime(created_at) DESC
`;

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method;

  if (pathname === '/api/meta' && method === 'GET') {
    return sendJson(res, 200, { categories: CATEGORIES, priorities: PRIORITIES });
  }

  if (pathname === '/api/stats' && method === 'GET') {
    const total = db.prepare('SELECT COUNT(*) AS c FROM notices').get().c;
    const pinned = db.prepare('SELECT COUNT(*) AS c FROM notices WHERE pinned = 1').get().c;
    const today = isoDate(new Date());
    const soon = isoDate(addDays(7));
    const expired = db
      .prepare('SELECT COUNT(*) AS c FROM notices WHERE expires_on IS NOT NULL AND expires_on < ?')
      .get(today).c;
    const expiringSoon = db
      .prepare(
        'SELECT COUNT(*) AS c FROM notices WHERE expires_on IS NOT NULL AND expires_on >= ? AND expires_on <= ?',
      )
      .get(today, soon).c;
    const byCategory = db
      .prepare('SELECT category, COUNT(*) AS count FROM notices GROUP BY category ORDER BY count DESC')
      .all();
    return sendJson(res, 200, { total, pinned, expired, expiringSoon, byCategory });
  }

  if (pathname === '/api/notices' && method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim();
    const category = url.searchParams.get('category');
    const status = url.searchParams.get('status') ?? 'all';

    const where = [];
    const params = [];
    if (q) {
      where.push('(title LIKE ? OR body LIKE ? OR author LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    if (category && category !== 'All') {
      where.push('category = ?');
      params.push(category);
    }
    const today = isoDate(new Date());
    if (status === 'active') {
      where.push('(expires_on IS NULL OR expires_on >= ?)');
      params.push(today);
    }
    if (status === 'expired') {
      where.push('(expires_on IS NOT NULL AND expires_on < ?)');
      params.push(today);
    }

    const sql = `SELECT * FROM notices ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ${ORDER}`;
    const notices = db.prepare(sql).all(...params).map(rowToNotice);
    return sendJson(res, 200, { notices });
  }

  if (pathname === '/api/notices' && method === 'POST') {
    requireAdmin(req);
    const payload = validateNotice(await readJsonBody(req));
    const now = new Date().toISOString();
    const result = db
      .prepare(
        `INSERT INTO notices (title, body, category, priority, author, pinned, expires_on, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        payload.title,
        payload.body,
        payload.category,
        payload.priority,
        payload.author,
        payload.pinned,
        payload.expires_on,
        now,
        now,
      );
    const notice = db.prepare('SELECT * FROM notices WHERE id = ?').get(Number(result.lastInsertRowid));
    return sendJson(res, 201, { notice: rowToNotice(notice) });
  }

  const match = pathname.match(/^\/api\/notices\/(\d+)(\/pin)?$/);
  if (match) {
    const id = Number(match[1]);
    const existing = db.prepare('SELECT * FROM notices WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Notice not found.');

    if (!match[2] && method === 'GET') {
      return sendJson(res, 200, { notice: rowToNotice(existing) });
    }

    if (match[2] && method === 'PATCH') {
      requireAdmin(req);
      const body = await readJsonBody(req);
      const pinned = body.pinned === undefined ? (existing.pinned ? 0 : 1) : body.pinned ? 1 : 0;
      db.prepare('UPDATE notices SET pinned = ?, updated_at = ? WHERE id = ?').run(
        pinned,
        new Date().toISOString(),
        id,
      );
      const notice = db.prepare('SELECT * FROM notices WHERE id = ?').get(id);
      return sendJson(res, 200, { notice: rowToNotice(notice) });
    }

    if (method === 'PUT') {
      requireAdmin(req);
      const changes = validateNotice(await readJsonBody(req), { partial: true });
      const merged = { ...existing, ...changes };
      db.prepare(
        `UPDATE notices
            SET title = ?, body = ?, category = ?, priority = ?, author = ?, pinned = ?, expires_on = ?, updated_at = ?
          WHERE id = ?`,
      ).run(
        merged.title,
        merged.body,
        merged.category,
        merged.priority,
        merged.author,
        merged.pinned ? 1 : 0,
        merged.expires_on ?? null,
        new Date().toISOString(),
        id,
      );
      const notice = db.prepare('SELECT * FROM notices WHERE id = ?').get(id);
      return sendJson(res, 200, { notice: rowToNotice(notice) });
    }

    if (method === 'DELETE') {
      requireAdmin(req);
      db.prepare('DELETE FROM notices WHERE id = ?').run(id);
      return sendJson(res, 200, { deleted: id });
    }

    throw new HttpError(405, `Method ${method} not allowed on ${pathname}.`);
  }

  throw new HttpError(404, 'Unknown API endpoint.');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new HttpError(405, 'Method not allowed.');
  }
  const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const filePath = path.resolve(PUBLIC_DIR, `.${path.posix.normalize(requested)}`);

  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(403, 'Forbidden.');
  if (!existsSync(filePath) || !statSync(filePath).isFile()) throw new HttpError(404, 'Page not found.');

  const ext = path.extname(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Content-Length': statSync(filePath).size,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(filePath).pipe(res);
}

/* --------------------------------- server -------------------------------- */

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    if (res.headersSent) return res.end();
    sendJson(res, status, { error: err.message || 'Internal server error.' });
  }
});

server.listen(PORT, () => {
  console.log(`\n  College Notice Board running at http://localhost:${PORT}`);
  console.log(`  Admin password: ${ADMIN_PASSWORD ? 'enabled (ADMIN_PASSWORD)' : 'disabled — anyone can post'}\n`);
});
