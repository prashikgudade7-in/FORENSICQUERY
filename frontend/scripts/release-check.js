import { readdir, readFile, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(frontendRoot, '..')

async function walk(directory) {
  const found = []
  let entries
  try { entries = await readdir(directory, { withFileTypes: true }) } catch { return found }
  for (const entry of entries) {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) found.push(...await walk(full))
    else found.push(full)
  }
  return found
}

async function exists(file) {
  try { await access(file); return true } catch { return false }
}

export async function collectReleaseStatus(root = repoRoot) {
  const errors = []
  const warnings = []
  const frontend = path.join(root, 'frontend')
  const requiredFiles = [
    'api/[...path].js',
    'server/routes/evidence/preview-text.js',
    'server/routes/evidence/ocr.js',
    'server/routes/evidence/verify.js',
    'server/routes/evidence/chain-verify.js',
    'server/routes/analysis/timeline.js',
    'server/routes/analysis/contradictions.js',
    'server/routes/reports/audit.js',
    'src/lib/auth.js',
    'src/lib/data.js',
    '.env.example',
    'package-lock.json',
    'vercel.json',
    'vite.config.js',
  ]
  for (const file of requiredFiles) {
    if (!await exists(path.join(frontend, file))) errors.push(`Missing required release file: frontend/${file}`)
  }

  const migrationDirectory = path.join(root, 'supabase', 'migrations')
  const requiredMigrations = [
    '20261226000300_security_controls.sql',
    '20261226000400_evidence_object_lifecycle.sql',
    '20261226000500_document_search.sql',
    '20261226000600_investigation_audit.sql',
    '20261226000700_audit_event_types.sql',
    '20261226000800_report_audit.sql',
    '20261226000900_user_scoped_rate_limits.sql',
    '20261226131623_persist_evidence_text_extracts.sql',
    '20261226165000_atomic_evidence_registration.sql',
    '20261226170000_ocr_chain_of_custody.sql',
  ]
  for (const file of requiredMigrations) {
    if (!await exists(path.join(migrationDirectory, file))) errors.push(`Missing required database migration: supabase/migrations/${file}`)
  }

  const apiFiles = await walk(path.join(frontend, 'api'))
  const entryRoutes = apiFiles.filter(file => file.endsWith('.js') && !file.split(path.sep).includes('_lib'))
  if (entryRoutes.length !== 1 || path.basename(entryRoutes[0] || '') !== '[...path].js') {
    errors.push(`Expected one Vercel catch-all API entrypoint; found ${entryRoutes.map(file => path.relative(frontend, file)).join(', ') || 'none'}`)
  }

  let vercel
  try { vercel = JSON.parse(await readFile(path.join(frontend, 'vercel.json'), 'utf8')) }
  catch { errors.push('frontend/vercel.json is not valid JSON') }
  if (vercel) {
    if (!vercel.regions?.includes('bom1')) errors.push('Vercel functions must target the configured Mumbai region bom1')
    const headers = (vercel.headers || []).flatMap(group => group.headers || [])
    const csp = headers.find(header => header.key?.toLowerCase() === 'content-security-policy')?.value || ''
    for (const directive of ["object-src 'none'", "frame-ancestors 'none'", "connect-src 'self'", "img-src 'self' data: blob: https://*.supabase.co", "media-src 'self' blob: https://*.supabase.co", "frame-src 'self' https://*.supabase.co"]) {
      if (!csp.includes(directive)) errors.push(`Content-Security-Policy is missing ${directive}`)
    }
    if (!(vercel.rewrites || []).some(rule => rule.destination === '/index.html')) errors.push('Vercel SPA fallback rewrite is missing')
  }

  let vite
  try { vite = await readFile(path.join(frontend, 'vite.config.js'), 'utf8') }
  catch { vite = '' }
  if (!/sourcemap:\s*false/.test(vite)) errors.push('Vite production source maps must remain disabled')

  let envExample
  try { envExample = await readFile(path.join(frontend, '.env.example'), 'utf8') }
  catch { envExample = '' }
  for (const name of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'APP_ORIGIN', 'OCR_SPACE_API_KEY', 'AI_GATEWAY_ENABLED']) {
    if (!new RegExp(`^\\s*${name}=`, 'm').test(envExample)) errors.push(`Missing ${name} in frontend/.env.example`)
  }

  const clientFiles = await walk(path.join(frontend, 'src'))
  for (const file of clientFiles.filter(file => /\.(?:js|jsx|ts|tsx)$/.test(file))) {
    const source = await readFile(file, 'utf8')
    if (/SUPABASE_SERVICE_ROLE_KEY|service_role/i.test(source)) {
      errors.push(`Privileged Supabase credential reference found in browser source: ${path.relative(frontend, file)}`)
    }
  }

  const migrationFiles = await walk(migrationDirectory)
  if (!migrationFiles.some(file => path.basename(file).startsWith('20261226122249_'))) {
    if (!await exists(path.join(root, 'supabase', 'config.jsonc')) && !await exists(path.join(root, 'supabase', 'config.toml'))) warnings.push('Supabase CLI project configuration is absent; initialize the project before fetching remote migration history.')
  warnings.push('Remote baseline migration 20261226122249 is absent locally; use supabase migration fetch --remote to recover the applied file before applying release migrations.')
  }
  warnings.push('Local migrations 20261226000300 through 20261226000900 are timestamped before the remote 20261226122249 baseline but depend on its tables; re-sequence these pending migrations after the applied baseline before pushing.')
  warnings.push('Live database schema, Supabase Auth MFA settings, Vercel environment values, and production deployment require separate live verification.')
  warnings.push('OCR_SPACE_API_KEY and AI Gateway are optional; those integrations remain disabled until configured and explicitly enabled.')

  return { errors, warnings }
}

async function main() {
  const status = await collectReleaseStatus()
  if (status.errors.length) {
    for (const error of status.errors) process.stderr.write(`ERROR: ${error}\\n`)
    process.exitCode = 1
  } else {
    process.stdout.write('Static production-release checks passed.\\n')
  }
  for (const warning of status.warnings) process.stdout.write(`RELEASE GATE: ${warning}\\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { process.stderr.write(`${error.stack || error}\\n`); process.exitCode = 1 })
}
