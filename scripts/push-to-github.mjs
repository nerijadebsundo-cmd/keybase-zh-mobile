import fs from 'node:fs'
import path from 'node:path'

const token = process.env.GITHUB_TOKEN
const repoName = process.argv[2] || 'keybase-zh-mobile'
const isPrivate = process.argv.includes('--private')

if (!token) {
  console.error('Missing GITHUB_TOKEN environment variable.')
  process.exit(1)
}

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'keybase-zh-mobile-uploader',
  'Content-Type': 'application/json',
}

async function gh(endpoint, options = {}) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  })
  const text = await res.text()
  const json = text ? JSON.parse(text) : null
  if (!res.ok) {
    throw new Error(`GitHub API ${options.method || 'GET'} ${endpoint} failed (${res.status}): ${JSON.stringify(json)}`)
  }
  return json
}

const INCLUDE_PATHS = [
  '.gitignore',
  'README.md',
  'package.json',
  'i18n',
  'scripts',
  '.github',
]

function collectFiles(rootDir) {
  const result = []
  const walk = rel => {
    const full = path.join(rootDir, rel)
    if (!fs.existsSync(full)) return
    const st = fs.statSync(full)
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(full)) {
        walk(path.join(rel, name))
      }
    } else if (st.isFile()) {
      result.push(rel.replace(/\\/g, '/'))
    }
  }
  for (const p of INCLUDE_PATHS) walk(p)
  return result
}

async function main() {
  const me = await gh('/user')
  const owner = me.login
  console.log(`Authenticated as: ${owner}`)

  // Create repo if not exists
  let repo
  try {
    repo = await gh(`/repos/${owner}/${repoName}`)
    console.log(`Repository already exists: ${repo.html_url}`)
  } catch {
    repo = await gh('/user/repos', {
      method: 'POST',
      body: JSON.stringify({
        name: repoName,
        description: 'Keybase 移动端（Android & iOS）简体中文汉化与自动编译',
        private: isPrivate,
        auto_init: true,
      }),
    })
    console.log(`Created repository: ${repo.html_url}`)
    await new Promise(r => setTimeout(r, 2000))
  }

  const branch = repo.default_branch || 'main'
  const ref = await gh(`/repos/${owner}/${repoName}/git/ref/heads/${branch}`)
  const baseCommitSha = ref.object.sha
  const baseCommit = await gh(`/repos/${owner}/${repoName}/git/commits/${baseCommitSha}`)

  const rootDir = process.cwd()
  const files = collectFiles(rootDir)
  console.log(`Uploading ${files.length} files...`)

  const treeItems = []
  for (const rel of files) {
    const content = fs.readFileSync(path.join(rootDir, rel)).toString('base64')
    const blob = await gh(`/repos/${owner}/${repoName}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content, encoding: 'base64' }),
    })
    treeItems.push({
      path: rel,
      mode: '100644',
      type: 'blob',
      sha: blob.sha,
    })
  }

  const newTree = await gh(`/repos/${owner}/${repoName}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: baseCommit.tree.sha,
      tree: treeItems,
    }),
  })

  const newCommit = await gh(`/repos/${owner}/${repoName}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message: 'feat: add Keybase mobile zh-CN localization and GitHub Actions workflow',
      tree: newTree.sha,
      parents: [baseCommitSha],
    }),
  })

  await gh(`/repos/${owner}/${repoName}/git/refs/heads/${branch}`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: newCommit.sha, force: true }),
  })

  console.log(`Pushed commit ${newCommit.sha.slice(0, 7)} to ${owner}/${repoName}@${branch}`)
  console.log(`Actions URL: ${repo.html_url}/actions`)
}

main().catch(err => {
  console.error(err.message)
  process.exit(1)
})
