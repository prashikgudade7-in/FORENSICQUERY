const TIMELINE_PATTERNS = [
  { regex: /\b(20\d{2})-(0[1-9]|1[0-2])-([0-2]\d|3[01])\b/g, build: match => new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) },
  { regex: /\b([0-2]?\d|3[01])\/(0?[1-9]|1[0-2])\/(20\d{2})\b/g, build: match => new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]))) },
  { regex: /\b([0-2]?\d|3[01])\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(20\d{2})\b/gi, build: match => { const month = new Date(Date.parse(match[2] + ' 1, 2000')).getMonth(); return new Date(Date.UTC(Number(match[3]), month, Number(match[1]))) } },
]
const TOPIC_STOPWORDS = new Set(['the','and','for','with','from','that','this','was','were','are','is','has','have','had','user','account','system','event','status','login','access','authentication','authorization','authorisation','connection','file','record','evidence','request','server','client','success','successful','failed','failure','denied','granted','enabled','disabled','created','deleted','refused','established'])
const CONFLICT_RULES = [
  { key:'authentication', label:'Authentication outcome', positive:/\b(login successful|successful login|authenticated successfully|authentication succeeded)\b/i, negative:/\b(failed login|login failed|authentication failed|invalid password|unauthori[sz]ed login)\b/i },
  { key:'access', label:'Access decision', positive:/\b(access granted|permission granted|authorized|authorised|allowed)\b/i, negative:/\b(access denied|permission denied|forbidden|\b403\b|blocked)\b/i },
  { key:'account-state', label:'Account state', positive:/\b(account enabled|account active|user enabled)\b/i, negative:/\b(account disabled|account inactive|user disabled)\b/i },
  { key:'connection', label:'Connection outcome', positive:/\b(connection established|connected successfully)\b/i, negative:/\b(connection refused|connection failed|unable to connect)\b/i },
]
function validDate(date, match) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime()) || date.getUTCFullYear() < 2000 || date.getUTCFullYear() > 2099) return false
  let year, month, day
  if (/^20\d{2}-/.test(match[0])) { year = Number(match[1]); month = Number(match[2]); day = Number(match[3]) }
  else if (match[0].includes('/')) { day = Number(match[1]); month = Number(match[2]); year = Number(match[3]) }
  else { day = Number(match[1]); month = new Date(Date.parse(match[2] + ' 1, 2000')).getMonth() + 1; year = Number(match[3]) }
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
}
function datesInLine(line) {
  const found = []
  for (const pattern of TIMELINE_PATTERNS) {
    pattern.regex.lastIndex = 0
    let match
    while ((match = pattern.regex.exec(line)) !== null) {
      const date = pattern.build(match)
      if (validDate(date, match)) found.push({ date: date.toISOString().slice(0, 10), index: match.index, length: match[0].length })
    }
  }
  return found.sort((a, b) => a.index - b.index)
}
export function buildEvidenceTimeline(evidence = []) {
  return evidence.flatMap(item => {
    const text = item.file?.extractedText || ''
    return text.split(/\r?\n/).flatMap((line, index) => datesInLine(line).map(found => ({
      date: found.date, evidenceId: item.id, evidenceName: item.name, caseId: item.caseId || '',
      line: index + 1, excerpt: line.trim().slice(0, 400), dateText: line.slice(found.index, found.index + found.length),
    })))
  }).sort((a, b) => a.date.localeCompare(b.date) || a.evidenceName.localeCompare(b.evidenceName) || a.line - b.line).slice(0, 250)
}
function topicTerms(line) {
  return new Set((line.toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || []).filter(word => !TOPIC_STOPWORDS.has(word)))
}
export function findPotentialConflicts(evidence = []) {
  const statements = evidence.flatMap(item => {
    const text = item.file?.extractedText || ''
    return text.split(/\r?\n/).flatMap((line, index) => CONFLICT_RULES.flatMap(rule => {
      const positive = rule.positive.test(line)
      const negative = rule.negative.test(line)
      if (!positive && !negative) return []
      return [{ item, line: line.trim().slice(0, 400), lineNumber: index + 1, rule, polarity: positive && negative ? 'mixed' : positive ? 'positive' : 'negative', topics: topicTerms(line), dates: datesInLine(line).map(x => x.date) }]
    }))
  }).slice(0, 500)
  const conflicts = []
  for (let i = 0; i < statements.length; i++) {
    for (let j = i + 1; j < statements.length; j++) {
      const a = statements[i], b = statements[j]
      if (a.item.id === b.item.id || (a.item.caseId || '') !== (b.item.caseId || '') || a.rule.key !== b.rule.key || a.polarity === b.polarity || a.polarity === 'mixed' || b.polarity === 'mixed') continue
      const shared = [...a.topics].filter(term => b.topics.has(term))
      if (!shared.length) continue
      conflicts.push({
        category: a.rule.label, investigationId: a.item.caseId || '',
        left: { id:a.item.id, name:a.item.name, line:a.lineNumber, excerpt:a.line, date:a.dates[0] || null, polarity:a.polarity },
        right: { id:b.item.id, name:b.item.name, line:b.lineNumber, excerpt:b.line, date:b.dates[0] || null, polarity:b.polarity },
        sharedTerms: shared.slice(0, 6),
      })
    }
  }
  return conflicts.slice(0, 100)
}
