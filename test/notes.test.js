import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, migrate } from '../server/db.js';
import { startTestServer, addUser, migrateThrough } from './helpers.js';

test('notes written before the content column was added are still shown', async (ctx) => {
  const db = openDb();

  // Same order as production: the old note exists before 003 runs, the edited one is newer.
  migrateThrough(db, '002_notes.sql');
  addUser(db, { id: 1, role: 'admin', team: 'sales' });
  db.exec("INSERT INTO leads (id, name, email, message) VALUES (1, 'A', 'a@mail.example', 'Hi')");
  db.exec("INSERT INTO notes (id, lead_id, author_id, body) VALUES (1, 1, 1, 'Old note')");
  migrateThrough(db, '003_notes_content.sql');
  db.exec("INSERT INTO notes (id, lead_id, author_id, body, content) VALUES (2, 1, 1, 'Plain', 'Formatted')");
  migrate(db);

  const t = await startTestServer({ db });
  ctx.after(t.close);
  const { body } = await t.request('/api/leads/1', { userId: 1 });

  const texts = Object.fromEntries(body.notes.map((n) => [n.id, n.text]));
  assert.deepEqual(texts, { 1: 'Old note', 2: 'Formatted' });
});

test('seeded notes have text', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-'));
  ctx.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, 'seed.db');
  execFileSync(process.execPath, ['server/seed.js'], { env: { ...process.env, DB_PATH: path } });

  const db = openDb(path);
  ctx.after(() => db.close());
  const { total, empty } = db.prepare('SELECT COUNT(*) AS total, COUNT(*) - COUNT(content) AS empty FROM notes').get();

  assert.ok(total > 0);
  assert.equal(empty, 0);
});
