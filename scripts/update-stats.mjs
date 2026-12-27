// Auto-update the dynamic sections of the profile README (tw93-style):
// - the stats line (followers / total stars / forks)
// - the latest-releases list (dsh-tool-git)
// Runs on a schedule via .github/workflows/update-stats.yml. Zero dependencies.
import { readFile, writeFile } from 'node:fs/promises'

const USER = 'lxj808624'
const FEATURED_REPOS = ['dsh-tool-git']
const BASE = 'https://api.github.com'
const README = new URL('../README.md', import.meta.url)

const headers = {
  'User-Agent': 'profile-readme-updater',
  Accept: 'application/vnd.github+json',
}

async function fetchJson(url) {
  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`)
  return res.json()
}

async function fetchRepos() {
  const repos = []
  for (let page = 1; ; page++) {
    const batch = await fetchJson(`${BASE}/users/${USER}/repos?per_page=100&sort=full_name&page=${page}`)
    repos.push(...batch)
    if (batch.length < 100) return repos
  }
}

function sectionBounds(text, marker) {
  const start = `<!-- ${marker} starts -->`
  const end = `<!-- ${marker} ends -->`
  const i = text.indexOf(start)
  const j = text.indexOf(end)
  if (i < 0 || j <= i || i !== text.lastIndexOf(start) || j !== text.lastIndexOf(end)) {
    throw new Error(`Invalid README markers for ${marker}`)
  }
  return { start: i + start.length, end: j }
}

const text = await readFile(README, 'utf8')
const stats = sectionBounds(text, 'profile-stats')
const recent = sectionBounds(text, 'recent_releases')
if (stats.end >= recent.start) throw new Error('README sections overlap or are out of order')

const [user, repos, releases] = await Promise.all([
  fetchJson(`${BASE}/users/${USER}`),
  fetchRepos(),
  fetchJson(`${BASE}/repos/${USER}/${FEATURED_REPOS[0]}/releases?per_page=5`),
])

const totalStars = repos.reduce((s, r) => s + r.stargazers_count, 0)
const totalForks = repos.reduce((s, r) => s + r.forks_count, 0)

const statsLine =
  `**量化策略研究员 · 全栈开发者 · DeepSeek Harness 生态贡献者** | GitHub: **${user.followers} followers** · **${totalStars} stars** · **${totalForks} forks** · 12+ 开源工具`

const releaseLines = releases.length
  ? releases.map(r => `• [${r.tag_name}](https://github.com/${USER}/${FEATURED_REPOS[0]}/releases/tag/${r.tag_name}) - ${r.published_at?.slice(0, 10)}`).join('\n')
  : '_暂无 Release_'

const output = [
  text.slice(0, stats.start),
  statsLine,
  text.slice(stats.end, recent.start),
  releaseLines,
  text.slice(recent.end),
].join('\n')
await writeFile(README, output)
console.log(`stats updated: ${user.followers} followers, ${totalStars} stars, ${totalForks} forks`)
