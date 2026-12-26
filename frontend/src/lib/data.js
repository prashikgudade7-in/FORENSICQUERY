import { restoreSession } from './auth.js'
const csrf = { 'X-FQ-CSRF': '1' }
let refreshing = null
async function request(path,method='GET',body,retried=false){
  const response=await fetch(path,{
    method,credentials:'same-origin',
    headers:{...csrf,...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),
  })
  const payload=await response.json().catch(()=>({}))
  if(response.status===401&&!retried){
    refreshing=refreshing||restoreSession().finally(()=>{refreshing=null})
    await refreshing
    return request(path,method,body,true)
  }
  if(!response.ok)throw new Error(payload.error||'The FORENSICQUERY API request failed.')
  return payload
}
const mapInvestigation=row=>({id:row.id,title:row.title,type:row.category,status:row.status,description:row.description||'',createdAt:row.created_at,updatedAt:row.updated_at})
const mapEvidence=row=>({id:row.id,caseId:row.investigation_id||'',name:row.name,type:row.evidence_type,source:row.source||'',description:row.description||'',integrity:row.integrity_label||'Unverified',createdAt:row.created_at,updatedAt:row.updated_at,file:row.file_name?{name:row.file_name,size:row.file_size||0,type:row.mime_type||'',sha256:row.sha256||'',storagePath:row.storage_path||'',extractedText:row.ocr_text||row.extracted_text||'',nativeExtractedText:row.extracted_text||'',ocrStatus:row.ocr_status||'not_run',extractionMethod:row.extraction_method||'native',hashedAt:row.created_at}:null})
export async function loadAuditEvents(){
  const result=await request('/api/evidence-events')
  return (result.events||[]).map(row=>({id:row.id,evidenceId:row.evidence_id||null,actorId:row.actor_id||null,type:row.event_type,details:row.details||{},createdAt:row.created_at,chainSequence:row.chain_sequence??null,previousEventHash:row.previous_event_hash||null,eventHash:row.event_hash||null}))
}
export async function loadWorkspace(){
  const [cases,evidence,auditEvents]=await Promise.all([request('/api/investigations'),request('/api/evidence'),loadAuditEvents()])
  return {cases:(cases.investigations||[]).map(mapInvestigation),evidence:(evidence.evidence||[]).map(mapEvidence),auditEvents}
}
export async function saveInvestigation(data,id){
  const result=await request('/api/investigations',id?'PATCH':'POST',{title:data.title,category:data.type,status:data.status,description:data.description,...(id?{id}:{})})
  if(!result.investigation)throw new Error('Investigation not found or access denied.')
  return mapInvestigation(result.investigation)
}
export async function deleteInvestigation(id){return request('/api/investigations','DELETE',{id})}
export async function saveEvidence(data,id){
  const result=await request('/api/evidence',id?'PATCH':'POST',{
    name:data.name,evidence_type:data.type,investigation_id:data.caseId||null,source:data.source,description:data.description,
    sha256:data.file?.sha256||null,file_name:data.file?.name||null,file_size:data.file?.size??null,mime_type:data.file?.type||(data.file?.name?MIME_BY_EXTENSION[data.file.name.split('.').pop()?.toLowerCase()]:null)||null,...(id?{id}:{})
  })
  if(!result.evidence)throw new Error('Evidence not found or access denied.')
  return mapEvidence(result.evidence)
}
export async function archiveEvidence(id){return request('/api/evidence','DELETE',{id})}

const MIME_BY_EXTENSION = {
  pdf:'application/pdf',txt:'text/plain',log:'text/plain',csv:'text/csv',json:'application/json',
  jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',wav:'audio/wav',mp3:'audio/mpeg',
  mp4:'video/mp4',zip:'application/zip',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
export async function uploadEvidenceFile(id,file){
  const extension = file.name.split('.').pop()?.toLowerCase()
  const mime = MIME_BY_EXTENSION[extension]
  if(!mime) throw new Error('Unsupported file extension.')
  const send = () => fetch('/api/evidence-file',{
    method:'POST',credentials:'same-origin',
    headers:{...csrf,'X-FQ-Evidence-Id':id,'X-FQ-File-Name':encodeURIComponent(file.name),'Content-Type':mime},
    body:file,
  })
  let response = await send()
  if(response.status===401){
    refreshing=refreshing||restoreSession().finally(()=>{refreshing=null})
    await refreshing
    response=await send()
  }
  const payload=await response.json().catch(()=>({}))
  if(!response.ok) throw new Error(payload.error||'Evidence file upload failed.')
  return payload.file
}
export async function getEvidenceDownload(id){
  const result=await request('/api/evidence-download','POST',{id})
  return result
}

export async function runEvidenceOcr(id){return request('/api/evidence-ocr','POST',{id})}
export async function verifyEvidenceIntegrity(id){return request('/api/evidence-verify','POST',{id})}

export async function getMfaStatus(){return request('/api/mfa')}
export async function mfaAction(action,payload={}){return request('/api/mfa','POST',{action,...payload})}
export async function removeMfaFactor(factorId){return request('/api/mfa','DELETE',{action:'unenroll',factorId})}

export async function verifyEvidenceChain(){return request('/api/evidence-chain-verify','POST',{})}
