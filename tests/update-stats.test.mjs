import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const a = '<!-- profile-stats starts -->'
const b = '<!-- profile-stats ends -->'
const c = '<!-- recent_releases starts -->'
const d = '<!-- recent_releases ends -->'
const original = `Intro\n${a}old stats${b}\nKeep me\n${c}old releases${d}\nEnd`

// Run the workflow entry point against a disposable README and offline responses.
async function fixture(t, input, getPage) {
  const dir = await mkdtemp(join(tmpdir(), 'profile-stats-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const readme = join(dir, 'README.md')
  const script = join(dir, 'scripts', 'update-stats.mjs')
  await mkdir(join(dir, 'scripts'))
  await copyFile(new URL('../scripts/update-stats.mjs', import.meta.url), script)
  await writeFile(readme, input)
  const request = t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url)
    if (pathname.endsWith('/repos')) return getPage(Number(searchParams.get('page')))
    if (pathname.endsWith('/releases')) return Response.json([{ tag_name: 'v2', published_at: '2026-01-02T03:04:05Z' }])
    return Response.json({ followers: 9 })
  })
  return { run: () => import(pathToFileURL(script)), read: () => readFile(readme, 'utf8'), request }
}

test('counts every page and preserves surrounding text', async t => {
  const pages = []
  const { run, read } = await fixture(t, original, page => {
    pages.push(page)
    assert.equal(page, pages.length)
    return Response.json(Array(page === 1 ? 100 : 1).fill({ stargazers_count: 2, forks_count: 3 }))
  })
  await run()
  assert.deepEqual(pages, [1, 2])
  assert.equal(await read(), original
    .replace('old stats', '\n**量化策略研究员 · 全栈开发者 · DeepSeek Harness 生态贡献者** | GitHub: **9 followers** · **202 stars** · **303 forks** · 12+ 开源工具\n')
    .replace('old releases', '\n• [v2](https://github.com/lxj808624/dsh-tool-git/releases/tag/v2) - 2026-01-02\n'))
})

test('a failed second page leaves the README intact', async t => {
  const { run, read } = await fixture(t, original, page => page === 1
    ? Response.json(Array(100).fill({ stargazers_count: 2, forks_count: 3 }))
    : new Response(null, { status: 503 }))
  await assert.rejects(run(), /503/)
  assert.equal(await read(), original)
})

for (const [reason, markers] of Object.entries({
  missing: [a, b, c],
  duplicateStart: [a, a, b, c, d],
  duplicateEnd: [a, b, c, d, d],
  reversed: [b, a, c, d],
  nested: [a, c, d, b],
  overlap: [a, c, b, d],
  outOfOrder: [c, d, a, b],
})) {
  test(`rejects invalid markers before fetching or writing (${reason})`, async t => {
    const input = markers.join('\n')
    const { run, read, request } = await fixture(t, input)
    await assert.rejects(run(), /README/)
    assert.equal(request.mock.callCount(), 0)
    assert.equal(await read(), input)
  })
}
