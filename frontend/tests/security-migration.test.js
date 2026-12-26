import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('security migration adds actor_id before actor-scoped audit policy', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261226000300_security_controls.sql', import.meta.url), 'utf8')
  const actorColumn = sql.indexOf('add column if not exists actor_id')
  const actorPolicy = sql.indexOf('actor_id = (select auth.uid())')
  assert.notEqual(actorColumn, -1)
  assert.notEqual(actorPolicy, -1)
  assert.ok(actorColumn < actorPolicy, 'actor_id must exist before the policy references it')
  assert.match(sql, /alter column actor_id set not null/i)
})

test('security migration permits the audit event types emitted by the API', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261226000300_security_controls.sql', import.meta.url), 'utf8')
  for (const eventType of ['registered', 'viewed', 'exported', 'hash_checked', 'transferred', 'note_added', 'archived', 'metadata_updated']) {
    assert.match(sql, new RegExp("'" + eventType + "'"))
  }
})
