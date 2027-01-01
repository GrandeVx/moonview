// The npm package, made from the repository: node scripts/npm.mjs [dir]   then   npm publish <dir>
// Node does not run TypeScript inside node_modules, so types are blanked out (lines and columns stay where they were) and .ts becomes .js.
// The pictures of the demos stay on GitHub: the package carries their list, with sizes and checksums, and src/node/media.ts downloads them when a scene asks.
import { stripTypeScriptTypes } from 'node:module'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
process.removeAllListeners('warning')

const ROOT = path.resolve(import.meta.dirname, '..'), OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'out/npm'))
const at = f => path.join(ROOT, f), to = f => { const p = path.join(OUT, f); fs.mkdirSync(path.dirname(p), { recursive: true }); return p }
const pkg = JSON.parse(fs.readFileSync(at('package.json'), 'utf8')), all = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n') // never anything that is not in the repository
if (fs.existsSync(OUT)) { if (!fs.existsSync(path.join(OUT, '.moon-npm'))) throw new Error(`${OUT} exists and was not made by this script`); fs.rmSync(OUT, { recursive: true }) }

const js = s => s.replace(/(['"`])([^'"`\s]*)\.ts\1/g, '$1$2.js$1')
for (const f of all.filter(f => /^(src|bin|scenes|docs\/api|assets\/fonts|assets\/icon\.svg)/.test(f) || ['docs/template.js', 'README.md', 'LICENSE', 'media/CREDITS.md', '.claude/skills/moonview/SKILL.md'].includes(f))) {
  if (/^src\/.*\.ts$/.test(f)) fs.writeFileSync(to(f.replace(/\.ts$/, '.js')), js(stripTypeScriptTypes(fs.readFileSync(at(f), 'utf8'))))
  else if (/\.(mjs|html)$/.test(f)) fs.writeFileSync(to(f), js(fs.readFileSync(at(f), 'utf8')), { mode: fs.statSync(at(f)).mode })
  else fs.copyFileSync(at(f), to(f))
}

const files = {}
for (const f of all.filter(f => /^media\/[^/.][^/]*$/.test(f) && !f.endsWith('.md'))) {
  const n = path.basename(f), side = all.filter(s => s.startsWith(`media/.look/${n}.`)), marks = side.find(s => s.endsWith('.json')), m = marks && JSON.parse(fs.readFileSync(at(marks), 'utf8'))
  files[n] = { size: fs.statSync(at(f)).size, depth: side.some(s => s.endsWith('.depth.png')), cut: side.some(s => /\.cut\.(png|pack)$/.test(s)), ...(m && { faces: (m.frames?.[0] ?? m.faces ?? []).length }),
    parts: Object.fromEntries([...side, f].map(p => [p.slice(6), createHash('sha256').update(fs.readFileSync(at(p))).digest('hex')])) }
}
const repo = pkg.repository.url.match(/github\.com\/([^/]+\/[^/.]+)/)[1]
fs.writeFileSync(to('media/gallery.json'), JSON.stringify({ version: pkg.version, from: `https://raw.githubusercontent.com/${repo}/v${pkg.version}/media`, files }, null, 1))

const { private: _, scripts, devDependencies, ...rest } = pkg
fs.writeFileSync(to('package.json'), JSON.stringify({ ...rest, exports: { '.': pkg.exports['.'].replace(/\.ts$/, '.js') }, files: ['src', 'bin', 'scenes', 'docs', 'assets', 'media', '.claude'], publishConfig: { access: 'public' } }, null, 2) + '\n')
fs.writeFileSync(path.join(OUT, '.moon-npm'), '')
const left = spawnSync('grep', ['-rnE', `(from |import\\(|src=)['"][^'"]+\\.ts['"]`, path.join(OUT, 'src'), path.join(OUT, 'bin')], { encoding: 'utf8' }).stdout.trim()
if (left) throw new Error(`still TypeScript:\n${left}`)
