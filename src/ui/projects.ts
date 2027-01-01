// All the projects of the instance at once: a picture for each, type to find, enter to open. Pictures come from `moon posters`.
import { h, fill, span } from './dom.ts'
import { api, type SceneInfo, type Output, type Posters } from './api.ts'

export interface ProjectActions { open(name: string): void; make(): void; film(): void; duplicate(name: string): void; rename(name: string): void; trash(name: string): void; closed(): void }
export class Projects {
  private input = h('input', { spellcheck: false, placeholder: 'find', 'aria-label': 'find a project' }); private count = h('span.dimmer'); private grid = h('div.grid', { role: 'listbox', 'aria-label': 'projects' })
  el = h('section.projects', { hidden: true }, h('div.line.find', null, this.input, this.count, h('span.gap'), h('button', { onclick: () => api.folder(), title: 'show the folder' }, window.MOON.home), h('button.on', { onclick: () => this.act.film(), title: 'several scenes on one timeline' }, 'new film'), h('button.on', { onclick: () => this.act.make() }, 'new project')), this.grid)
  private act: ProjectActions; private all: SceneInfo[] = []; private hits: SceneInfo[] = []; private films: Output[] = []; private posters: Posters = {}; private sel = ''; private current = ''; private hover: any
  constructor(act: ProjectActions) {
    this.act = act; this.input.oninput = () => { this.sel = ''; this.draw() }
    this.input.onkeydown = e => {
      if (e.metaKey || e.ctrlKey) return
      e.stopPropagation(); const cols = getComputedStyle(this.grid).gridTemplateColumns.split(' ').length, step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols } as Record<string, number>)[e.key]
      if (step) { e.preventDefault(); const i = this.hits.findIndex(s => s.name === this.sel), j = i + step; if (this.hits[j]) this.mark(this.hits[j].name, true) }
      else if (e.key === 'Enter') { e.preventDefault(); if (this.sel) this.act.open(this.sel) }
      else if (e.key === 'Escape') { e.preventDefault(); if (this.input.value) { this.input.value = ''; this.draw() } else if (this.current) this.act.closed() }
    }
  }
  /** its picture, if there is one */
  picture(name: string) { const v = this.posters[name]?.v; return v ? api.poster(name, v) : '' }
  get on() { return !this.el.hidden }
  open(current: string) { this.current = this.sel = current; this.input.value = ''; this.el.hidden = false; this.draw(); this.focus(); this.grid.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); void api.posters().catch(() => {}) }
  close() { this.el.hidden = true; this.grid.textContent = '' }
  focus() { this.input.focus({ preventScroll: true }) }
  set(o: { scenes?: SceneInfo[]; films?: Output[]; posters?: Posters }) {
    const pics = o.posters && !o.scenes && !o.films; if (o.scenes) this.all = [...o.scenes]; if (o.films) this.films = o.films.filter(f => !/\.png$/i.test(f.file)); if (o.posters) this.posters = o.posters
    if (!this.on) return
    if (!pics) { if (o.scenes) void api.posters().catch(() => {}); return this.draw() }
    for (const c of this.grid.querySelectorAll<HTMLElement>('.project')) { const s = this.all.find(s => s.name === c.dataset.name); if (s) this.paint(c.querySelector('.poster')!, s) }
  }
  /** films of a scene, not those of a scene whose name merely starts the same */
  private filmsOf(name: string) { const longer = this.all.filter(s => s.name.startsWith(`${name}-`)); const base = (f: Output) => f.file.split('/').pop()!; return this.films.filter(f => (base(f).startsWith(`${name}.`) || base(f).startsWith(`${name}-`)) && !longer.some(s => base(f).startsWith(s.name))) }
  private paint(box: HTMLElement, s: SceneInfo) {
    const p = this.posters[s.name], key = p?.error ? 'error' : p?.v ? String(p.v) : 'wait'; if (box.dataset.key === key) return; box.dataset.key = key
    fill(box, p?.v ? h('img' as string, { src: api.poster(s.name, p.v), alt: '', draggable: false }) : h('span' + (p?.error ? '.warm' : '.dimmer'), { title: p?.error ?? '' }, p?.error ? 'does not run' : '·'))
  }
  private mark(name: string, scroll = false) { this.sel = name; for (const c of this.grid.querySelectorAll<HTMLElement>('.project')) { const on = c.dataset.name === name; c.classList.toggle('on', on); c.setAttribute('aria-selected', String(on)); if (on && scroll) c.scrollIntoView({ block: 'nearest' }) } }
  private draw() {
    const q = this.input.value.trim().toLowerCase().split(/\s+/).filter(Boolean); this.hits = this.all.filter(s => q.every(w => `${s.name} ${s.title ?? ''} ${s.about ?? ''}`.toLowerCase().includes(w)))
    if (!this.hits.some(s => s.name === this.sel)) this.sel = this.hits[0]?.name ?? ''
    this.count.textContent = q.length ? `${this.hits.length} of ${this.all.length}` : `${this.all.length} ${this.all.length === 1 ? 'project' : 'projects'}`
    const small = (label: string, run: () => void) => h('button', { tabIndex: -1, onclick: (e: Event) => { e.stopPropagation(); run() } }, label)
    fill(this.grid, this.hits.map(s => {
      const box = h('div.poster'), films = this.filmsOf(s.name); let over = false; this.paint(box, s)
      const cell = h('div.project', { role: 'option', 'data-name': s.name, title: s.about ?? '', onclick: () => this.act.open(s.name),
        // a real movement, not the grid scrolling under a still pointer
        onpointermove: () => { if (over) return; over = true; this.mark(s.name); const f = films.find(f => f.file.split('/').pop() === `${s.name}.mp4`) ?? films.find(f => f.file.endsWith('.mp4')); clearTimeout(this.hover); if (f) this.hover = setTimeout(() => this.preview(box, f.file), 350) },
        onpointerleave: () => { over = false; clearTimeout(this.hover); this.still(box) } }, box,
        h('div.what', null, h('span.name', null, s.name), h('span.dimmer', null, [films.length ? `${films.length} ${films.length === 1 ? 'film' : 'films'}` : '', s.duration ? span(s.duration) : ''].filter(Boolean).join('   '))),
        h('div.about', null, s.about ?? s.title ?? ''), h('div.acts', null, small('duplicate', () => this.act.duplicate(s.name)), small('rename', () => this.act.rename(s.name)), small('trash', () => this.act.trash(s.name))))
      return cell
    }))
    if (!this.hits.length) fill(this.grid, h('div.item.none', null, this.all.length ? 'nothing with that name' : 'no projects yet'))
    this.mark(this.sel)
  }
  /** the finished film plays where its picture was */
  private preview(box: HTMLElement, file: string) { this.still(box); const v = h('video', { src: api.out(file), muted: true, loop: true, playsInline: true }); v.oncanplay = () => { v.classList.add('ready') }; box.append(v); v.play().catch(() => {}) }
  private still(box: HTMLElement) { const v = box.querySelector('video'); if (v) { v.pause(); v.removeAttribute('src'); v.load(); v.remove() } }
}
