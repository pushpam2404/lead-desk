import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createMailer } from '../server/lib/mailer.js';

// Starts the API on a random port with a fresh in-memory database.
// Pass the db of another test server to run a second copy of the API, as Lambda does.
export async function startTestServer({ clock, db = openDb(':memory:') } = {}) {
  migrate(db);
  const app = createApp({ db, mailer: createMailer(db, { delayMs: 5 }), clock });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { method = 'GET', body, userId } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(userId ? { 'x-user-id': String(userId) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }

  return { db, request, close: () => new Promise((r) => server.close(r)) };
}

export function addUser(db, { id, role, team }) {
  db.prepare('INSERT INTO users (id, name, email, role, team) VALUES (?, ?, ?, ?, ?)').run(
    id,
    `User ${id}`,
    `user${id}@test.example`,
    role,
    team,
  );
}

// Applies migrations up to and including lastFile, to set up data as it was before a later one.
export function migrateThrough(db, lastFile) {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-'));
  for (const file of readdirSync('server/migrations')) {
    if (file <= lastFile) copyFileSync(join('server/migrations', file), join(dir, file));
  }
  migrate(db, dir);
  rmSync(dir, { recursive: true });
}
