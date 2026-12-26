import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('security migration adds actor_id before actor-scoped audit policy', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000300_security_controls.sql', import.meta.url), 'utf8')
  const actorColumn = sql.indexOf('add column if not exists actor_id')
  const actorPolicy = sql.indexOf('actor_id = (select auth.uid())')
  assert.notEqual(actorColumn, -1)
  assert.notEqual(actorPolicy, -1)
  assert.ok(actorColumn < actorPolicy, 'actor_id must exist before the policy references it')
  assert.match(sql, /alter column actor_id set not null/i)
})

test('security migration permits the audit event types emitted by the API', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000300_security_controls.sql', import.meta.url), 'utf8')
  for (const eventType of ['registered', 'viewed', 'exported', 'hash_checked', 'transferred', 'note_added', 'archived', 'metadata_updated']) {
    assert.match(sql, new RegExp("'" + eventType + "'"))
  }
})

test('evidence object lifecycle migration adds verification state and private size cap', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000400_evidence_object_lifecycle.sql', import.meta.url), 'utf8')
  assert.match(sql, /add column if not exists storage_path text unique/i)
  assert.match(sql, /upload_status in \('metadata_only','upload_pending','verified','rejected'\)/i)
  assert.match(sql, /file_size_limit = 6291456/i)
  assert.match(sql, /create policy "forensic_evidence_delete_own"/i)
})


test('evidence upload integrity labels stay within the release database constraint', async () => {
  const labels = await readFile(new URL('../../supabase/migrations/20261226000700_audit_event_types.sql', import.meta.url), 'utf8')
  const uploadIntent = await readFile(new URL('../server/routes/evidence/upload-intent.js', import.meta.url), 'utf8')
  const finalize = await readFile(new URL('../server/routes/evidence/finalize.js', import.meta.url), 'utf8')
  assert.ok(labels.includes("check (integrity_label in ('Unverified','Pending review','Verified','Mismatch'))"))
  assert.match(uploadIntent, /integrity_label: 'Pending review'/)
  assert.match(finalize, /integrity_label: 'Verified'/)
  assert.match(finalize, /integrity_label: 'Unverified'/)
  const allowed = new Set(['Unverified', 'Pending review', 'Verified', 'Mismatch'])
  const assignments = [...uploadIntent, ...finalize].join('\\n').match(/integrity_label:\\s*'([^']+)'/g) || []
  for (const assignment of assignments) assert.ok(allowed.has(assignment.match(/'([^']+)'/)[1]))
})

test('storage ownership survives evidence reassignment between investigations', async () => {
  const security = await readFile(new URL('../../supabase/migrations/20261226000300_security_controls.sql', import.meta.url), 'utf8')
  const lifecycle = await readFile(new URL('../../supabase/migrations/20261226000400_evidence_object_lifecycle.sql', import.meta.url), 'utf8')
  for (const sql of [security, lifecycle]) {
    assert.match(sql, /e\.id::text = \(storage\.foldername\(name\)\)\[3\]/)
    assert.match(sql, /e\.owner_id = \(select auth\.uid\(\)\)/)
    assert.doesNotMatch(sql, /coalesce\(e\.investigation_id::text, 'unlinked'\) = \(storage\.foldername\(name\)\)\[2\]/)
  }
})


test('evidence Storage policies bind access to the exact registered object path and lifecycle', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000400_evidence_object_lifecycle.sql', import.meta.url), 'utf8')
  assert.match(sql, /e\.storage_path = name/)
  assert.match(sql, /e\.upload_status = 'upload_pending'/)
  assert.match(sql, /e\.archived_at is null/)
  assert.match(sql, /e\.upload_status in \('upload_pending','verified'\)/)
  assert.match(sql, /drop policy if exists "forensic_evidence_read_own"/)
  assert.match(sql, /drop policy if exists "forensic_evidence_upload_own"/)
})


test('root release migrations include OCR event types and a one-time verified upload finalization path', async () => {
  const events = await readFile(new URL('../../supabase/migrations/20261226000700_audit_event_types.sql', import.meta.url), 'utf8')
  const chain = await readFile(new URL('../../supabase/migrations/20261226170000_ocr_chain_of_custody.sql', import.meta.url), 'utf8')
  for (const event of ['ocr_completed','ocr_no_text','integrity_check_passed','integrity_check_failed']) assert.match(events, new RegExp(`'${event}'`))
  assert.match(events, /'Mismatch'/)
  assert.match(chain, /set_evidence_event_chain/)
  assert.match(chain, /previous_event_hash/)
  assert.match(chain, /NEW\.upload_status = 'verified' AND NEW\.file_verified_at IS NOT NULL/)
  assert.match(chain, /prevent_evidence_event_mutation/)
})


test('search migration returns source-line locators for native and OCR text', async () => {
  const chain = await readFile(new URL('../../supabase/migrations/20261226170000_ocr_chain_of_custody.sql', import.meta.url), 'utf8')
  assert.match(chain, /line_number integer/)
  assert.match(chain, /extraction_method text/)
  assert.match(chain, /regexp_split_to_table/)
  assert.match(chain, /WITH ORDINALITY/)
  assert.match(chain, /source_kind IN \('native', 'ocr'\)/)
})


test('indexes evidence event actor foreign keys for audit query performance', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226170000_ocr_chain_of_custody.sql', import.meta.url), 'utf8')
  assert.match(sql, /create index if not exists evidence_events_actor_id_idx\s+on public\.evidence_events \(actor_id\)/i)
})
