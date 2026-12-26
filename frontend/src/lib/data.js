import { restoreSession } from './auth.js'
const csrf = { 'X-FQ-CSRF': '1' }
let refreshing = null
async function request(path,method='GET',body,retried=false){
  const response=await fetch(path,{
    method,credentials:'same-origin',
    headers:{...(body?{'Content-Type':'application/json'}:{}),...(['POST','PATCH','DELETE'].includes(method)?csrf:{})},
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
const mapEvidence=row=>({id:row.id,caseId:row.investigation_id||'',name:row.name,type:row.evidence_type,source:row.source||'',description:row.description||'',integrity:row.integrity_label||'Unverified',createdAt:row.created_at,updatedAt:row.updated_at,file:row.file_name?{name:row.file_name,size:row.file_size||0,type:row.mime_type||'',sha256:row.sha256||'',hashedAt:row.created_at}:null})
export async function loadWorkspace(){
  const [cases,evidence]=await Promise.all([request('/api/investigations'),request('/api/evidence')])
  return {cases:(cases.investigations||[]).map(mapInvestigation),evidence:(evidence.evidence||[]).map(mapEvidence)}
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
    sha256:data.file?.sha256||null,file_name:data.file?.name||null,file_size:data.file?.size??null,mime_type:data.file?.type||null,...(id?{id}:{})
  })
  if(!result.evidence)throw new Error('Evidence not found or access denied.')
  return mapEvidence(result.evidence)
}
export async function archiveEvidence(id){return request('/api/evidence','DELETE',{id})}
