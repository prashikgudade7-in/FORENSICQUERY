import { getCsrfToken, refreshSession } from './auth.js'

async function request(path, method = 'GET', body) {
  const send = async () => {
    const headers = {}
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers['X-CSRF-Token'] = await getCsrfToken()
    return fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }
  let response = await send()
  if (response.status === 401) {
    try {
      const session = await refreshSession()
      if (session?.user) response = await send()
    } catch { /* Preserve the original API authentication error. */ }
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) { const error = new Error(payload.error || 'The FORENSICQUERY API request failed.'); error.status = response.status; throw error }
  return payload
}

const mapInvestigation = row => ({
  id: row.id, title: row.title, type: row.category, status: row.status,
  description: row.description || '', createdAt: row.created_at, updatedAt: row.updated_at,
})
const mapEvidence = row => ({
  id: row.id, caseId: row.investigation_id || '', name: row.name,
  type: row.evidence_type, source: row.source || '', description: row.description || '',
  integrity: row.integrity_label || 'Unverified', uploadStatus: row.upload_status || 'metadata_only', processingStatus: row.processing_status || 'not_processed', createdAt: row.created_at, updatedAt: row.updated_at,
  file: row.file_name ? { name: row.file_name, size: row.file_size || 0, type: row.mime_type || '', sha256: row.sha256 || '', hashedAt: row.file_verified_at || row.created_at, extractedText: row.ocr_text || row.extracted_text || '', nativeExtractedText: row.extracted_text || '', ocrStatus: row.ocr_status || 'not_run', extractionMethod: row.extraction_method || 'native' } : null,
})

export async function loadWorkspace() {
  const [cases, evidence, audit] = await Promise.all([
    request('/api/investigations'), request('/api/evidence'), request('/api/audit'),
  ])
  const activity = (audit.events || []).map(event => ({
    id: event.id,
    title: ({ registered: 'Evidence registered', viewed: 'Evidence viewed', processed: 'Evidence processed', exported: 'Evidence exported', hash_checked: 'Evidence integrity checked', transferred: 'Evidence transferred', note_added: 'Evidence note added', archived: 'Evidence archived', metadata_updated: 'Evidence metadata updated', created: 'Investigation created', updated: 'Investigation updated', deleted: 'Investigation deleted', report_generated: 'Report generated' })[event.event_type] || 'Workspace activity',
    detail: typeof event.details?.note === 'string'
      ? event.details.note
      : (typeof event.details?.title === 'string'
        ? event.details.title
        : (event.event_type === 'report_generated'
          ? `Investigations: ${event.details?.investigation_count ?? 0} · Evidence: ${event.details?.evidence_count ?? 0}`
          : (event.details?.target_investigation_id || event.event_type.replaceAll('_', ' ')))),
    time: event.created_at,
    evidenceId: event.evidence_id,
    investigationId: event.investigation_id,
    actorId: event.actor_id,
    chainSequence: event.chain_sequence ?? null,
    previousEventHash: event.previous_event_hash || null,
    eventHash: event.event_hash || null,
  }))
  return { cases: (cases.investigations || []).map(mapInvestigation), evidence: (evidence.evidence || []).map(mapEvidence), activity }
}
export async function saveInvestigation(data, id) {
  const result = await request('/api/investigations', id ? 'PATCH' : 'POST', {
    title: data.title, category: data.type, status: data.status, description: data.description, ...(id ? { id } : {}),
  })
  if (!result.investigation) throw new Error('The investigation was not saved. Check access permissions and try again.')
  return { ...mapInvestigation(result.investigation), auditRecorded: result.audit_recorded !== false }
}
export async function deleteInvestigation(id) { return request('/api/investigations', 'DELETE', { id }) }
export async function saveEvidence(data, id) {
  const result = await request('/api/evidence', id ? 'PATCH' : 'POST', {
    name: data.name, evidence_type: data.type, investigation_id: data.caseId || null,
    source: data.source, description: data.description, ...(id ? { id } : {}),
  })
  if (!result.evidence) throw new Error('The evidence record was not saved. Check access permissions and try again.')
  return { ...mapEvidence(result.evidence), auditRecorded: result.audit_recorded !== false }
}
export async function archiveEvidence(id) { return request('/api/evidence', 'DELETE', { id }) }

export async function createEvidenceUpload(data) {
  return request('/api/evidence/upload-intent', 'POST', {
    name: data.name, evidence_type: data.type, investigation_id: data.caseId || null,
    source: data.source, description: data.description,
    file_name: data.uploadFile.name, file_size: data.uploadFile.size, mime_type: data.uploadFile.type,
  })
}
export async function finalizeEvidenceUpload(id) {
  const result = await request('/api/evidence/finalize', 'POST', { id })
  if (!result.evidence) throw new Error('The uploaded file could not be verified.')
  return { ...mapEvidence(result.evidence), auditRecorded: result.audit_recorded !== false }
}
export async function getEvidenceDownload(id, purpose = 'download') {
  return request('/api/evidence/download', 'POST', { id, purpose })
}

export async function getEvidenceTextPreview(id) {
  const params = new URLSearchParams({ id })
  return request('/api/evidence/preview-text?' + params.toString())
}

export async function runEvidenceOcr(id) {
  return request('/api/evidence/ocr', 'POST', { id, external_processing_consent: true })
}

export async function verifyEvidenceIntegrity(id) {
  return request('/api/evidence/verify', 'POST', { id })
}

export async function verifyEvidenceChain() {
  return request('/api/evidence/chain-verify', 'POST', {})
}

export async function processEvidence(id) {
  return request('/api/evidence/process', 'POST', { id })
}
export async function searchEvidence(query) {
  const params = new URLSearchParams({ q: query })
  return request('/api/evidence/search?' + params.toString())
}
export async function askEvidence(question) {
  return request('/api/ask', 'POST', { question })
}

export async function loadTimeline() {
  return request('/api/analysis/timeline')
}
export async function loadContradictions() {
  return request('/api/analysis/contradictions')
}

export async function recordReportGeneration(counts) {
  return request('/api/reports/audit', 'POST', counts)
}
