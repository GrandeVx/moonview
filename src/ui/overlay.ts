// The two things that open over the studio: the command palette and the render sheet.
import { h, fill, span, bytes } from './dom.ts'
import { api, type Job, type Output } from './api.ts'
import type { Player } from './player.ts'

let open: { el: HTMLElement; close: () => void } | null = null
export const overlayOpen = () => !!open
export const closeOverlay = () => open?.close()
function show(el: HTMLElement) {
  closeOverlay(); const back = document.activeElement as HTMLElement | null, veil = h('div.veil', { onpointerdown: (e: Event) => { if (e.target === veil) me.close() } }, el)
  const me = (open = { el, close: () => { veil.remove(); if (open === me) open = null; back?.focus?.({ preventScroll: true }) } })
  document.body.append(veil); return me
}

// ---- palette ---------------------------------------------------------------------------------------------------------
export interface Command { label: string; key?: string; note?: string; run: () => void }
const score = (q: string, s: string) => { // subsequence match, contiguous and early is better
  let i = 0, sc = 0, run = 0; const a = s.toLowerCase(); if (!q) return 0
  const at = a.indexOf(q); if (at >= 0) return 1000 - at - (at && a[at - 1] !== ' ' ? 50 : 0)
  for (const ch of q) { if (ch === ' ') continue; const j = a.indexOf(ch, i); if (j < 0) return -1; run = j === i ? run + 1 : 0; sc += run * 2 - (j - i) * 0.1; i = j + 1 } return sc
}
export function palette(all: Command[], start = '', hint = 'command') {
  const input = h('input', { spellcheck: false, placeholder: hint, value: start, 'aria-label': hint }), list = h('div.list', { role: 'listbox' })
  let hits: Command[] = [], sel = 0
  const draw = () => {
    fill(list, hits.map((c, i) => h('div.item' + (i === sel ? '.on' : ''), { role: 'option', onpointermove: () => { if (sel !== i) { sel = i; mark() } }, onclick: () => run(c) }, h('span', null, c.label), c.note ? h('span.note', null, c.note) : null, h('span.key', null, c.key ?? ''))))
    if (!hits.length) fill(list, h('div.item.none', null, 'nothing'))
  }
  const mark = () => { [...list.children].forEach((e, i) => e.classList.toggle('on', i === sel)); list.children[sel]?.scrollIntoView({ block: 'nearest' }) }
  const find = () => { const q = input.value.trim().toLowerCase(); hits = q ? all.map(c => [score(q, c.label), c] as const).filter(x => x[0] >= 0 || (x[0] > -1)).sort((a, b) => b[0] - a[0]).map(x => x[1]) : all; sel = 0; draw(); list.scrollTop = 0 }
  const run = (c: Command) => { me.close(); c.run() }
  input.oninput = find
  input.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length); mark() }
    else if (e.key === 'Enter') { e.preventDefault(); if (hits[sel]) run(hits[sel]) }
    else if (e.key === 'Escape') { e.preventDefault(); me.close() }
    if (!e.metaKey && !e.ctrlKey) e.stopPropagation()
  }
  const me = show(h('div.palette', { role: 'dialog' }, input, list)); find(); input.focus(); input.select()
}
/** ask for one line of text in the same place */
export function ask(label: string, value: string, ok: (v: string) => Promise<any> | any) {
  const input = h('input', { spellcheck: false, value, 'aria-label': label }), note = h('div.item.none', null, 'enter to confirm')
  input.onkeydown = async e => { e.stopPropagation(); if (e.key === 'Escape') me.close(); if (e.key === 'Enter' && input.value.trim()) { try { await ok(input.value.trim()); me.close() } catch (x: any) { note.textContent = x.message; note.classList.add('warm') } } }
  const me = show(h('div.palette', { role: 'dialog' }, h('div.ask', null, h('span', null, label), input), h('div.list', null, note))); input.focus(); input.select()
}

// ---- render ----------------------------------------------------------------------------------------------------------
export const progressText = (j: Job) => (!j.total ? 'starting' : j.done >= j.total ? 'finishing' : `${Math.round(j.done / j.total * 100)}%  ${span(j.eta)}`)
export const jobLine = (j: Job) => {
  const pct = j.total ? j.done / j.total : 0, live = j.state === 'running'
  return h('div.job', { title: j.error ?? '' }, h('div.line', null, h('span.name', null, j.file), h('span.dimmer', null, live ? progressText(j) : j.state === 'done' ? span((j.ms ?? 0) / 1000) : j.state), (live || j.state === 'queued') && h('button', { onclick: () => api.cancel(j.id) }, 'cancel')),
    j.state === 'failed' && h('div.why', null, (j.error ?? '').split('\n').slice(0, 6).join('\n')), (live || j.state === 'queued') && h('div.bar', null, h('i', { style: `width:${pct * 100}%` })))
}
interface Row { name: string; opts: { label: string; value: any }[]; at: number }
export class RenderSheet {
  private p: Player; private jobs: Job[] = []; private body?: HTMLElement; private queue?: HTMLElement; private play: (f: string) => void; private before: () => Promise<boolean>
  private rows: Row[] = [
    { name: 'format', at: 0, opts: ['9:16', '16:9', '1:1', '4:5'].map(f => ({ label: f, value: f })) },
    { name: 'size', at: 1, opts: [{ label: '540', value: 0.5 }, { label: '1080', value: 1 }, { label: '4K', value: 2 }] },
    { name: 'quality', at: 1, opts: [{ label: 'draft', value: 0.25 }, { label: 'final', value: 1 }, { label: 'ultra', value: 4 }] },
    { name: 'fps', at: 0, opts: [] },
    { name: 'file', at: 0, opts: ['mp4', 'mov', 'gif'].map(f => ({ label: f, value: f })) },
    { name: 'range', at: 0, opts: [{ label: 'whole film', value: false }, { label: 'in to out', value: true }] },
  ]
  private cur = 0
  constructor(p: Player, before: () => Promise<boolean>, play: (f: string) => void) { this.p = p; this.before = before; this.play = play }
  private val(name: string) { const r = this.rows.find(r => r.name === name)!; return r.opts[r.at].value }
  private text() {
    const p = this.p, f = this.val('format'), base = p.core?.FORMATS[f] ?? f.split('x').map(Number), s = this.val('size'), fps = this.val('fps'), [a, b] = this.val('range') ? p.inOut : [0, p.duration]
    return { size: base.map((x: number) => Math.round(x * s / 2) * 2).join(' × '), fps, frames: Math.max(1, Math.round(b * fps) - Math.round(a * fps)), a, b, f }
  }
  set(jobs: Job[]) { this.jobs = jobs; this.drawQueue() }
  open() {
    // start from what is on screen
    const [f, , , r] = this.rows, own = this.p.def?.fps ?? 30, now = this.p.formatName
    if (!f.opts.some(o => o.value === now)) f.opts.push({ label: now, value: now }); f.at = f.opts.findIndex(o => o.value === now)
    r.opts = [...new Set([24, 30, 60, own])].sort((a, b) => a - b).map(v => ({ label: String(v), value: v })); r.at = r.opts.findIndex(o => o.value === own); this.rows[5].at = this.p.range ? 1 : 0; this.cur = 0
    this.body = h('div.rows'); this.queue = h('div.queue')
    const el = h('div.sheet', { role: 'dialog', tabIndex: -1, 'aria-label': 'render', onkeydown: (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) return
      const r = this.rows[this.cur], k = e.key; e.stopPropagation()
      if (k === 'ArrowDown') this.cur = (this.cur + 1) % this.rows.length; else if (k === 'ArrowUp') this.cur = (this.cur + this.rows.length - 1) % this.rows.length
      else if (k === 'ArrowRight') r.at = Math.min(r.opts.length - 1, r.at + 1); else if (k === 'ArrowLeft') r.at = Math.max(0, r.at - 1)
      else if (k === 'Enter') { e.preventDefault(); return void this.go() } else if (k === 'Escape') return me.close(); else return
      e.preventDefault(); this.draw()
    } }, this.body, this.queue)
    const me = show(el); this.draw(); this.drawQueue(); el.focus()
  }
  private draw(note = '') {
    const t = this.text()
    fill(this.body!, h('div.line.head', null, h('span', null, 'render'), h('span.name', null, this.p.name)),
      this.rows.map((r, i) => h('div.line' + (i === this.cur ? '.cur' : ''), null, h('span.label', null, r.name), h('span.opts', null, r.opts.map((o, k) => h('button' + (k === r.at ? '.on' : ''), { tabIndex: -1, onclick: () => { this.cur = i; r.at = k; this.draw(); (this.body!.parentElement as HTMLElement).focus() } }, o.label))))),
      h('div.line.foot', null, h('span' + (note ? '.warm' : '.dimmer'), null, note || `${t.size}   ${t.frames} frames   ${+(t.b - t.a).toFixed(2)}s`), h('button.on', { tabIndex: -1, onclick: () => this.go() }, 'start', h('span.key', null, 'enter'))))
  }
  private async go() {
    const t = this.text(), ranged = this.val('range') && this.p.range
    try { if (!(await this.before())) return this.draw('the scene has an error'); await api.render({ scene: this.p.name, format: t.f, scale: this.val('size'), quality: this.val('quality'), fps: this.val('fps'), ext: this.val('file'), ...(ranged ? { from: t.a, to: t.b } : {}) }) } catch (e: any) { this.draw(e.message) }
  }
  private drawQueue() { if (!this.queue?.isConnected) return; fill(this.queue, this.jobs.slice(0, 5).map(j => { const e = jobLine(j); if (j.state === 'done') { e.classList.add('open'); e.onclick = () => { closeOverlay(); this.play(j.file) } } return e })) }
}

// ---- finished files, in place of the picture -------------------------------------------------------------------------
export class Viewer {
  el = h('div.viewer', { hidden: true }); private v?: HTMLVideoElement; file = ''; private onclose: () => void
  constructor(onclose: () => void) { this.onclose = onclose }
  get on() { return !this.el.hidden }
  open(o: { file: string; size?: number } | Output) {
    this.close(true); this.file = o.file; const still = /\.(png|gif)$/i.test(o.file), url = `${api.out(o.file)}`, bar = h('i'), time = h('span.dim'), say = h('div.none', { hidden: true }, 'this browser cannot play prores. open it from the folder.')
    let media: HTMLElement
    if (still) media = h('img' as string, { src: url, alt: o.file })
    else {
      const v = (this.v = h('video', { src: url, loop: true, autoplay: true, playsInline: true, onclick: () => this.toggle() })); media = v
      v.onerror = () => { v.hidden = true; say.hidden = false }
      const tick = () => { if (this.v !== v) return; requestAnimationFrame(tick); if (v.duration) { bar.style.width = `${v.currentTime / v.duration * 100}%`; time.textContent = `${v.currentTime.toFixed(2)} / ${v.duration.toFixed(2)}` } }; tick()
    }
    const scrub = h('div.bar.tall', { onpointerdown: (e: PointerEvent) => { const go = (e: PointerEvent) => { const r = scrub.getBoundingClientRect(); if (this.v?.duration) this.v.currentTime = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)) * this.v.duration }; go(e); scrub.setPointerCapture(e.pointerId); scrub.onpointermove = go; scrub.onpointerup = () => (scrub.onpointermove = null) } }, bar)
    fill(this.el, h('div.media', null, media, say), !still && scrub, h('div.line', null, h('span.name', null, o.file), o.size ? h('span.dimmer', null, bytes(o.size)) : null, time, h('span.gap'), h('button', { onclick: () => api.reveal(o.file) }, 'reveal'), h('a', { href: api.out(o.file, true), download: o.file }, 'download'), h('button', { onclick: () => this.close() }, 'close', h('span.key', null, 'esc'))))
    this.el.hidden = false
  }
  toggle() { if (this.v) this.v.paused ? void this.v.play() : this.v.pause() }
  close(silent = false) { if (!this.on) return; this.v?.pause(); this.v?.removeAttribute('src'); this.v?.load(); this.v = undefined; this.el.hidden = true; this.el.textContent = ''; if (!silent) this.onclose() }
}
