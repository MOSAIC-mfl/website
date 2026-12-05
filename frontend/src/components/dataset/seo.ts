/**
 * What search engines read on a dataset page. The page is drawn in the browser from mosaic-api, so
 * its static HTML only says "Dataset | MOSAIC"; once the record is loaded, the page adds a
 * description, a canonical address (path + ?id=) and a schema.org Dataset in JSON-LD, the markup
 * Google Dataset Search reads. Only what the record states is used: nothing is filled in.
 */
import type { RecordDetail } from '../../lib/api/types'
import { datasetHref } from '../../lib/domain/present'
import { licenseUrl, producers, spdxOf, urlOf } from './view'

const MAX_DESCRIPTION = 155

/** The record's description cut at a word to fit a search result; null when it has none. */
export function metaDescription(text: string | undefined): string | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  if (t.length <= MAX_DESCRIPTION) return t
  const cut = t.slice(0, MAX_DESCRIPTION - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > 80 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`
}

/** The page's own address: path and ?id=, nothing else. */
export const datasetUrl = (d: RecordDetail, base: string, origin: string): string => new URL(datasetHref(base, d.id), origin).href

/** schema.org GeoShape box: "south west north east". The standard's bbox is [west, south, east, north]. */
function box(d: RecordDetail): string | null {
  const b = d.record.spatial?.bbox
  if (!b || !b.length) return null
  const first = (Array.isArray(b[0]) ? b[0] : b) as number[]
  const [w, s, e, n] = first.length === 6 ? [first[0], first[1], first[3], first[4]] : first
  return [s, w, n, e].every((v) => typeof v === 'number') ? `${s} ${w} ${n} ${e}` : null
}

/** ISO 8601 period: "2001/2024", "2001/.." for an open series, or one date. */
function period(d: RecordDetail): string | null {
  const t = d.record.temporal
  if (!t) return null
  if (t.start_date) return `${t.start_date}/${t.end_date ?? '..'}`
  return t.date ?? null
}

export function datasetJsonLd(d: RecordDetail, base: string, origin: string): Record<string, unknown> | null {
  const r = d.record
  if (!r.title || !r.description) return null
  const spdx = spdxOf(r)
  const license = spdx ? `https://spdx.org/licenses/${spdx}.html` : licenseUrl(r)
  const keywords = (r.keywords ?? []).map((k) => (typeof k === 'string' ? k : k.term)).filter(Boolean)
  const makers = producers(r)
  const where = box(d)
  const when = period(d)
  const downloads = (r.data ?? [])
    .filter((p) => p.access_method === undefined || p.access_method === 'download')
    .filter((p) => (p.access ?? r.access) === 'public' && urlOf(p))
    .map((p) => ({ '@type': 'DataDownload', contentUrl: urlOf(p), ...(p.media_type ? { encodingFormat: p.media_type } : {}) }))

  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: r.title,
    description: r.description,
    url: datasetUrl(d, base, origin),
    identifier: r.doi ? [`https://doi.org/${r.doi}`, d.id] : d.id,
    ...(keywords.length ? { keywords } : {}),
    ...(license ? { license } : {}),
    ...(makers ? { creator: makers.split(', ').map((name) => ({ '@type': 'Organization', name })) } : {}),
    ...(when ? { temporalCoverage: when } : {}),
    ...(where ? { spatialCoverage: { '@type': 'Place', geo: { '@type': 'GeoShape', box: where } } } : {}),
    ...(r.access ? { isAccessibleForFree: r.access === 'public' } : {}),
    ...(downloads.length ? { distribution: downloads } : {}),
    includedInDataCatalog: { '@type': 'DataCatalog', name: 'MOSAIC', url: new URL(`${base}/catalogue/`, origin).href },
  }
}

/** Put the record's description, canonical address and JSON-LD in <head>; returns the undo. */
export function applyDatasetHead(doc: Document, d: RecordDetail, base: string): () => void {
  const origin = doc.location.origin
  const undo: (() => void)[] = []

  const description = metaDescription(d.record.description)
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (meta && description) {
    const before = meta.content
    meta.content = description
    undo.push(() => { meta.content = before })
  }

  const add = (el: HTMLElement) => {
    doc.head.appendChild(el)
    undo.push(() => el.remove())
  }
  const link = doc.createElement('link')
  link.rel = 'canonical'
  link.href = datasetUrl(d, base, origin)
  add(link)

  const ld = datasetJsonLd(d, base, origin)
  if (ld) {
    const script = doc.createElement('script')
    script.type = 'application/ld+json'
    script.textContent = JSON.stringify(ld)
    add(script)
  }
  return () => undo.forEach((f) => f())
}
