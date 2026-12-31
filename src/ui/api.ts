import type { Job, SceneInfo } from '../node/server.ts'
import type { MediaInfo } from '../node/media.ts'
import type { Marks, MediaOpts } from '../core/media.ts'
export type { MediaInfo }
import type { Op, ShotText } from '../node/montage.ts'
export type { Op, ShotText }
export type { Job, SceneInfo }
export interface Output { file: string; size: number; mtime: number }

async function call(method: string, url: string, body?: any) {
  const r = await fetch('/api/' + url, { method, ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
  const j = await r.json().catch(() => ({ error: `studio server: ${r.status}` }))
  if (!r.ok) throw new Error(j.error); return j
}
const q = encodeURIComponent
export const api = {
  read: (name: string): Promise<{ name: string; source: string }> => call('GET', `scene/${q(name)}`),
  write: (name: string, source: string) => call('PUT', `scene/${q(name)}`, { source }),
  create: (o: { name: string; from?: string; source?: string }) => call('POST', 'create', o),
  rename: (from: string, to: string) => call('POST', 'rename', { from, to }),
  /** the shots of a film as its source writes them, after one edit */
  montage: (name: string, source: string, op?: Op): Promise<{ source: string; shots: ShotText[] }> => call('POST', 'montage', { name, source, op }),
  film: (name: string, scenes: string[]) => call('POST', 'film', { name, scenes }),
  meta: (o: Partial<SceneInfo>) => call('POST', 'meta', o),
  diagnose: (name: string): Promise<{ ok: boolean; message: string; line?: number; column?: number }> => call('GET', `diagnose/${q(name)}`),
  render: (o: any): Promise<Job> => call('POST', 'render', o),
  cancel: (id: number) => call('DELETE', `render/${id}`),
  reveal: (file: string) => call('POST', 'reveal', { file }),
  posters: () => call('POST', 'posters', {}),
  poster: (name: string, v: number) => `/api/poster/${q(name)}?v=${v}`,
  trash: (name: string) => call('POST', 'trash', { name }),
  folder: () => call('POST', 'folder', {}),
  out: (file: string, download = false) => `/api/out/${q(file)}${download ? '?download' : ''}`,
  cache: (key: string) => `/api/cache/${key}`,
  mediaInfo: (file: string): Promise<{ name: string; pack: boolean; marks?: Marks; depth: number; cut: number; v: number }> => call('GET', `media-info?file=${q(file)}`),
  mediaPart: (file: string, part: string, v: number, o: MediaOpts) => `/api/media?${new URLSearchParams({ file, part, v: String(v), ...Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined).map(([k, x]) => [k, String(x)])) })}`,
  /** a file dropped on the studio: copied into media/, then looked at */
  async addMedia(f: File): Promise<{ file: string }> { const r = await fetch(`/api/media/${q(f.name)}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: f }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j },
  audio: (file: string) => `/api/audio?file=${q(file)}`,
}
export interface Events { scenes: SceneInfo[]; outputs: Output[]; jobs: Job[]; files: { scenes: string[]; core: boolean }; show: Show; media: { list: MediaInfo[]; /** being looked at right now */ looking: string[]; /** what just changed */ changed: string[] }; posters: Posters }
/** v changes with the picture */
export type Posters = Record<string, { v?: number; error?: string }>
/** `moon show`: the terminal drives the studio */
export interface Show { scene?: string; t?: number; format?: string; play?: boolean }
export function listen(on: { [K in keyof Events]: (d: Events[K]) => void } & { link: (up: boolean) => void }) {
  const es = new EventSource('/api/events')
  for (const k of ['scenes', 'outputs', 'jobs', 'files', 'show', 'media', 'posters'] as const) es.addEventListener(k, e => (on[k] as any)(JSON.parse((e as MessageEvent).data)))
  es.onopen = () => on.link(true); es.onerror = () => on.link(false)
}
