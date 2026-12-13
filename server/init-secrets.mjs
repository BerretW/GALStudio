import { randomBytes } from 'node:crypto';
import { chmod, mkdir, open, readFile } from 'node:fs/promises';

const directory = '/run/galstudio-secrets';
await mkdir(directory, { recursive: true, mode: 0o700 });
await chmod(directory, 0o755);

for (const [name, value] of [
  ['postgres_password', randomBytes(48).toString('base64url')],
  ['session_secret', randomBytes(48).toString('hex')],
]) {
  const path = `${directory}/${name}`;
  try {
    const file = await open(path, 'wx', 0o444);
    await file.writeFile(value, 'utf8');
    await file.close();
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

const [password, sessionSecret] = await Promise.all([
  readFile(`${directory}/postgres_password`, 'utf8'),
  readFile(`${directory}/session_secret`, 'utf8'),
]);
if (!password.trim() || sessionSecret.trim().length < 64) {
  throw new Error('Persistent application secrets are missing or incomplete.');
}
