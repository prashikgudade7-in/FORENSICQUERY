const timestampPattern = /\b(20\d{2}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})?|20\d{2}-\d{2}-\d{2})\b/
const signals = [
  { group: 'Authentication', polarity: 'positive', pattern: /\b(login successful|successful login|authenticated successfully|authentication succeeded)\b/i },
  { group: 'Authentication', polarity: 'negative', pattern: /\b(failed login|login failed|authentication failed|invalid password|authentication denied)\b/i },
  { group: 'Access control', polarity: 'positive', pattern: /\b(access granted|permission granted|authorized access|access allowed)\b/i },
  { group: 'Access control', polarity: 'negative', pattern: /\b(access denied|permission denied|unauthorized access|access forbidden)\b/i },
  { group: 'Service state', polarity: 'positive', pattern: /\b(service started|service running|system enabled|service enabled)\b/i },
  { group: 'Service state', polarity: 'negative', pattern: /\b(service stopped|service unavailable|system disabled|service disabled)\b/i },
]
const stopWords = new Set(['the','and','for','with','from','this','that','was','were','has','have','had','into','user','system','service','login','access','authentication','authenticated','failed','success','successful','failure','denied','granted','allowed','unauthorized','permission','enabled','disabled','started','stopped','running','unavailable'])
const MAX_TEXT_PER_RECORD = 50000
const MAX_ANALYSIS_LINES = 20000
const MAX_TIMELINE_EVENTS = 500
const MAX_CONTRADICTION_OBSERVATIONS = 500
const MAX_CONTRADICTION_COMPARISONS = 20000
const MAX_CONTRADICTION_PAIRS = 100

export function extractTimeline(records) {
  const events = []
  let linesProcessed = 0
  for (const record of records) {
    const lines = String(record.extracted_text || record.ocr_text || '').slice(0, MAX_TEXT_PER_RECORD).split(/\r?\n/)
    for (let index = 0; index < lines.length; index++) {
      if (++linesProcessed > MAX_ANALYSIS_LINES || events.length >= MAX_TIMELINE_EVENTS) break
      const line = lines[index]
      const match = line.match(timestampPattern)
      if (!match) continue
      const date = new Date(match[1].length === 10 ? `${match[1]}T00:00:00Z` : match[1])
      if (!Number.isFinite(date.getTime())) continue
      const description = line.replace(match[1], '').replace(/^\s*[-|,:;]+\s*/, '').trim()
      if (!description) continue
      events.push({
        timestamp: date.toISOString(),
        description: description.slice(0, 500),
        evidenceId: record.id,
        evidenceName: record.name,
        fileName: record.file_name,
        sha256: record.sha256,
        line: index + 1,
      })
    }
    if (linesProcessed > MAX_ANALYSIS_LINES || events.length >= MAX_TIMELINE_EVENTS) break
  }
  return events.sort((a, b) => a.timestamp.localeCompare(b.timestamp)).slice(0, MAX_TIMELINE_EVENTS)
}

function subjectTokens(text) {
  return new Set(text.toLowerCase().replace(timestampPattern, '').replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/).filter(token => token.length > 2 && !stopWords.has(token)))
}

function similarity(left, right) {
  const a = subjectTokens(left), b = subjectTokens(right)
  if (!a.size || !b.size) return 0
  const intersection = [...a].filter(token => b.has(token)).length
  return intersection / new Set([...a, ...b]).size
}

export function findPotentialContradictions(records) {
  const observations = []
  let linesProcessed = 0
  for (const record of records) {
    const lines = String(record.extracted_text || record.ocr_text || '').slice(0, MAX_TEXT_PER_RECORD).split(/\r?\n/)
    for (let index = 0; index < lines.length; index++) {
      if (++linesProcessed > MAX_ANALYSIS_LINES || observations.length >= MAX_CONTRADICTION_OBSERVATIONS) break
      const line = lines[index]
      for (const signal of signals) {
        if (signal.pattern.test(line)) observations.push({
          group: signal.group, polarity: signal.polarity, text: line.trim().slice(0, 500),
          evidenceId: record.id, evidenceName: record.name, fileName: record.file_name,
          sha256: record.sha256, line: index + 1,
        })
        if (observations.length >= MAX_CONTRADICTION_OBSERVATIONS) break
      }
    }
    if (linesProcessed > MAX_ANALYSIS_LINES || observations.length >= MAX_CONTRADICTION_OBSERVATIONS) break
  }
  const pairs = []
  let comparisons = 0
  for (let i = 0; i < observations.length; i++) {
    for (let j = i + 1; j < observations.length; j++) {
      if (++comparisons > MAX_CONTRADICTION_COMPARISONS) return pairs
      const a = observations[i], b = observations[j]
      if (a.group !== b.group || a.polarity === b.polarity) continue
      if (a.evidenceId === b.evidenceId && a.line === b.line) continue
      if (similarity(a.text, b.text) < 0.25) continue
      pairs.push({ category: a.group, reviewStatus: 'Potential conflict — manual review required', first: a, second: b })
      if (pairs.length >= MAX_CONTRADICTION_PAIRS) return pairs
    }
  }
  return pairs
}
