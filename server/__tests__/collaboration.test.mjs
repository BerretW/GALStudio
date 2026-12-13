import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from 'vitest';
import { createCollaborationRouter } from '../collaboration.mjs';
import { passwordMeetsPolicy } from '../password-policy.mjs';

test('migrates existing projects and enforces sharing, revision and password rules', async () => {
  const db = new PGlite();
  const pool = {
    async query(sql, params = []) {
      const result = await db.query(sql, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
  };
  const project = {
    id: 'existing', schemaVersion: 1, name: 'Existing', cuplSource: 'X=Y;',
    components: [], wires: [], updatedAt: 1,
  };
  let server;
  try {
    for (const [filename, seed] of [
      ['001_initial.sql', true],
      ['002_collaboration.sql', false],
    ]) {
      await db.exec(await readFile(fileURLToPath(new URL(`../migrations/${filename}`, import.meta.url)), 'utf8'));
      if (seed) {
        await pool.query('INSERT INTO admin_users (id, password_hash) VALUES ($1, $2)', ['admin', 'existing-hash']);
        await pool.query('INSERT INTO projects (id, project) VALUES ($1, $2::jsonb)', [project.id, JSON.stringify(project)]);
      }
    }
    const migrated = await pool.query('SELECT p.owner_id, u.password_hash FROM projects p JOIN users u ON u.id = p.owner_id');
    expect(migrated.rows).toEqual([{ owner_id: 'admin', password_hash: 'existing-hash' }]);

    const app = express();
    app.use(express.json());
    const requireAuthentication = (req, res, next) => {
      const username = req.get('x-test-user');
      if (!username) return res.sendStatus(401);
      req.user = { id: username, isAdmin: username === 'admin' };
      next();
    };
    const requireSameOrigin = (req, res, next) => req.get('origin') === 'https://test.example' ? next() : res.sendStatus(403);
    async function getPasswordPolicy() {
      const data = await pool.query('SELECT policy FROM password_settings WHERE id = true');
      return data.rows[0]?.policy ?? { minLength: 12, minTypes: 0, requiredTypes: [] };
    }
    app.use('/api', createCollaborationRouter({
      pool, requireAuthentication, requireSameOrigin, getPasswordPolicy,
      isValidProject: (p, id) => p?.id === id && p.schemaVersion === 1,
      passwordMeetsPolicy, hashPassword: async (p) => `hash:${p}`,
      verifyPassword: async (p, hash) => hash === `hash:${p}`,
      setSessionCookie: () => {}, limitAuthAttempts: (_req, _res, next) => next(),
    }));
    app.use((error, _req, res, _next) => {
      console.error(error);
      res.status(500).json({ error: 'Test server error.' });
    });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api`;
    async function request(path, { user, method = 'GET', body, revision } = {}) {
      const response = await fetch(url + path, {
        method,
        headers: {
          Origin: 'https://test.example',
          ...(user ? { 'x-test-user': user } : {}),
          ...(revision ? { 'If-Match': revision } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    }

    expect((await request('/admin/users', { user: 'alice' })).status).toBe(403);
    for (const username of ['alice', 'bob']) {
      expect((await request('/admin/users', { user: 'admin', method: 'POST', body: { username, password: 'longpassword123' } })).status).toBe(201);
    }
    expect((await request('/projects', { user: 'alice' })).body).toEqual([]);
    expect((await request('/projects/existing/shares/alice', { user: 'admin', method: 'PUT', body: { role: 'reader' } })).status).toBe(204);
    expect((await request('/projects', { user: 'alice' })).body[0].role).toBe('reader');
    expect((await request('/projects/existing', { user: 'alice', method: 'PUT', revision: '1', body: project })).status).toBe(409);
    expect((await request('/projects/existing', { user: 'alice', method: 'DELETE' })).status).toBe(404);
    expect((await request('/projects/existing/shares/bob', { user: 'admin', method: 'PUT', body: { role: 'editor' } })).status).toBe(204);
    const edited = { ...project, name: 'Edited' };
    expect((await request('/projects/existing', { user: 'bob', method: 'PUT', revision: '1', body: edited })).body.revision).toBe('2');
    expect((await request('/projects/existing', { user: 'admin', method: 'PUT', revision: '1', body: project })).status).toBe(409);
    expect((await request('/projects', { user: 'admin' })).body[0].project.name).toBe('Edited');
    expect((await request('/projects/existing/links', { user: 'bob', method: 'POST', body: { role: 'reader' } })).status).toBe(404);

    const readLink = (await request('/projects/existing/links', { user: 'admin', method: 'POST', body: { role: 'reader' } })).body;
    expect((await request('/shared/read', { method: 'POST', body: { token: readLink.token } })).body.project.name).toBe('Edited');
    expect((await request(`/projects/existing/links/${readLink.id}`, { user: 'admin', method: 'DELETE' })).status).toBe(204);
    expect((await request('/shared/read', { method: 'POST', body: { token: readLink.token } })).status).toBe(404);
    const editLink = (await request('/projects/existing/links', { user: 'admin', method: 'POST', body: { role: 'editor' } })).body;
    expect((await request('/shared/read', { method: 'POST', body: { token: editLink.token } })).status).toBe(404);
    expect((await request('/shared/claim', { user: 'alice', method: 'POST', body: { token: editLink.token } })).body.projectId).toBe('existing');
    expect((await request('/projects', { user: 'alice' })).body[0].role).toBe('editor');
    expect((await request(`/projects/existing/links/${editLink.id}`, { user: 'admin', method: 'DELETE' })).status).toBe(204);
    expect((await request('/projects', { user: 'alice' })).body[0].role).toBe('reader');

    expect((await request('/admin/password-policy', { user: 'admin', method: 'PUT', body: { minLength: 15, minTypes: 2, requiredTypes: ['digit'] } })).status).toBe(200);
    expect((await request('/admin/users', { user: 'admin', method: 'POST', body: { username: 'short', password: 'weak' } })).status).toBe(422);
    expect((await request('/admin/password-policy', { user: 'admin', method: 'PUT', body: { minLength: 12, minTypes: 0, requiredTypes: [''] } })).status).toBe(422);
    expect((await request('/admin/password-policy', { user: 'alice', method: 'PUT', body: { minLength: 1, minTypes: 0, requiredTypes: [] } })).status).toBe(403);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.close();
  }
}, 30000);
