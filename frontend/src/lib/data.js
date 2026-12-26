import { getCsrfToken } from './auth.js'

async function request(path, method = 'GET', body) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers['X-CSRF-Token'] = await getCsrfToken()
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error || 'The FORENSICQUERY API request failed.')
  return payload
}

const mapInvestigation = row => ({
  id: row.id, title: row.title, type: row.category, status: row.status,
  description: row.description || '', createdAt: row.created_at, updatedAt: row.updated_at,
})
const mapEvidence = row => ({
  id: row.id, caseId: row.investigation_id || '', name: row.name,
  type: row.evidence_type, source: row.source || '', description: row.description || '',
  integrity: row.integrity_label || 'Unverified', uploadStatus: row.upload_status || 'metadata_only', createdAt: row.created_at, updatedAt: row.updated_at,
  file: row.file_name ? { name: row.file_name, size: row.file_size || 0, type: row.mime_type || '', sha256: row.sha256 || '', hashedAt: row.created_at } : null,
})

export async function loadWorkspace() {
  const [cases, evidence] = await Promise.all([request('/api/investigations'), request('/api/evidence')])
  return { cases: (cases.investigations || []).map(mapInvestigation), evidence: (evidence.evidence || []).map(mapEvidence) }
}
export async function saveInvestigation(data, id) {
  const result = await request('/api/investigations', id ? 'PATCH' : 'POST', {
    title: data.title, category: data.type, status: data.status, description: data.description, ...(id ? { id } : {}),
  })
  if (!result.investigation) throw new Error('The investigation was not saved. Check access permissions and try again.')
  return mapInvestigation(result.investigation)
}
export async function deleteInvestigation(id) { return request('/api/investigations', 'DELETE', { id }) }
export async function saveEvidence(data, id) {
  const result = await request('/api/evidence', id ? 'PATCH' : 'POST', {
    name: data.name, evidence_type: data.type, investigation_id: data.caseId || null,
    source: data.source, description: data.description, sha256: data.file?.sha256 || null,
    file_name: data.file?.name || null, file_size: data.file?.size ?? null,
    mime_type: data.file?.type || null, ...(id ? { id } : {}),
  })
  if (!result.evidence) throw new Error('The evidence record was not saved. Check access permissions and try again.')
  return mapEvidence(result.evidence)
}
export async function archiveEvidence(id) { return request('/api/evidence', 'DELETE', { id }) }

export async function createEvidenceUpload(data) {
  return request('/api/evidence/upload-intent', 'POST', {
    name: data.name, evidence_type: data.type, investigation_id: data.caseId || null,
    source: data.source, description: data.description,
    file_name: data.file.name, file_size: data.file.size, mime_type: data.file.type,
  })
}
export async function finalizeEvidenceUpload(id) {
  const result = await request('/api/evidence/finalize', 'POST', { id })
  if (!result.evidence) throw new Error('The uploaded file could not be verified.')
  return mapEvidence(result.evidence)
}
export async function getEvidenceDownload(id) {
  return request('/api/evidence/download', 'POST', { id })
}
