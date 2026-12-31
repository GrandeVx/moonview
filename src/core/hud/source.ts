// Source text → rows ready to typeset: real line numbers, no imports/blank lines/HUD code, soft-wrapped, tokenised. Cached.

/** token class: 0 plain · 1 keyword · 2 number · 3 string · 4 comment · 5 function call */
export type TokKind = 0 | 1 | 2 | 3 | 4 | 5
export interface Run { a: number; b: number; k: TokKind }
export interface Row {
  /** 1-based line in the original source */ n: number
  text: string; runs: Run[]
  /** columns of indentation */ indent: number
  /** soft-wrapped continuation of the row above */ cont: boolean
  /** name of the scene param this row defines (last row of it) */ def?: string
}
export interface Doc { rows: Row[]; /** `//@ 2.5` triggers found in the source */ marks: { t: number; line: number }[]; digits: number }

const KW = new Set('const let var function return if else for while of in new import from export default async await true false null undefined break continue switch case fn struct loop def class lambda and or not None True False with as elif pass'.split(' '))
const TOK = /\/\/.*|\/\*.*?(?:\*\/|$)|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[fuih]?|[A-Za-z_$][\w$]*|\s+|[^\w\s]/g
const PY = /#.*|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[A-Za-z_][\w]*|\s+|[^\w\s]/g

function tokenise(s: string, lang: string): Run[] {
  if (lang === 'text') return s ? [{ a: 0, b: s.length, k: 0 }] : []
  const out: Run[] = []
  for (const m of s.matchAll(lang === 'py' ? PY : TOK)) {
    const w = m[0], a = m.index, b = a + w.length, c = w[0]
    let k: TokKind = 0
    if (w.startsWith('//') || w.startsWith('/*') || (c === '#' && lang === 'py')) k = 4
    else if ((c === "'" || c === '"') && w.length > 1) k = 3
    else if (/^\.?\d/.test(w)) k = 2
    else if (KW.has(w)) k = 1
    else if (/^[A-Za-z_$]/.test(w) && s[b] === '(') k = 5
    const l = out[out.length - 1]
    if (l && (l.k === k || (k === 0 && !w.trim()))) l.b = b; else out.push({ a, b, k })
  }
  return out
}
const depthOf = (s: string) => { let d = 0; for (const m of s.matchAll(TOK)) { const c = m[0]; if (c === '(' || c === '[' || c === '{') d++; else if (c === ')' || c === ']' || c === '}') d-- } return d }

/** where to fold a long line: after `;`, then `,`, then any space */
function fold(s: string, from: number, cols: number) {
  const lo = from + cols * 0.45, hi = from + cols
  // the least nested separator wins, then the last one
  let best = -1, score = -1e9, d = 0
  for (let i = from; i < hi; i++) {
    const c = s[i]; if (c === '(' || c === '[' || c === '{') d++; else if (c === ')' || c === ']' || c === '}') d--
    const v = c === ';' ? 3 : c === ',' ? 2 : c === ' ' ? 0 : -9; if (i < lo || v < 0) continue
    const q = v * 3 - d * 4 + (i - from) / cols; if (q > score) { score = q; best = i }
  }
  return best < 0 ? hi : best + 1
}

const cache = new Map<string, Doc>()
/** Parse and excerpt a source. `cols` = characters per row (longer lines are folded). `whole` keeps imports, blank lines and the hud. */
export function parse(source: string, o: { cols: number; lang?: string; whole?: boolean; clip?: boolean }): Doc {
  const lang = o.lang ?? 'js', cols = Math.max(12, Math.floor(o.cols)), key = `${cols}|${lang}|${+!!o.whole}${+!!o.clip}|${source}`
  const hit = cache.get(key); if (hit) return hit
  const rows: Row[] = [], marks: Doc['marks'] = [], lines = source.replace(/\t/g, '  ').split('\n')
  let skipImport = false, hud = 0, inHud = false
  lines.forEach((raw, i) => {
    let s = raw.trimEnd()
    const m = s.match(/\s*(?:\/\/|#)@\s*([\d.]+)\s*(.*)$/)
    if (m) { s = s.slice(0, m.index).trimEnd() + (m[2] ? `${m.index ? '  ' : raw.match(/^\s*/)![0]}// ${m[2]}` : ''); if (lang === 'py') s = s.replace('// ', '# ') }
    if (!o.whole) {
      if (inHud) { hud += depthOf(s); if (hud <= 0) inHud = false; return }
      if (skipImport) { if (/['"]\s*;?$/.test(s)) skipImport = false; return }
      if (/^import\b/.test(s) || (lang === 'py' && /^from\b/.test(s))) { skipImport = lang !== 'py' && !/['"]\s*;?$/.test(s); return }
      if (/^\s*hud\s*(:|\()/.test(s)) { hud = depthOf(s); inHud = hud > 0; return }
      if (!s.trim()) { if (m) marks.push({ t: +m[1], line: i + 2 }); return }
    }
    if (m) marks.push({ t: +m[1], line: s.trim() ? i + 1 : i + 2 })
    const indent = s.length - s.trimStart().length, hang = ' '.repeat(Math.min(indent + 4, cols >> 1))
    let a = 0, cont = false
    do {
      const room = cont ? cols - hang.length : cols
      const b = s.length - a > room && !o.clip ? fold(s, a, room) : s.length
      const text = cont ? hang + s.slice(a, b).trimStart() : s.slice(a, b)
      rows.push({ n: i + 1, text, runs: tokenise(text, lang), indent: cont ? hang.length : indent, cont })
      a = b; cont = true
    } while (a < s.length)
  })
  // `name: …` rows directly inside `params: {`
  const p = rows.findIndex(r => /^\s*params\s*:\s*\{\s*$/.test(r.text))
  if (p >= 0) { let name = '', ind = rows[p + 1]?.indent; for (let i = p + 1; i < rows.length && (rows[i].cont || rows[i].indent > rows[p].indent); i++) { if (!rows[i].cont) name = rows[i].indent === ind ? rows[i].text.match(/^\s*(\w+)\s*:.*,\s*$|^\s*(\w+)\s*:/)?.slice(1).find(Boolean) ?? '' : ''; if (name && !rows[i + 1]?.cont) rows[i].def = name } }
  const doc = { rows, marks: marks.sort((a, b) => a.t - b.t), digits: Math.max(3, String(lines.length).length) }
  if (cache.size > 48) cache.clear()
  cache.set(key, doc); return doc
}
