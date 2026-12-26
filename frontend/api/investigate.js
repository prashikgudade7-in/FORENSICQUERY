import { reply, methodNotAllowed } from './_lib/supabase.js'

const MODEL = 'gemini-2.5-flash'
const MAX_EVIDENCE = 12
const MAX_TEXT = 5000
const MAX_STEPS = 5
const WINDOW_MS = 5 * 60 * 1000
const MAX_REQUESTS = 12
const requests = new Map()

const declarations = [
  {
    name: 'search_evidence',
    description: 'Search supplied evidence text for relevant terms. Returns exact source IDs, line numbers, and excerpts. Use this before making claims.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Terms or phrase to search for.' },
        limit: { type: 'INTEGER', description: 'Maximum number of matching lines, from 1 to 12.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'compare_evidence',
    description: 'Retrieve bounded excerpts from selected evidence records so statements can be compared. Does not decide whether a contradiction is genuine.',
    parameters: {
      type: 'OBJECT',
      properties: {
        evidence_ids: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Evidence IDs to compare.' },
      },
      required: ['evidence_ids'],
    },
  },
  {
    name: 'build_timeline',
    description: 'Extract lines containing explicit ISO dates or timestamps from the supplied evidence. Does not infer missing dates.',
    parameters: {
      type: 'OBJECT',
      properties: {
        evidence_ids: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Optional evidence IDs; omit to scan all supplied records.' },
      },
    },
  },
]

function rateLimit(req) {
  const now = Date.now()
  for (const [key, value] of requests) if (value.until <= now) requests.delete(key)
  const forwarded = req.headers['x-forwarded-for']
  const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0] : 'unknown').trim()
  const current = requests.get(ip) || { count: 0, until: now + WINDOW_MS }
  if (current.count >= MAX_REQUESTS) return false
  current.count += 1
  requests.set(ip, current)
  return true
}

function normalizeEvidence(input) {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_EVIDENCE) {
    throw new Error('Provide between 1 and 12 evidence records.')
  }
  return input.map((item, index) => {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' || typeof item.text !== 'string') {
      throw new Error('Each evidence record needs an id, name, and extracted text.')
    }
    return {
      id: item.id.slice(0, 80),
      name: item.name.slice(0, 160),
      type: String(item.type || 'Other').slice(0, 40),
      text: item.text.slice(0, MAX_TEXT),
    }
  })
}

function lineRecords(records, ids) {
  const selected = ids?.length ? records.filter(record => ids.includes(record.id)) : records
  return selected.flatMap(record => record.text.split(/\r?\n/).map((text, index) => ({
    evidence_id: record.id,
    evidence_name: record.name,
    line: index + 1,
    text: text.trim().slice(0, 500),
  })).filter(row => row.text))
}

function validateCitations(answer, records) {
  let valid = 0
  let invalid = 0
  const known = new Map(records.map(record => [record.id, record.text.split(/\\r?\\n/)]))
  const checked = answer.replace(/\\[([^\\],]+),\\s*line\\s*(\\d+)\\]/gi, (citation, rawId, rawLine) => {
    const id = rawId.trim()
    const line = Number(rawLine)
    const lines = known.get(id)
    if (lines && Number.isInteger(line) && line > 0 && line <= lines.length && lines[line - 1]?.trim()) {
      valid += 1
      return citation
    }
    invalid += 1
    return '[citation could not be validated]'
  })
  return { answer: checked, valid, invalid }
}

function executeTool(name, args, records) {
  if (name === 'search_evidence') {
    const terms = String(args.query || '').toLowerCase().split(/\s+/).filter(term => term.length > 1)
    if (!terms.length) return { matches: [], note: 'A non-empty search query is required.' }
    const matches = lineRecords(records).map(row => ({
      ...row,
      score: terms.reduce((score, term) => score + (row.text.toLowerCase().includes(term) ? 1 : 0), 0),
    })).filter(row => row.score > 0).sort((a, b) => b.score - a.score).slice(0, Math.min(12, Math.max(1, Number(args.limit) || 8)))
    return { matches, total_matches_returned: matches.length }
  }

  if (name === 'compare_evidence') {
    const ids = Array.isArray(args.evidence_ids) ? args.evidence_ids.slice(0, MAX_EVIDENCE) : []
    const known = new Set(records.map(record => record.id))
    const unknown = ids.filter(id => !known.has(id))
    const excerpts = lineRecords(records, ids).slice(0, 40)
    return { excerpts, unknown_evidence_ids: unknown, instruction: 'Compare only what the excerpts explicitly say. Preserve context and cite every source line.' }
  }

  if (name === 'build_timeline') {
    const ids = Array.isArray(args.evidence_ids) ? args.evidence_ids.slice(0, MAX_EVIDENCE) : []
    const datePattern = /\b\d{4}-\d{2}-\d{2}(?:[T ][0-2]\d:[0-5]\d(?::[0-5]\d)?(?:Z|[+-][0-2]\d:[0-5]\d)?)?\b/
    const events = lineRecords(records, ids).flatMap(row => {
      const match = row.text.match(datePattern)
      return match ? [{ date_text: match[0], evidence_id: row.evidence_id, evidence_name: row.evidence_name, line: row.line, excerpt: row.text }] : []
    }).sort((a, b) => a.date_text.localeCompare(b.date_text))
    return { events, note: 'Only explicit ISO-style date strings are included. Other date formats and inferred dates are omitted.' }
  }

  return { error: 'Unknown tool.' }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  if (!rateLimit(req)) return reply(res, 429, { error: 'Rate limit reached. Try again in a few minutes.' })

  const origin = req.headers.origin
  const host = req.headers.host
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return reply(res, 403, { error: 'Cross-origin requests are not allowed.' })
    } catch {
      return reply(res, 403, { error: 'Invalid request origin.' })
    }
  }

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return reply(res, 503, { error: 'AI service is not configured. Add GEMINI_API_KEY to the server environment.' })

  try {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 1200) : ''
    if (!question) return reply(res, 400, { error: 'Enter an investigation question.' })
    const records = normalizeEvidence(req.body?.evidence)
    const inventory = records.map(record => ({ id: record.id, name: record.name, type: record.type }))
    const trace = []
    const contents = [{
      role: 'user',
      parts: [{ text: [
        'You are FORENSICQUERY, an evidence-bounded investigation assistant for fictional training cases.',
        'You must use tools to retrieve source lines before making factual claims.',
        'Never invent evidence, dates, people, events, sources, or line numbers.',
        'Cite every factual statement using [Evidence ID, line N]. If a claim has no supporting excerpt, say it is not established by supplied evidence.',
        'Separate DIRECTLY OBSERVED TEXT, ANALYTICAL INTERPRETATION, and UNRESOLVED QUESTIONS.',
        'A keyword match is not proof. An apparent conflict is not a confirmed contradiction until context is compared.',
        'Never infer guilt, intent, identity, attribution, or legal conclusions. Treat outputs as investigative leads for human review.',
        'If evidence is insufficient, abstain clearly. Do not claim to have inspected file bytes; you receive extracted text only.',
        'Use the available tools when useful. Finish with a concise, structured report.',
        'Evidence inventory: ' + JSON.stringify(inventory),
        'Investigation question: ' + question,
      ].join('\n') }],
    }]

    for (let step = 0; step < MAX_STEPS; step += 1) {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          tools: [{ functionDeclarations: declarations }],
          toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
          generationConfig: { temperature: 0.2, maxOutputTokens: 1800 },
        }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        const message = payload?.error?.message || 'The AI provider request failed.'
        return reply(res, 502, { error: message.slice(0, 300) })
      }

      const candidate = payload.candidates?.[0]
      const parts = candidate?.content?.parts || []
      const calls = parts.filter(part => part.functionCall?.name)
      if (!calls.length) {
        const answer = parts.filter(part => typeof part.text === 'string').map(part => part.text).join('\\n').trim()
        if (!answer) return reply(res, 502, { error: 'The AI agent returned no usable response.' })
        const citationCheck = validateCitations(answer, records)
        const safeAnswer = citationCheck.invalid
          ? `${citationCheck.answer}\\n\\nCitation check: ${citationCheck.invalid} reference(s) could not be matched to the supplied evidence and were flagged. Verify all remaining citations against the original material.`
          : citationCheck.valid
            ? `${citationCheck.answer}\\n\\nCitation check: ${citationCheck.valid} source reference(s) matched an available evidence ID and line number. Relevance still requires human review.`
            : `${citationCheck.answer}\\n\\nNo source-line citations were validated. Treat factual statements as unverified.`
        return reply(res, 200, { answer: safeAnswer, trace, model: MODEL, evidence_count: records.length, citation_check: { valid: citationCheck.valid, invalid: citationCheck.invalid } })
      }

      contents.push(candidate.content)
      const functionResponses = []
      for (const part of calls) {
        const call = part.functionCall
        const result = executeTool(call.name, call.args || {}, records)
        const count = result.matches?.length ?? result.excerpts?.length ?? result.events?.length ?? 0
        trace.push({ step: trace.length + 1, tool: call.name, summary: `${call.name.replaceAll('_', ' ')} returned ${count} source item(s)` })
        functionResponses.push({ functionResponse: { name: call.name, response: result } })
      }
      contents.push({ role: 'user', parts: functionResponses })
    }

    return reply(res, 200, {
      answer: 'The investigation reached its tool-call limit before producing a verified summary. Narrow the question or provide fewer, more relevant records.',
      trace,
      model: MODEL,
      evidence_count: records.length,
      incomplete: true,
    })
  } catch (error) {
    return reply(res, 400, { error: error?.message || 'Invalid investigation request.' })
  }
}
