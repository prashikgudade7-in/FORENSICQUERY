import { getStoredSession } from './auth.js'

async function request(path, method = 'GET', body) {
  const session = getStoredSession()
  if (!session?.access_token) throw new Error('Your session has expired. Please sign in again.')
  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error || 'The FORENSICQUERY API request failed.')
  return payload
}

const mapInvestigation = row => ({
  id: row.id,
  title: row.title,
  type: row.category,
  status: row.status,
  description: row.description || '',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})
const mapEvidence = row => ({
  id: row.id,
  caseId: row.investigation_id || '',
  name: row.name,
  type: row.evidence_type,
  source: row.source || '',
  description: row.description || '',
  integrity: row.integrity_label || 'Unverified',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  file: row.file_name ? { name: row.file_name, size: row.file_size || 0, type: row.mime_type || '', sha256: row.sha256 || '', hashedAt: row.created_at } : null,
})

export async function loadWorkspace() {
  const [cases, evidence] = await Promise.all([request('/api/investigations'), request('/api/evidence')])
  return { cases: (cases.investigations || []).map(mapInvestigation), evidence: (evidence.evidence || []).map(mapEvidence) }
}

export async function saveInvestigation(data, id) {
  const payload = { title: data.title, category: data.type, status: data.status, description: data.description, ...(id ? { id } : {}) }
  const result = await request('/api/investigations', id ? 'PATCH' : 'POST', payload)
  if (!result.investigation) throw new Error('The investigation was not saved. Check access permissions and try again.')
  return mapInvestigation(result.investigation)
}

export async function deleteInvestigation(id) {
  return request('/api/investigations', 'DELETE', { id })
}

export async function saveEvidence(data, id) {
  const payload = {
    name: data.name,
    evidence_type: data.type,
    investigation_id: data.caseId || null,
    source: data.source,
    description: data.description,
    sha256: data.file?.sha256 || null,
    file_name: data.file?.name || null,
    file_size: data.file?.size ?? null,
    mime_type: data.file?.type || null,
    ...(id ? { id } : {}),
  }
  const result = await request('/api/evidence', id ? 'PATCH' : 'POST', payload)
  if (!result.evidence) throw new Error('The evidence record was not saved. Check access permissions and try again.')
  return mapEvidence(result.evidence)
}

export async function archiveEvidence(id) {
  return request('/api/evidence', 'DELETE', { id })
}
