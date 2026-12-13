import { createHmac, randomBytes, scrypt as callbackScrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import pg from 'pg';
import { passwordMeetsPolicy, readPasswordPolicy } from './password-policy.mjs';
import { createCollaborationRouter } from './collaboration.mjs';

const { Pool } = pg;
const scrypt = promisify(callbackScrypt);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT ?? 3000);
const passwordFile = process.env.DB_PASSWORD_FILE;
const sessionSecretFile = process.env.SESSION_SECRET_FILE;
const defaultPasswordPolicy = readPasswordPolicy(process.env);

if (!passwordFile || !sessionSecretFile) {
  throw new Error('DB_PASSWORD_FILE and SESSION_SECRET_FILE must be configured.');
}

const [dbPassword, sessionSecret] = await Promise.all([
  readFile(passwordFile, 'utf8'),
  readFile(sessionSecretFile, 'utf8'),
]);
if (sessionSecret.trim().length < 64) {
  throw new Error('Session secret is missing or invalid.');
}

const pool = new Pool({
  host: process.env.DB_HOST ?? 'db',
  port: Number(process.env.DB_PORT ?? 5432),
  database: process.env.DB_NAME ?? 'galstudio',
  user: process.env.DB_USER ?? 'galstudio',
  password: dbPassword.trim(),
  max: 10,
  connectionTimeoutMillis: 5000,
});

await runMigrations();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; base-uri 'self'; font-src 'self' data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  next();
});
app.use(express.json({ limit: '5mb', strict: true }));

app.get('/api/healthz', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ok' });
  } catch {
    res.status(503).json({ error: 'Service unavailable.' });
  }
});

app.get('/api/auth/status', async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT EXISTS (SELECT 1 FROM users WHERE is_admin) AS configured');
    res.set('Cache-Control', 'no-store').json({ needsSetup: !rows[0].configured, passwordPolicy: await getPasswordPolicy() });
  } catch (error) {
    next(error);
  }
});

const authRateLimit = new Map();
let nextRateLimitCleanup = 0;
function limitAuthAttempts(req, res, next) {
  const now = Date.now();
  if (now >= nextRateLimitCleanup) {
    for (const [ip, entry] of authRateLimit) {
      if (now >= entry.resetAt) authRateLimit.delete(ip);
    }
    nextRateLimitCleanup = now + 60_000;
  }
  const key = req.ip;
  const entry = authRateLimit.get(key);
  if (!entry || now >= entry.resetAt) {
    if (authRateLimit.size >= 10_000) {
      return res.status(429).json({ error: 'Příliš mnoho pokusů. Zkuste to později.' });
    }
    authRateLimit.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return next();
  }
  if (entry.count >= 10) {
    res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
    return res.status(429).json({ error: 'Příliš mnoho pokusů. Zkuste to později.' });
  }
  entry.count += 1;
  next();
}

function requireSameOrigin(req, res, next) {
  const origin = req.get('origin');
  const expectedOrigin = `${req.protocol}://${req.get('host')}`;
  if (!origin || origin !== expectedOrigin) {
    return res.status(403).json({ error: 'Požadavek byl odmítnut.' });
  }
  next();
}

app.post('/api/auth/setup', limitAuthAttempts, requireSameOrigin, async (req, res, next) => {
  const password = req.body?.password;
  try {
    if (!passwordMeetsPolicy(password, await getPasswordPolicy())) {
      return res.status(422).json({ error: 'Heslo nesplňuje nastavená pravidla.' });
    }
    const salt = randomBytes(16).toString('hex');
    const derived = await scrypt(password, salt, 64, { maxmem: 64 * 1024 * 1024 });
    const passwordHash = `scrypt$${salt}$${derived.toString('hex')}`;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [723901176]);
      const { rows } = await client.query('SELECT EXISTS (SELECT 1 FROM users WHERE is_admin) AS configured');
      if (rows[0].configured) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Instalace už byla dokončena.' });
      }
      await client.query('INSERT INTO users (id, password_hash, is_admin) VALUES ($1, $2, true)', ['admin', passwordHash]);
      await client.query('COMMIT');
      setSessionCookie(res, 'admin', 1);
      res.status(201).json({ authenticated: true, username: 'admin', isAdmin: true });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/login', limitAuthAttempts, requireSameOrigin, async (req, res, next) => {
  const password = req.body?.password;
  const username = req.body?.username;
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(username)
      || typeof password !== 'string' || password.length > 1024) {
    return res.status(401).json({ error: 'Neplatné přihlašovací údaje.' });
  }

  try {
    const { rows } = await pool.query('SELECT id, password_hash, is_admin, session_version FROM users WHERE id = $1', [username]);
    const hash = rows[0]?.password_hash ?? `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;
    const passwordMatches = await verifyPassword(password, hash);
    if (!rows[0] || !passwordMatches) {
      return res.status(401).json({ error: 'Neplatné přihlašovací údaje.' });
    }
    setSessionCookie(res, rows[0].id, rows[0].session_version);
    res.json({ authenticated: true, username: rows[0].id, isAdmin: rows[0].is_admin });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/logout', requireSameOrigin, (_req, res) => {
  res.set('Set-Cookie', 'galstudio_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
  res.status(204).end();
});

app.use('/api', createCollaborationRouter({
  pool, requireAuthentication, requireSameOrigin, getPasswordPolicy,
  isValidProject, passwordMeetsPolicy, hashPassword, verifyPassword, setSessionCookie, limitAuthAttempts,
}));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Nenalezeno.' }));
app.use(express.static(path.resolve(__dirname, '../dist'), {
  index: false,
  maxAge: '1y',
  immutable: true,
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));
app.get('*', (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.resolve(__dirname, '../dist/index.html'));
});

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Požadavek je příliš velký.' });
  }
  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({ error: 'Neplatný JSON.' });
  }
  console.error('Request failed:', error);
  res.status(500).json({ error: 'Interní chyba serveru.' });
});

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`GAL Studio listening on port ${port}`);
});

async function runMigrations() {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const migrationsDir = path.resolve(__dirname, 'migrations');
  const migrations = (await readdir(migrationsDir)).filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name)).sort();
  for (const filename of migrations) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [723901177]);
      const { rows } = await client.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [filename]);
      if (rows.length === 0) {
        const sql = await readFile(path.join(migrationsDir, filename), 'utf8');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Database migration failed (${filename}).`, { cause: error });
    } finally {
      client.release();
    }
  }
}

function isValidProject(value, id) {
  return value !== null
    && typeof value === 'object'
    && !Array.isArray(value)
    && value.id === id
    && value.schemaVersion === 1
    && typeof value.name === 'string'
    && value.name.length > 0
    && value.name.length <= 200
    && typeof value.cuplSource === 'string'
    && value.cuplSource.length <= 1024 * 1024
    && Array.isArray(value.components)
    && Array.isArray(value.wires)
    && Number.isFinite(value.updatedAt);
}

async function verifyPassword(password, encodedHash) {
  const [algorithm, salt, expectedHex] = encodedHash.split('$');
  if (algorithm !== 'scrypt' || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(expectedHex)) {
    return false;
  }
  const actual = await scrypt(password, salt, 64, { maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(actual, Buffer.from(expectedHex, 'hex'));
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64, { maxmem: 64 * 1024 * 1024 });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

async function getPasswordPolicy() {
  const { rows } = await pool.query('SELECT policy FROM password_settings WHERE id = true');
  return rows[0]?.policy ?? defaultPasswordPolicy;
}

function setSessionCookie(res, userId, sessionVersion) {
  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ userId, sessionVersion, expiresAt })).toString('base64url');
  const signature = createHmac('sha256', sessionSecret.trim()).update(payload).digest('hex');
  res.set(
    'Set-Cookie',
    `galstudio_session=${payload}.${signature}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`
  );
}

async function requireAuthentication(req, res, next) {
  try {
    const session = parseSession(req.get('cookie'));
    if (session) {
      const { rows } = await pool.query(
        'SELECT id, is_admin FROM users WHERE id = $1 AND session_version = $2',
        [session.userId, session.sessionVersion]
      );
      if (rows[0]) {
        req.user = { id: rows[0].id, isAdmin: rows[0].is_admin };
        return next();
      }
    }
    res.status(401).json({ error: 'Přihlášení vypršelo.' });
  } catch (error) {
    next(error);
  }
}

function parseSession(cookieHeader = '') {
  const cookie = cookieHeader.split(';').map((part) => part.trim())
    .find((part) => part.startsWith('galstudio_session='));
  if (!cookie) return null;
  const token = cookie.slice('galstudio_session='.length);
  const separator = token.lastIndexOf('.');
  if (separator <= 0) return null;
  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  if (!/^[a-f0-9]{64}$/.test(signature)) return null;
  const expected = createHmac('sha256', sessionSecret.trim()).update(payload).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof decoded.userId === 'string' && Number.isSafeInteger(decoded.sessionVersion)
      && Number.isFinite(decoded.expiresAt) && decoded.expiresAt > Date.now() ? decoded : null;
  } catch {
    return null;
  }
}

process.on('SIGTERM', () => server.close(async () => {
  await pool.end();
  process.exit(0);
}));
