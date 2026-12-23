import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { startTestServer, addUser, migrateThrough } from './helpers.js';

const enquiry = { name: 'A', email: 'a@mail.example', message: 'Hi' };
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('tapping Send twice creates one lead and sends one email', async (ctx) => {
  const first = await startTestServer();
  ctx.after(first.close);
  const second = await startTestServer({ db: first.db });
  ctx.after(second.close);
  const options = { method: 'POST', body: { ...enquiry, submission_id: 'form-1' } };

  const taps = await Promise.all([first.request('/api/leads', options), second.request('/api/leads', options)]);
  const retry = await first.request('/api/leads', options);

  assert.equal(count(first.db, 'leads'), 1);
  assert.equal(count(first.db, 'outbox'), 1);
  assert.deepEqual([...taps, retry].map((r) => r.body.id), [1, 1, 1]);
});

test('enquiries without a submission id are never treated as duplicates', async (ctx) => {
  const t = await startTestServer();
  ctx.after(t.close);

  for (const submission_id of [undefined, undefined, '', '']) {
    const { status } = await t.request('/api/leads', { method: 'POST', body: { ...enquiry, submission_id } });
    assert.equal(status, 201);
  }

  assert.equal(count(t.db, 'leads'), 4);
  assert.equal(count(t.db, 'outbox'), 4);
});

test('existing duplicates are merged into the earliest lead', () => {
  const db = openDb();
  migrateThrough(db, '004_backfill_notes_content.sql');
  addUser(db, { id: 1, role: 'member', team: 'sales' });
  addUser(db, { id: 2, role: 'member', team: 'sales' });
  const insertLead = db.prepare("INSERT INTO leads (id, name, email, message, submission_id, owner_id) VALUES (?, 'A', 'a@mail.example', 'Hi', ?, ?)");
  const leads = [
    [1, 'owner on copy', null],
    [2, 'owner on copy', 1],
    [3, 'owner on both', 1],
    [4, 'owner on both', 2],
    [5, null, null],
    [6, null, null],
    [7, '', null],
    [8, '', null],
  ];
  for (const lead of leads) insertLead.run(...lead);
  const insertNote = db.prepare("INSERT INTO notes (id, lead_id, author_id, body, content) VALUES (?, ?, 1, 'Called', 'Called')");
  for (const [id, leadId] of [[1, 1], [2, 2], [3, 4], [4, 6]]) insertNote.run(id, leadId);

  migrate(db);

  const owners = db.prepare('SELECT id, owner_id FROM leads ORDER BY id').all().map((l) => [l.id, l.owner_id]);
  assert.deepEqual(owners, [[1, 1], [3, 1], [5, null], [6, null], [7, null], [8, null]]);
  const notes = db.prepare('SELECT id, lead_id FROM notes ORDER BY id').all().map((n) => [n.id, n.lead_id]);
  assert.deepEqual(notes, [[1, 1], [2, 1], [3, 3], [4, 6]]);
});
