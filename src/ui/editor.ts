import { EditorState, StateEffect, StateField, type Extension } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, highlightSpecialChars, Decoration, GutterMarker, gutterLineClass, type DecorationSet } from '@codemirror/view'
import { RangeSet } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { javascriptLanguage } from '@codemirror/lang-javascript'
import { LanguageSupport, StreamLanguage, HighlightStyle, syntaxHighlighting, bracketMatching, indentOnInput, indentUnit } from '@codemirror/language'
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, type CompletionContext } from '@codemirror/autocomplete'
import { tags as T } from '@lezer/highlight'
import { parseMixed } from '@lezer/common'

// ---- WGSL inside template literals -----------------------------------------------------------------------------------
const KW = /^(let|var|const|fn|return|if|else|for|while|loop|break|continue|switch|case|default|struct|true|false|discard)$/
const TY = /^(f32|i32|u32|bool|vec[234][fiuh]?|mat[234]x[234]f?|array|atomic|ptr)$/
const wgsl = StreamLanguage.define({
  name: 'wgsl', startState: () => ({ block: false }),
  token(s, st: any) {
    if (st.block) { if (s.skipTo('*/')) { s.next(); s.next(); st.block = false } else s.skipToEnd(); return 'comment' }
    if (s.eatSpace()) return null
    if (s.match('//')) { s.skipToEnd(); return 'comment' }
    if (s.match('/*')) { st.block = true; return 'comment' }
    if (s.match(/^(0x[\da-f]+|(\d+\.?\d*|\.\d+)(e[+-]?\d+)?)[fuih]?/i)) return 'number'
    const m = s.match(/^[A-Za-z_]\w*/) as RegExpMatchArray | null
    if (m) return KW.test(m[0]) ? 'keyword' : TY.test(m[0]) ? 'typeName' : /^[PTSC]$|^TAU$|^PI$|^pos$|^col$|^uv$/.test(m[0]) ? 'atom' : s.peek() === '(' ? 'function' : 'variableName'
    s.next(); return 'punctuation'
  },
  tokenTable: { function: T.function(T.variableName) },
})
const js = new LanguageSupport(javascriptLanguage.configure({
  wrap: parseMixed((node, input) => {
    if (node.name !== 'TemplateString' || !/[;\n=]/.test(input.read(node.from, node.to))) return null
    const overlay: { from: number; to: number }[] = []; let a = node.from + 1
    for (let c = node.node.firstChild; c; c = c.nextSibling) if (c.name === 'Interpolation') { if (c.from > a) overlay.push({ from: a, to: c.from }); a = c.to }
    if (node.to - 1 > a) overlay.push({ from: a, to: node.to - 1 })
    return overlay.length ? { parser: wgsl.parser, overlay } : null
  }),
}))

/** tone and weight only */
const tones = HighlightStyle.define([
  { tag: T.comment, color: '#505050' },
  { tag: [T.keyword, T.moduleKeyword, T.controlKeyword, T.operatorKeyword, T.definitionKeyword], color: '#747474' },
  { tag: [T.punctuation, T.operator, T.bracket, T.separator, T.derefOperator], color: '#666' },
  { tag: [T.string, T.special(T.string)], color: '#8f8f8f' },
  { tag: [T.number, T.bool, T.null], color: '#fff' },
  { tag: T.atom, color: '#cfcfcf', fontWeight: '500' },
  { tag: [T.function(T.variableName), T.function(T.propertyName), T.function(T.definition(T.variableName))], color: '#dcdcdc' },
  { tag: [T.variableName, T.definition(T.variableName)], color: '#bdbdbd' },
  { tag: [T.propertyName, T.definition(T.propertyName)], color: '#9c9c9c' },
  { tag: T.typeName, color: '#7e7e7e' },
])
const theme = EditorView.theme({
  '&': { height: '100%', color: '#bdbdbd', backgroundColor: 'transparent', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '20px', overflow: 'auto' },
  '.cm-content': { padding: '14px 0 40vh', caretColor: '#fff' },
  '.cm-line': { padding: '0 24px 0 4px' },
  '.cm-gutters': { backgroundColor: '#000', color: '#3a3a3a', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 14px 0 0', minWidth: '48px' },
  '.cm-activeLine': { backgroundColor: 'transparent' }, '&.cm-focused .cm-activeLine': { backgroundColor: '#0a0a0a' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' }, '&.cm-focused .cm-activeLineGutter': { color: '#8a8a8a' },
  '.cm-cursor': { borderLeft: '1px solid #fff' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: '#242424' },
  '.cm-selectionMatch': { backgroundColor: '#181818' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'transparent', color: '#fff', boxShadow: 'inset 0 -1px #777' },
  '.cm-nonmatchingBracket, &.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'transparent', color: 'inherit' },
  '.cm-line.broken': { boxShadow: 'inset 1px 0 var(--warm)', backgroundColor: '#0d0b0a !important' },
  '.cm-gutterElement.broken': { color: 'var(--warm) !important' },
  '.cm-panels': { backgroundColor: '#060606', color: '#8a8a8a', border: 'none' }, '.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
  '.cm-searchMatch': { backgroundColor: '#1e1e1e', outline: '1px solid #3a3a3a' }, '.cm-searchMatch-selected': { backgroundColor: '#3a3a3a' },
  '.cm-tooltip': { backgroundColor: '#060606', border: '1px solid #242424', color: '#8a8a8a' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--mono)', maxHeight: '160px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '1px 12px' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#161616', color: '#fff' }, '.cm-completionMatchedText': { textDecoration: 'none', color: '#fff' }, '.cm-completionDetail': { fontStyle: 'normal', color: '#505050' },
}, { dark: true })

/** lines just rewritten on disk glow for a moment, so a human can follow what the model does */
const setFresh = StateEffect.define<{ from: number; to: number }>()
const freshLines = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setFresh)) { const a = tr.newDoc.lineAt(e.value.from).number, b = Math.min(tr.newDoc.lineAt(e.value.to).number, a + 400); return Decoration.set(Array.from({ length: b - a + 1 }, (_, i) => Decoration.line({ class: 'fresh', attributes: { 'data-n': String(tr.startState.doc.length + i) } }).range(tr.newDoc.line(a + i).from))) }
    return tr.docChanged ? Decoration.none : v
  },
  provide: f => EditorView.decorations.from(f),
})
const setFault = StateEffect.define<number | null>()
const mark = new (class extends GutterMarker { elementClass = 'broken' })()
const faultLine = StateField.define<{ deco: DecorationSet; gut: RangeSet<GutterMarker> }>({
  create: () => ({ deco: Decoration.none, gut: RangeSet.empty }),
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setFault)) {
      if (!e.value || e.value > tr.newDoc.lines) return { deco: Decoration.none, gut: RangeSet.empty }
      const at = tr.newDoc.line(e.value).from; return { deco: Decoration.set([Decoration.line({ class: 'broken' }).range(at)]), gut: RangeSet.of([mark.range(at)]) }
    }
    return tr.docChanged ? { deco: v.deco.map(tr.changes), gut: v.gut.map(tr.changes) } : v
  },
  provide: f => [EditorView.decorations.from(f, v => v.deco), gutterLineClass.from(f, v => v.gut)],
})

/** alt+up/down on a number: change its last digit (shift: the one before) */
function nudge(view: EditorView, dir: number, onNudge: () => void) {
  const pos = view.state.selection.main.head, line = view.state.doc.lineAt(pos), col = pos - line.from
  for (const m of line.text.matchAll(/(?<![\w.])(?:(?<=[(,[{:=<>?*/+%&|]\s*)-)?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/g)) {
    const a = m.index, b = a + m[0].length; if (col < a || col > b) continue
    const [mant, exp = ''] = m[0].split(/(?=e)/i), x = Number(mant), int = !exp && !mant.includes('.')
    // at least two significant digits move: .1 → .11, 2e6 → 2.1e6, 600 → 601
    const dec = int ? 0 : Math.max(mant.split('.')[1]?.length ?? 0, x ? Math.min(4, Math.ceil(1 - Math.log10(Math.abs(x)) - 1e-9)) : 2), v = x + dir * 10 ** -dec
    let s = v.toFixed(dec); if (/^-?0\./.test(s) && /^-?\./.test(mant)) s = s.replace('0.', '.'); if (mant.includes('.') && !s.includes('.')) s += '.'
    view.dispatch({ changes: { from: line.from + a, to: line.from + b, insert: s + exp }, selection: { anchor: line.from + a + s.length }, userEvent: 'input.nudge' }); onNudge(); return true
  }
  return false
}

export interface EditorEvents { change(): void; run(): void; nudge(): void; words(): { label: string; detail?: string }[] }
export class Editor {
  view: EditorView; private ext: Extension; private quiet = false
  constructor(parent: HTMLElement, on: EditorEvents) {
    const complete = (c: CompletionContext) => { const w = c.matchBefore(/[\w]+/); return !w && !c.explicit ? null : { from: w?.from ?? c.pos, options: on.words(), validFor: /^\w*$/ } }
    this.ext = [
      lineNumbers(), highlightSpecialChars(), history(), drawSelection({ cursorBlinkRate: 1100 }), indentOnInput(), bracketMatching(), closeBrackets(), highlightActiveLine(), highlightActiveLineGutter(), highlightSelectionMatches(), search({ top: false }), indentUnit.of('  '), EditorState.tabSize.of(2),
      autocompletion({ override: [complete], icons: false, activateOnTyping: false }), js, syntaxHighlighting(tones), theme, faultLine, freshLines, EditorView.contentAttributes.of({ 'aria-label': 'scene source' }),
      keymap.of([
        { key: 'Mod-Enter', run: () => (on.run(), true) }, { key: 'Mod-s', run: () => (on.run(), true), preventDefault: true },
        ...[1, -1].flatMap(d => [{ key: `Alt-Arrow${d > 0 ? 'Up' : 'Down'}`, run: (v: EditorView) => nudge(v, d, on.nudge) }, { key: `Shift-Alt-Arrow${d > 0 ? 'Up' : 'Down'}`, run: (v: EditorView) => nudge(v, d * 10, on.nudge) }]),
        ...closeBracketsKeymap, ...completionKeymap, ...searchKeymap, ...defaultKeymap.filter(k => k.key !== 'Escape' && k.key !== 'Mod-Enter'), ...historyKeymap, indentWithTab,
        { key: 'Escape', run: v => { v.contentDOM.blur(); return true } },
      ]),
      EditorView.updateListener.of(u => { if (u.docChanged && !this.quiet) on.change() }),
    ]
    this.view = new EditorView({ parent, state: EditorState.create({ doc: '', extensions: this.ext }) })
  }
  get text() { return this.view.state.doc.toString() }
  /** another scene: fresh history */
  open(text: string) { this.quiet = true; this.view.setState(EditorState.create({ doc: text, extensions: this.ext })); this.view.scrollDOM.scrollTop = 0; this.quiet = false }
  /** same scene changed on disk: replace only what differs, so cursor and scroll stay put */
  patch(text: string) {
    const old = this.text; if (old === text) return
    let a = 0, b = 0; const m = Math.min(old.length, text.length)
    while (a < m && old[a] === text[a]) a++
    while (b < m - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++
    this.quiet = true; this.view.dispatch({ changes: { from: a, to: old.length - b, insert: text.slice(a, text.length - b) }, effects: [setFresh.of({ from: a, to: text.length - b }), ...(this.focused ? [] : [EditorView.scrollIntoView(a, { y: 'nearest', yMargin: 80 })])] }); this.quiet = false
  }
  fault(line: number | null) { this.view.dispatch({ effects: setFault.of(line) }) }
  reveal(line: number) { const l = this.view.state.doc.line(Math.min(line, this.view.state.doc.lines)); this.view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); this.view.focus() }
  get focused() { return this.view.hasFocus }
}
