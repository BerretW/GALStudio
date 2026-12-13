import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { readPasswordPolicy } from './password-policy.mjs';

const usernamePattern = /^[A-Za-z0-9_-]{1,64}$/;
const projectIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const digest = (token) => createHash('sha256').update(token).digest('hex');
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

function accessExpression(user) {
  return `CASE
    WHEN p.owner_id = ${user} THEN 'owner'
    WHEN EXISTS (SELECT 1 FROM project_shares s WHERE s.project_id = p.id AND s.user_id = ${user} AND s.role = 'editor')
      OR EXISTS (SELECT 1 FROM project_link_visits v JOIN project_share_links l ON l.id = v.link_id
                 WHERE l.project_id = p.id AND v.user_id = ${user} AND l.role = 'editor') THEN 'editor'
    WHEN EXISTS (SELECT 1 FROM project_shares s WHERE s.project_id = p.id AND s.user_id = ${user})
      OR EXISTS (SELECT 1 FROM project_link_visits v JOIN project_share_links l ON l.id = v.link_id
                 WHERE l.project_id = p.id AND v.user_id = ${user}) THEN 'reader'
    ELSE NULL END`;
}

function requireAdmin(req, res, next) {
  if (!req.user.isAdmin) return res.status(403).json({ error: 'Přístup má pouze správce.' });
  next();
}

export function createCollaborationRouter({
  pool, requireAuthentication, requireSameOrigin, getPasswordPolicy,
  isValidProject, passwordMeetsPolicy, hashPassword, verifyPassword, setSessionCookie, limitAuthAttempts,
}) {
  const router = Router();

  router.post('/shared/read', requireSameOrigin, asyncRoute(async (req, res) => {
    const token = req.body?.token;
    if (typeof token !== 'string' || !tokenPattern.test(token)) {
      return res.status(404).json({ error: 'Odkaz neexistuje nebo už neplatí.' });
    }
    const { rows } = await pool.query(
      `SELECT p.project FROM project_share_links l JOIN projects p ON p.id = l.project_id
       WHERE l.token_hash = $1 AND l.role = 'reader'`, [digest(token)]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Odkaz neexistuje nebo není určen pro anonymní čtení.' });
    res.set('Cache-Control', 'no-store').json({ project: rows[0].project });
  }));

  router.use(requireAuthentication);
  router.get('/me', (req, res) => res.set('Cache-Control', 'no-store').json({
    username: req.user.id, isAdmin: req.user.isAdmin,
  }));

  router.put('/me/password', limitAuthAttempts, requireSameOrigin, asyncRoute(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || currentPassword.length > 1024
        || !passwordMeetsPolicy(newPassword, await getPasswordPolicy())) {
      return res.status(422).json({ error: 'Heslo nesplňuje nastavená pravidla.' });
    }
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!rows[0] || !(await verifyPassword(currentPassword, rows[0].password_hash))) {
      return res.status(403).json({ error: 'Současné heslo není správné.' });
    }
    const hash = await hashPassword(newPassword);
    const updated = await pool.query(
      `UPDATE users SET password_hash = $2, session_version = session_version + 1
       WHERE id = $1 AND password_hash = $3 RETURNING session_version`,
      [req.user.id, hash, rows[0].password_hash]
    );
    if (!updated.rows[0]) return res.status(409).json({ error: 'Heslo se mezitím změnilo. Přihlaste se znovu.' });
    setSessionCookie(res, req.user.id, updated.rows[0].session_version);
    res.status(204).end();
  }));

  router.get('/admin/users', requireAdmin, asyncRoute(async (_req, res) => {
    const { rows } = await pool.query('SELECT id, is_admin, created_at FROM users ORDER BY id');
    res.set('Cache-Control', 'no-store').json(rows.map((row) => ({
      username: row.id, isAdmin: row.is_admin, createdAt: row.created_at,
    })));
  }));

  router.post('/admin/users', requireAdmin, requireSameOrigin, asyncRoute(async (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || !usernamePattern.test(username)) {
      return res.status(422).json({ error: 'Jméno smí obsahovat 1–64 písmen bez diakritiky, číslic, pomlček a podtržítek.' });
    }
    if (!passwordMeetsPolicy(password, await getPasswordPolicy())) {
      return res.status(422).json({ error: 'Heslo nesplňuje nastavená pravidla.' });
    }
    const hash = await hashPassword(password);
    const { rowCount } = await pool.query(
      'INSERT INTO users (id, password_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING', [username, hash]
    );
    if (!rowCount) return res.status(409).json({ error: 'Uživatelské jméno již existuje.' });
    res.status(201).json({ username });
  }));

  router.get('/admin/password-policy', requireAdmin, asyncRoute(async (_req, res) => {
    res.set('Cache-Control', 'no-store').json(await getPasswordPolicy());
  }));

  router.put('/admin/password-policy', requireAdmin, requireSameOrigin, asyncRoute(async (req, res) => {
    const value = req.body;
    if (!value || !Number.isInteger(value.minLength) || !Number.isInteger(value.minTypes)
        || !Array.isArray(value.requiredTypes)
        || !value.requiredTypes.every((x) => ['lowercase', 'uppercase', 'digit', 'symbol'].includes(x))
        || new Set(value.requiredTypes).size !== value.requiredTypes.length) {
      return res.status(422).json({ error: 'Neplatná pravidla hesel.' });
    }
    let policy;
    try {
      policy = readPasswordPolicy({
        PASSWORD_MIN_LENGTH: String(value.minLength),
        PASSWORD_MIN_TYPES: String(value.minTypes),
        PASSWORD_REQUIRED_TYPES: value.requiredTypes.join(','),
      });
    } catch {
      return res.status(422).json({ error: 'Neplatná pravidla hesel.' });
    }
    await pool.query(
      `INSERT INTO password_settings (id, policy) VALUES (true, $1::jsonb)
       ON CONFLICT (id) DO UPDATE SET policy = EXCLUDED.policy`, [JSON.stringify(policy)]
    );
    res.json(policy);
  }));

  router.get('/users', asyncRoute(async (req, res) => {
    const { rows } = await pool.query('SELECT id FROM users WHERE id <> $1 ORDER BY id', [req.user.id]);
    res.set('Cache-Control', 'no-store').json(rows.map((row) => row.id));
  }));

  router.get('/projects', asyncRoute(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT * FROM (SELECT p.project, p.revision::text AS revision, ${accessExpression('$1')} AS role
       FROM projects p) visible WHERE role IS NOT NULL ORDER BY project->>'name' COLLATE "C", project->>'id'`,
      [req.user.id]
    );
    res.set('Cache-Control', 'no-store').json(rows);
  }));

  router.put('/projects/:id', requireSameOrigin, asyncRoute(async (req, res) => {
    const { id } = req.params;
    if (!projectIdPattern.test(id) || !isValidProject(req.body, id)) {
      return res.status(422).json({ error: 'Projekt má neplatný formát.' });
    }
    const revision = req.get('if-match');
    if (revision !== undefined && !/^[1-9]\d{0,17}$/.test(revision)) {
      return res.status(422).json({ error: 'Neplatná verze projektu.' });
    }
    if (revision === undefined) {
      const { rows } = await pool.query(
        `INSERT INTO projects (id, project, owner_id) VALUES ($1, $2::jsonb, $3)
         ON CONFLICT DO NOTHING RETURNING revision::text`, [id, JSON.stringify(req.body), req.user.id]
      );
      if (!rows[0]) return res.status(409).json({ error: 'Projekt už existuje. Načtěte projekty znovu.' });
      return res.json({ revision: rows[0].revision });
    }
    const { rows } = await pool.query(
      `UPDATE projects p SET project = $2::jsonb, revision = p.revision + 1, updated_at = now()
       WHERE p.id = $1 AND p.revision = $3::bigint AND ${accessExpression('$4')} IN ('owner', 'editor')
       RETURNING p.revision::text`, [id, JSON.stringify(req.body), revision, req.user.id]
    );
    if (!rows[0]) return res.status(409).json({ error: 'Projekt se změnil nebo k němu již nemáte oprávnění. Zkopírujte změny a načtěte stránku znovu.' });
    res.json({ revision: rows[0].revision });
  }));

  router.delete('/projects/:id', requireSameOrigin, asyncRoute(async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM projects WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    if (!rowCount) return res.status(404).json({ error: 'Projekt neexistuje nebo nejste jeho vlastník.' });
    res.status(204).end();
  }));

  router.post('/shared/claim', requireSameOrigin, asyncRoute(async (req, res) => {
    const token = req.body?.token;
    if (typeof token !== 'string' || !tokenPattern.test(token)) {
      return res.status(404).json({ error: 'Odkaz neexistuje nebo už neplatí.' });
    }
    const { rows } = await pool.query(
      `INSERT INTO project_link_visits (link_id, user_id)
       SELECT id, $2 FROM project_share_links WHERE token_hash = $1
       ON CONFLICT DO NOTHING RETURNING link_id`, [digest(token), req.user.id]
    );
    if (!rows.length) {
      const result = await pool.query(
        `SELECT l.id FROM project_share_links l JOIN project_link_visits v ON v.link_id = l.id
         WHERE l.token_hash = $1 AND v.user_id = $2`, [digest(token), req.user.id]
      );
      if (!result.rows.length) return res.status(404).json({ error: 'Odkaz neexistuje nebo už neplatí.' });
    }
    const link = await pool.query('SELECT project_id FROM project_share_links WHERE token_hash = $1', [digest(token)]);
    if (!link.rows[0]) return res.status(404).json({ error: 'Odkaz již neplatí.' });
    res.json({ projectId: link.rows[0].project_id });
  }));

  router.get('/projects/:id/shares', asyncRoute(async (req, res) => {
    const owner = await pool.query('SELECT 1 FROM projects WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    if (!owner.rowCount) return res.status(404).json({ error: 'Projekt neexistuje nebo nejste jeho vlastník.' });
    const [shares, links] = await Promise.all([
      pool.query('SELECT user_id AS username, role FROM project_shares WHERE project_id = $1 ORDER BY user_id', [req.params.id]),
      pool.query('SELECT id, role, created_at AS "createdAt" FROM project_share_links WHERE project_id = $1 ORDER BY created_at DESC', [req.params.id]),
    ]);
    res.set('Cache-Control', 'no-store').json({ shares: shares.rows, links: links.rows });
  }));

  router.put('/projects/:id/shares/:username', requireSameOrigin, asyncRoute(async (req, res) => {
    const { id, username } = req.params;
    const { role } = req.body ?? {};
    if (!usernamePattern.test(username) || !['reader', 'editor'].includes(role) || username === req.user.id) {
      return res.status(422).json({ error: 'Neplatný uživatel nebo oprávnění.' });
    }
    const { rowCount } = await pool.query(
      `INSERT INTO project_shares (project_id, user_id, role)
       SELECT p.id, u.id, $4 FROM projects p JOIN users u ON u.id = $3
       WHERE p.id = $1 AND p.owner_id = $2
       ON CONFLICT (project_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [id, req.user.id, username, role]
    );
    if (!rowCount) return res.status(404).json({ error: 'Projekt nebo uživatel nebyl nalezen.' });
    res.status(204).end();
  }));

  router.delete('/projects/:id/shares/:username', requireSameOrigin, asyncRoute(async (req, res) => {
    const { rowCount } = await pool.query(
      `DELETE FROM project_shares s USING projects p
       WHERE s.project_id = p.id AND p.id = $1 AND p.owner_id = $2 AND s.user_id = $3`,
      [req.params.id, req.user.id, req.params.username]
    );
    if (!rowCount) return res.status(404).json({ error: 'Sdílení nebylo nalezeno.' });
    res.status(204).end();
  }));

  router.post('/projects/:id/links', requireSameOrigin, asyncRoute(async (req, res) => {
    const { role } = req.body ?? {};
    if (!['reader', 'editor'].includes(role)) return res.status(422).json({ error: 'Neplatné oprávnění.' });
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    const { rowCount } = await pool.query(
      `INSERT INTO project_share_links (id, project_id, token_hash, role)
       SELECT $3, p.id, $4, $5 FROM projects p WHERE p.id = $1 AND p.owner_id = $2`,
      [req.params.id, req.user.id, id, digest(token), role]
    );
    if (!rowCount) return res.status(404).json({ error: 'Projekt neexistuje nebo nejste jeho vlastník.' });
    res.set('Cache-Control', 'no-store').status(201).json({ id, token, role });
  }));

  router.delete('/projects/:id/links/:linkId', requireSameOrigin, asyncRoute(async (req, res) => {
    const { rowCount } = await pool.query(
      `DELETE FROM project_share_links l USING projects p
       WHERE l.project_id = p.id AND p.id = $1 AND p.owner_id = $2 AND l.id = $3`,
      [req.params.id, req.user.id, req.params.linkId]
    );
    if (!rowCount) return res.status(404).json({ error: 'Odkaz nebyl nalezen.' });
    res.status(204).end();
  }));

  return router;
}
