// The shots of a film above its timeline, on the same axis. Every gesture is one edit of the film's file (src/node/montage.ts), the same `moon cut` makes.
// There is no selection to manage: the shot under the playhead is the one the line below talks about.
import { h, fill, drag, span } from './dom.ts'
import { api, type Op, type ShotText } from './api.ts'
import { palette } from './overlay.ts'
import type { Player } from './player.ts'

export interface MontageActions { /** the film's text, unsaved changes included */ source(): string; name(): string; /** rewrite, save, run */ edit(op: Op): Promise<void>; scenes(): { name: string; about?: string }[]; picture(scene: string): string; open(scene: string): void }
interface Cut { start: number; end: number; over: number; from: number }
export class Montage {
  private track = h('div.shots'); private info = h('div.line.shot'); el = h('div.montage', { hidden: true }, h('span.tag', null, 'shots'), this.track, this.info)
  private p: Player; private act: MontageActions; private text: ShotText[] = []; private cuts: Cut[] = []; private why = ''; private at = -1; private dragging = false; private job = 0; private busy: Promise<any> = Promise.resolve()
  constructor(p: Player, act: MontageActions) {
    this.p = p; this.act = act
    drag(this.track, e => { this.press = e; return this.grab(e) }, () => { if (!this.dragging && this.press) this.click(this.press); this.press = undefined; this.drop() })
    this.track.onpointermove = e => this.hover(e)
    this.track.ondblclick = e => { const i = this.under(e); if (i >= 0 && this.text[i]?.scene) this.act.open(this.text[i].scene!) }
  }
  private press?: PointerEvent
  get on() { return !this.el.hidden }
  private get shots(): any[] { return (this.p.def as any)?.shots ?? [] }
  loading: Promise<void> = Promise.resolve()
  /** a film came in */
  async load() {
    const film = !!this.p.def?.isSequence, id = ++this.job; this.el.hidden = !film; if (!film) return
    let text: ShotText[] = [], why = ''
    try { text = (await api.montage(this.act.name(), this.act.source())).shots } catch (e: any) { why = e.message }
    if (id !== this.job) return
    if (text.length !== this.shots.length) { text = []; why ||= 'the shots of this film are computed by its code: edit the file' }
    this.cuts = (this.p.r!.def as any).timeline; this.text = text; this.why = why; this.at = -1; this.draw(this.cuts); this.tick()
  }
  private label(i: number) { return this.text[i]?.label ?? this.shots[i]?.scene.title ?? `shot ${i + 1}` }

  // ---- the track ----
  private draw(cuts: Cut[], total = this.p.duration) {
    const pc = (t: number) => `${t / total * 100}%`
    fill(this.track, cuts.map((s, i) => {
      const next = cuts[i + 1]?.start ?? s.end, w = next - s.start, pic = this.text[i]?.scene && this.act.picture(this.text[i].scene!)
      return h('div.cut', { style: `left:${pc(s.start)};width:${pc(w)}`, 'data-i': i, title: `${this.label(i)}   ${span(s.end - s.start)}` },
        s.over > 0 ? h('i.room', { style: `width:${s.over / w * 100}%` }) : null, pic ? h('img' as string, { src: pic, alt: '', draggable: false }) : null, h('span.what', null, h('span.name', null, this.label(i)), h('span.dimmer', null, span(s.end - s.start))),
        s.over > 0 ? h('i.over', { style: `width:${s.over / w * 100}%` }) : null)
    })); this.mark()
  }
  private mark() { for (const e of this.track.children) e.classList.toggle('on', Number((e as HTMLElement).dataset.i) === this.at) }
  private get perSecond() { return this.track.clientWidth / this.p.duration }
  private time(e: PointerEvent | MouseEvent) { return (e.clientX - this.track.getBoundingClientRect().left) / this.perSecond }
  private under(e: PointerEvent | MouseEvent) { const t = this.time(e); return t < 0 || t > this.p.duration ? -1 : this.cuts.findLastIndex(s => t >= s.start) }
  /** what a press at this place would take hold of */
  private hold(e: PointerEvent | MouseEvent): { i: number; what: 'end' | 'start' | 'trans' | 'shot' } | null {
    const t = this.time(e), near = (x: number) => Math.abs(x - t) * this.perSecond < 5, i = this.under(e); if (i < 0) return null
    if (this.why) return { i, what: 'shot' }
    const can = (k: number) => this.text[k]?.editable, s = this.cuts[i], n = this.cuts[i + 1]
    if (s.over > 0 && near(s.start + s.over) && can(i)) return { i, what: 'trans' }
    if (i > 0 && near(s.start)) return t < s.start + 1 / this.perSecond ? (can(i - 1) ? { i: i - 1, what: 'end' } : null) : can(i) ? { i, what: 'start' } : null
    if (n && near(n.start) && can(i)) return { i, what: 'end' }
    if (!n && near(s.end) && can(i)) return { i, what: 'end' }
    return { i, what: 'shot' }
  }
  private hover(e: PointerEvent) { if (this.dragging) return; const g = this.hold(e); this.track.style.cursor = !g ? 'default' : g.what === 'shot' ? 'default' : g.what === 'trans' ? 'col-resize' : 'ew-resize' }
  private pending: Op | null = null
  private grab(e: PointerEvent) {
    const g = this.hold(e); if (!g) return
    const x0 = e.clientX, s = this.cuts[g.i], shot = this.shots[g.i], dur = s.end - s.start, whole = shot.scene.duration, core: any = this.p.core, min = 2 / this.p.fps, snap = (x: number) => Math.round(x * this.p.fps) / this.p.fps, total = this.p.duration
    let caret: HTMLElement | undefined; this.pending = null
    const preview = (change: any) => { const list = this.shots.map((x, i) => (i === g.i ? { ...x, ...change } : x)), cuts: Cut[] = core.timeline(list); this.draw(cuts, Math.max(total, cuts.at(-1)!.end)); return cuts[g.i] }
    if (g.what === 'shot') this.p.pause()
    return (e: PointerEvent) => {
      const d = (e.clientX - x0) / this.perSecond; if (!this.dragging && Math.abs(e.clientX - x0) < 4) return; this.dragging = true
      if (g.what === 'end') { const v = snap(Math.max(min, Math.min(Math.max(dur, whole - s.from), dur + d))); preview({ dur: v }); this.pending = { op: 'set', i: g.i, dur: v }; this.say(`length ${v.toFixed(2)}`) }
      else if (g.what === 'start') { const k = snap(Math.max(-s.from, Math.min(dur - min, d))); preview({ from: s.from + k, dur: dur - k }); this.pending = { op: 'set', i: g.i, from: s.from + k, dur: dur - k }; this.say(`from ${(s.from + k).toFixed(2)}   length ${(dur - k).toFixed(2)}`) }
      else if (g.what === 'trans') { const v = snap(Math.max(min, s.over + d)), c = preview({ trans: { ...shot.trans, dur: v } }); this.pending = { op: 'set', i: g.i, trans: { dur: c.over } }; this.say(`${shot.trans.kind.length > 12 ? 'transition' : shot.trans.kind} ${c.over.toFixed(2)}`) }
      else if (!this.why) { // carry the shot to another place
        const t = this.time(e); let k = this.cuts.findIndex((c, i) => t < (c.start + (this.cuts[i + 1]?.start ?? c.end)) / 2); if (k < 0) k = this.cuts.length
        const to = k > g.i ? k - 1 : k; this.pending = to === g.i ? null : { op: 'move', i: g.i, to }
        caret ??= this.track.appendChild(h('i.caret')); caret.style.left = `${(this.cuts[k]?.start ?? this.p.duration) / total * 100}%`; this.track.children[g.i].classList.add('carried'); this.say(`${this.label(g.i)} → ${to + 1}`)
      }
    }
  }
  private say(s: string) { fill(this.info, h('span.bright', null, s)); this.at = -1 }
  private drop() {
    const op = this.pending, was = this.dragging; this.pending = null; this.dragging = false
    if (!was) return
    if (op) void this.edit(op); else { this.draw(this.cuts); this.at = -1; this.tick() }
  }
  /** a press that did not move: go there */
  private click(e: MouseEvent) { const g = this.hold(e); if (g) this.go(g.i) }
  private go(i: number) { const s = this.cuts[i]; if (s) this.p.seek(Math.min(s.start + s.over + 0.5 / this.p.fps, s.end - 1 / this.p.fps)) }

  // ---- the line of the current shot ----
  /** follows the playhead */
  tick() { if (!this.on || this.dragging) return; const i = Math.max(0, this.cuts.findLastIndex(s => this.p.t >= s.start - 1e-6)); if (i !== this.at) { this.at = i; this.mark(); this.line() } }
  private field(value: number, what: string, send: (v: number) => void) {
    let timer: any; const show = value.toFixed(2), input = h('input.num', { value: show, spellcheck: false, 'aria-label': what }), commit = () => { clearTimeout(timer); const v = Number(input.value.replace(',', '.')); if (!Number.isFinite(v) || input.value.trim() === '') input.value = show; else if (v.toFixed(2) !== show) send(v) }
    input.onfocus = () => input.select(); input.onblur = commit
    input.onkeydown = e => { const d = ({ ArrowUp: 0.1, ArrowDown: -0.1 } as Record<string, number>)[e.key]; if (d) { e.preventDefault(); input.value = Math.max(0, Number(input.value) + d * (e.shiftKey ? 10 : 1)).toFixed(2); clearTimeout(timer); timer = setTimeout(commit, 500) } else if (e.key === 'Enter') input.blur(); else if (e.key === 'Escape') { input.value = show; input.blur() } if (!e.metaKey && !e.ctrlKey) e.stopPropagation() }
    return h('label', null, `${what} `, input)
  }
  private line() {
    const i = this.at, s = this.cuts[i], shot = this.shots[i], t = this.text[i]; if (!s || !shot || (!t && !this.why)) return
    const btn = (label: string, run: () => void, title = '', off = false) => h('button', { onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); run() }, title, disabled: off }, label)
    const kind = s.over > 0 ? (shot.trans.kind.length > 12 ? 'custom' : shot.trans.kind) : 'cut', set = (o: Partial<Extract<Op, { op: 'set' }>>) => void this.edit({ op: 'set', i, ...o })
    fill(this.info, h('span.dimmer', null, `${i + 1} / ${this.cuts.length}`), h('span.bright', null, this.label(i)), ...(this.why ? [h('span.dimmer', null, this.why)] : [
        ...(t.editable ? [this.field(s.end - s.start, 'length', v => set({ dur: v })), this.field(s.from, 'from', v => set({ from: v })), h('span.dimmer', null, `of ${span(shot.scene.duration)}`),
          h('span', null, i ? 'arrives ' : 'opens ', btn(kind, () => this.pickKind(i), 'choose the transition')), s.over > 0 && this.field(s.over, 'for', v => (v > 0 ? set({ trans: { dur: v } }) : set({ trans: null })))] : [h('span.dimmer', null, `written at line ${t.line}`)]),
        h('span.gap'), btn('earlier', () => void this.edit({ op: 'move', i, to: i - 1 }), '', i === 0), btn('later', () => void this.edit({ op: 'move', i, to: i + 1 }), '', i === this.cuts.length - 1), btn('split', () => this.split(), 'in two at the playhead  c'), btn('remove', () => void this.edit({ op: 'remove', i }), 'delete', this.cuts.length < 2), t.scene ? btn('open', () => this.act.open(t.scene!), `open ${t.scene}`) : null, btn('add shot', () => this.add(), 'after this one  a')]))
  }
  private pickKind(i: number) { const had = this.cuts[i].over || 0.6; palette((this.p.core as any).TRANSITIONS.map((k: string) => ({ label: k, note: k === 'cut' ? 'no transition' : '', run: () => void this.edit({ op: 'set', i, trans: k === 'cut' ? null : this.shots[i].trans && this.cuts[i].over ? { kind: k } : { kind: k, dur: had } }) })), '', 'transition') }
  add() { if (!this.on || this.why) return; const at = this.at + 1; palette(this.act.scenes().map(s => ({ label: s.name, note: s.about, run: () => void this.edit({ op: 'add', scenes: [s.name], at }) })), '', 'which scene?') }
  split() { const i = this.at, s = this.cuts[i]; if (!this.on || this.why || !s) return; void this.edit({ op: 'split', i, t: Math.round((this.p.t - s.start) * 1000) / 1000, now: { dur: s.end - s.start, from: s.from } }) }
  remove() { if (this.on && !this.why && this.cuts.length > 1) void this.edit({ op: 'remove', i: this.at }) }
  /** one at a time, each on the result of the one before */
  private edit(op: Op) {
    const follow = op.op === 'move' ? op.to : op.op === 'add' ? op.at! : op.op === 'split' ? op.i + 1 : op.op === 'remove' ? Math.min(op.i, this.cuts.length - 2) : -1
    return (this.busy = this.busy.then(async () => { await this.act.edit(op); await this.loading; if (follow >= 0) this.go(follow) }).catch(() => {}).then(() => { this.at = -1; this.draw(this.cuts); this.tick() }))
  }
}
