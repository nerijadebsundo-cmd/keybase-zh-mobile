import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const DEFAULT_CLIENT = path.resolve(process.cwd(), '_upstream')
const clientDir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_CLIENT
const sharedDir = path.join(clientDir, 'shared')

const CORE_MODULES = [
  'constants/tabs.tsx',
  'router-v2',
  'login',
  'signup',
  'provision',
  'chat',
  'teams',
  'fs',
  'settings',
  'profile',
  'people',
  'devices',
  'common-adapters',
  'team-building',
  'incoming-share',
]

const UI_ATTRS = new Set([
  'label', 'title', 'subTitle', 'subtitle', 'placeholder', 'headerTitle',
  'description', 'confirmLabel', 'cancelLabel', 'buttonLabel', 'hintText',
  'prompt', 'text', 'emptyText', 'waitingText', 'header', 'actionLabel',
  'confirmText', 'cancelText', 'accessibilityLabel',
])

const OBJ_UI_PROPS = new Set([
  'label', 'title', 'subTitle', 'subtitle', 'placeholder', 'headerTitle',
  'description', 'confirmLabel', 'cancelLabel',
])

function walkFiles(entryPath, out = []) {
  if (!fs.existsSync(entryPath)) return out
  const st = fs.statSync(entryPath)
  if (st.isFile()) {
    out.push(entryPath)
    return out
  }
  for (const name of fs.readdirSync(entryPath)) {
    if (name === 'node_modules' || name === '__tests__' || name === 'stories') continue
    const full = path.join(entryPath, name)
    const fst = fs.statSync(full)
    if (fst.isDirectory()) {
      walkFiles(full, out)
    } else if (
      (name.endsWith('.tsx') || name.endsWith('.ts')) &&
      !name.endsWith('.d.ts') &&
      !name.endsWith('.test.ts') &&
      !name.endsWith('.test.tsx') &&
      !name.endsWith('.stories.tsx')
    ) {
      out.push(full)
    }
  }
  return out
}

function normalize(s) {
  return s.replace(/\s+/g, ' ').trim()
}

function isCandidateText(s) {
  if (!s || s.length < 2 || s.length > 180) return false
  if (!/[A-Za-z]/.test(s)) return false
  if (/^(https?:|mailto:|keybase:|iconfont-|tabs\.|\/|[a-z0-9_.-]+\.[a-z]{2,4}$)/i.test(s)) return false
  if (/^[a-z]+[A-Z][A-Za-z0-9]*$/.test(s)) return false // camelCase identifier
  if (/^[a-z0-9_-]+$/.test(s) && (s.includes('_') || s.includes('-'))) return false
  return true
}

const byModule = {}
const globalCounts = new Map()

for (const mod of CORE_MODULES) {
  const files = walkFiles(path.join(sharedDir, mod))
  const modCounts = new Map()

  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8')
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind)

    const record = raw => {
      const s = normalize(raw)
      if (!isCandidateText(s)) return
      modCounts.set(s, (modCounts.get(s) || 0) + 1)
      globalCounts.set(s, (globalCounts.get(s) || 0) + 1)
    }

    const visit = node => {
      if (ts.isJsxText(node)) {
        record(node.getText(sf))
      } else if (ts.isJsxAttribute(node) && UI_ATTRS.has(node.name.getText(sf))) {
        const init = node.initializer
        if (init && ts.isStringLiteral(init)) {
          record(init.text)
        } else if (init && ts.isJsxExpression(init) && init.expression && ts.isStringLiteral(init.expression)) {
          record(init.expression.text)
        }
      } else if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && OBJ_UI_PROPS.has(node.name.text)) {
        if (ts.isStringLiteral(node.initializer)) {
          record(node.initializer.text)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }

  byModule[mod] = [...modCounts.entries()].sort((a, b) => b[1] - a[1])
}

const sortedGlobal = [...globalCounts.entries()].sort((a, b) => b[1] - a[1])
const outPath = path.resolve(process.cwd(), 'extracted-ui.json')
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      totalUnique: sortedGlobal.length,
      totalOccurrences: sortedGlobal.reduce((acc, [, n]) => acc + n, 0),
      byModule: Object.fromEntries(
        Object.entries(byModule).map(([k, v]) => [k, v.slice(0, 120)])
      ),
      topAll: sortedGlobal.slice(0, 600),
    },
    null,
    2
  )
)

console.log(`Extracted ${sortedGlobal.length} unique UI strings (${sortedGlobal.reduce((a, [, n]) => a + n, 0)} occurrences).`)
console.log(`Saved to ${outPath}`)
