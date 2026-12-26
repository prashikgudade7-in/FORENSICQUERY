export function formatOcrResults(parsedResults = [], mimeType = 'application/pdf', maxCharacters = 200000) {
  const pages = (Array.isArray(parsedResults) ? parsedResults : []).map((page, index) => {
    const text = String(page?.ParsedText || '').replace(/\u0000/g, '').trim()
    if (!text) return ''
    return mimeType === 'application/pdf' ? `[Page ${index + 1}]\n${text}` : text
  }).filter(Boolean)
  return { text: pages.join('\n\n').slice(0, maxCharacters), pageCount: Array.isArray(parsedResults) ? parsedResults.length : 0 }
}
