import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { patchNativeResources } from './patch-native.mjs'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const positional = args.filter(a => !a.startsWith('--'))
const clientDir = positional[0]
  ? path.resolve(positional[0])
  : path.resolve(process.cwd(), '_upstream')
const sharedDir = path.join(clientDir, 'shared')
const dictDir = path.resolve(process.cwd(), 'i18n', 'zh-CN')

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
  'confirmText', 'cancelText',
])

const OBJ_UI_PROPS = new Set([
  'label', 'title', 'subTitle', 'subtitle', 'placeholder', 'headerTitle',
  'description', 'confirmLabel', 'cancelLabel',
])

function loadDictionaries() {
  const dict = new Map()
  let nativeDict = {}
  for (const file of fs.readdirSync(dictDir)) {
    if (!file.endsWith('.json')) continue
    const data = JSON.parse(fs.readFileSync(path.join(dictDir, file), 'utf8'))
    if (file === 'native_android_ios.json') {
      nativeDict = data
      continue
    }
    for (const [k, v] of Object.entries(data)) {
      if (typeof v === 'string' && v.trim()) {
        dict.set(k.trim(), v)
      }
    }
  }
  return { dict, nativeDict }
}

function walkFiles(entryPath, out = []) {
  if (!fs.existsSync(entryPath)) return out
  const st = fs.statSync(entryPath)
  if (st.isFile()) return [...out, entryPath]
  for (const name of fs.readdirSync(entryPath)) {
    if (name === 'node_modules' || name === '__tests__' || name === 'stories') continue
    const full = path.join(entryPath, name)
    const fst = fs.statSync(full)
    if (fst.isDirectory()) walkFiles(full, out)
    else if (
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

function decodeHtmlEntities(s) {
  return s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
}

function lookup(dict, raw) {
  const norm = raw.replace(/\s+/g, ' ').trim()
  if (!norm) return null
  return dict.get(norm) ?? dict.get(decodeHtmlEntities(norm)) ?? null
}

function escapeJsxText(s) {
  return s.replace(/[{}<>]/g, ch => ({ '{': '&#123;', '}': '&#125;', '<': '&lt;', '>': '&gt;' }[ch]))
}

const { dict, nativeDict } = loadDictionaries()
let filesModified = 0
let totalReplacements = 0
let syntaxErrors = 0

for (const mod of CORE_MODULES) {
  for (const file of walkFiles(path.join(sharedDir, mod))) {
    const code = fs.readFileSync(file, 'utf8')
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind)
    const edits = []

    const visit = node => {
      if (ts.isJsxText(node)) {
        const raw = node.getText(sf)
        const zh = lookup(dict, raw)
        if (zh) {
          const lead = raw.match(/^\s*/)[0]
          const trail = raw.match(/\s*$/)[0]
          edits.push({
            start: node.getStart(sf),
            end: node.getEnd(),
            replacement: `${lead}${escapeJsxText(zh)}${trail}`,
          })
        }
      } else if (ts.isJsxAttribute(node) && UI_ATTRS.has(node.name.getText(sf))) {
        const init = node.initializer
        const lit = init && ts.isStringLiteral(init)
          ? init
          : init && ts.isJsxExpression(init) && init.expression && ts.isStringLiteral(init.expression)
            ? init.expression
            : null
        if (lit) {
          const zh = lookup(dict, lit.text)
          if (zh) {
            edits.push({ start: lit.getStart(sf), end: lit.getEnd(), replacement: JSON.stringify(zh) })
          }
        }
      } else if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && OBJ_UI_PROPS.has(node.name.text)) {
        if (ts.isStringLiteral(node.initializer)) {
          const zh = lookup(dict, node.initializer.text)
          if (zh) {
            edits.push({
              start: node.initializer.getStart(sf),
              end: node.initializer.getEnd(),
              replacement: JSON.stringify(zh),
            })
          }
        }
      }
      ts.forEachChild(node, visit)
    }

    visit(sf)
    if (edits.length === 0) continue

    edits.sort((a, b) => b.start - a.start)
    let updated = code
    for (const e of edits) {
      updated = updated.slice(0, e.start) + e.replacement + updated.slice(e.end)
    }

    // Syntax verification on updated source
    const checkSf = ts.createSourceFile(file, updated, ts.ScriptTarget.Latest, true, kind)
    if (checkSf.parseDiagnostics && checkSf.parseDiagnostics.length > 0) {
      console.error(`SYNTAX ERROR in ${path.relative(clientDir, file)}:`, checkSf.parseDiagnostics[0].messageText)
      syntaxErrors++
      continue
    }

    filesModified++
    totalReplacements += edits.length
    if (!dryRun) {
      fs.writeFileSync(file, updated, 'utf8')
    }
  }
}

const nativeReport = patchNativeResources(clientDir, nativeDict, dryRun)
console.log(`${dryRun ? '[DRY-RUN] ' : ''}Dictionary entries: ${dict.size}`)
console.log(`${dryRun ? '[DRY-RUN] ' : ''}Modified TSX/TS files: ${filesModified}, replacements: ${totalReplacements}, syntax errors: ${syntaxErrors}`)
console.log(`${dryRun ? '[DRY-RUN] ' : ''}Android native patched:`, nativeReport.android)
console.log(`${dryRun ? '[DRY-RUN] ' : ''}iOS native patched:`, nativeReport.ios)
if (syntaxErrors > 0) process.exit(1)
