type Kid = Node | string | number | null | undefined | false
/** `h('div.row', {onclick}, …kids)`: the whole UI framework */
export function h<K extends string>(sel: K, props?: Record<string, any> | null, ...kids: (Kid | Kid[])[]): K extends `canvas${string}` ? HTMLCanvasElement : K extends `video${string}` ? HTMLVideoElement : K extends `input${string}` ? HTMLInputElement : HTMLElement {
  const [tag, ...cls] = sel.split('.'), e = document.createElement(tag || 'div') as any
  if (cls.length) e.className = cls.join(' ')
  for (const k in props) { const v = props[k]; if (k.startsWith('on') || k in e) e[k] = v; else if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v) }
  add(e, kids); return e
}
export const add = (e: Element, kids: any[]) => { for (const k of kids.flat(3)) if (k !== null && k !== undefined && k !== false && k !== '') e.append(k instanceof Node ? k : String(k)) }
export const fill = (e: Element, ...kids: (Kid | Kid[])[]) => { e.textContent = ''; add(e, kids) }

/** a value that survives reloads */
export function stored<T>(key: string, dflt: T) {
  let v: T; try { v = JSON.parse(localStorage.getItem('moon.' + key) ?? 'null') ?? dflt } catch { v = dflt }
  return { get: () => v, set: (x: T) => { v = x; try { localStorage.setItem('moon.' + key, JSON.stringify(x)) } catch {} } }
}

/** pointer drag with capture; `move` receives the current event */
export function drag(el: HTMLElement, down: (e: PointerEvent) => ((e: PointerEvent) => void) | void, up?: () => void) {
  el.addEventListener('pointerdown', e => {
    if (e.button) return
    const move = down(e); if (!move) return
    e.preventDefault(); el.setPointerCapture(e.pointerId)
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); up?.() }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  })
}
export const clock = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}` }
export const span = (s: number) => (s < 60 ? `${+s.toFixed(1)}s` : `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, '0')}`)
export const bytes = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`)
