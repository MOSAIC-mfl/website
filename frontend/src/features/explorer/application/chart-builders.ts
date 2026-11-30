/**
 * Charts declared in a profile (story chapters): `builder` names how a series file becomes a chart.
 * Open for extension: a profile plugin can register more builders (registry.ts).
 */
import type { Annotation } from '../charts/svg-charts'
import type { Block, ChartSpec } from '../domain/blocks'
import { Options } from '../domain/options'
import { monthlyMeans, pick, seasonalTotals, sum, yearLabels } from '../domain/series'
import type { DataSource } from '../ports/data'
import { fillFields } from '../domain/template'

export type ChartBuilder = (o: Options, data: DataSource) => Promise<Block[]>

const fmt = (decimals: number, unit?: string) => (v: number) => `${v.toFixed(decimals)}${unit ? ` ${unit}` : ''}`

/** Annotations written with keys of the series ('2019', '2024-05') instead of indices. */
function annotations(o: Options, keys: string[], values: number[], format: (v: number) => string): Annotation[] {
  const at = (k: unknown) => keys.indexOf(String(k))
  return o.list('annotations').flatMap((a): Annotation[] => {
    const label = a.str('label')
    if (a.has('from')) {
      const from = at(a.raw('from'))
      const to = at(a.raw('to'))
      return from < 0 || to < 0 ? [] : [{ from, to, label, short: a.optStr('short') }]
    }
    const i = at(a.raw('at'))
    return i < 0 ? [] : [{ at: i, label: label.replace('{value}', format(values[i]).replace(/ \S+$/, '')), short: a.optStr('short') }]
  })
}

const chart = (title: string | undefined, spec: ChartSpec): Block => ({ type: 'chart', title, spec })

/** `multiples: {title, ...}`: one small chart per unit (district, sub-basin) under the main chart. */
const multiplesBlock = (m: Options, items: { title: string; total: string; spec: ChartSpec }[]): Block => ({
  type: 'multiples',
  title: m.str('title'),
  items,
})

/** The profile's `note` under the charts, if it has one. */
const noteBlocks = (o: Options): Block[] => (o.has('note') ? [{ type: 'note', text: o.str('note') }] : [])

/** Axis labels of a small chart: the first and the last only. */
const endLabels = (labels: string[]): string[] => labels.map((l, i) => (i === 0 || i === labels.length - 1 ? l : ''))

const seasonalTotal: ChartBuilder = async (o, data) => {
  const doc = await data.json(o.str('series'))
  const monthly = pick(doc, o.strList('path')) as Record<string, number | null>
  const rows = seasonalTotals(monthly, o.numList('months'))
  const keys = rows.map(([y]) => y)
  const decimals = o.num('decimals', 0)
  const values = rows.map(([, v]) => +v.toFixed(decimals))
  const [n0, n1] = o.numList('normal')
  const inNormal = rows.filter(([y]) => +y >= n0 && +y <= n1)
  const format = fmt(decimals, o.optStr('unit'))
  const spec: ChartSpec = {
    kind: 'line',
    options: {
      labels: yearLabels(keys),
      series: [{ name: o.optStr('series_name') ?? 'value', values }],
      format,
      tickFormat: (v) => Math.round(v),
      height: o.num('height', 150),
      annotations: annotations(o, keys, values, format),
      reference: inNormal.length
        ? { value: Math.round(sum(inNormal.map(([, v]) => v)) / inNormal.length), label: o.optStr('reference_label') ?? 'normal' }
        : undefined,
    },
  }
  return [chart(o.optStr('title'), spec)]
}

const monthlyMean: ChartBuilder = async (o, data) => {
  const doc = await data.json(o.str('series'))
  const points = (pick(doc, [o.str('points')]) ?? []) as Record<string, unknown>[]
  const dateKey = o.str('date')
  const valueKey = o.str('value')
  const means = monthlyMeans(points, (p) => String(p[dateKey]), (p) => Number(p[valueKey]))
  const keys = means.map(([k]) => k)
  const decimals = o.num('decimals', 2)
  const values = means.map(([, v]) => +v.toFixed(decimals))
  const format = fmt(decimals, o.optStr('unit'))
  const spec: ChartSpec = {
    kind: 'line',
    options: {
      labels: yearLabels(keys),
      series: [{ name: o.optStr('series_name') ?? 'value', values }],
      format,
      tickFormat: (v) => Math.round(v),
      height: o.num('height', 160),
      ...(o.bool('round_range') ? { min: Math.floor(Math.min(...values)), max: Math.ceil(Math.max(...values)) } : {}),
      annotations: annotations(o, keys, values, format),
    },
  }
  return [chart(o.optStr('title'), spec)]
}

const monthly: ChartBuilder = async (o, data) => {
  const doc = await data.json(o.str('series'))
  const series = pick(doc, o.strList('path')) as Record<string, number | null>
  const keys = Object.keys(series).sort()
  const values = keys.map((k) => series[k])
  const decimals = o.num('decimals', 2)
  const p = o.num('provisional', 0)
  const ref = o.sub('reference')
  const spec: ChartSpec = {
    kind: 'line',
    options: {
      labels: yearLabels(keys),
      series: [{ name: o.optStr('series_name') ?? 'value', values }],
      format: (v) => v.toFixed(decimals),
      tickFormat: (v) => v,
      height: o.num('height', 150),
      ...(o.has('min') ? { min: o.num('min') } : {}),
      ...(o.has('max') ? { max: o.num('max') } : {}),
      ...(p ? { today: keys.length - 1 - p, todayLabel: 'provisional', tipLabels: keys.map((k, i) => k + (i >= keys.length - p ? ' · provisional' : '')) } : {}),
      yTicks: o.has('y_ticks') ? o.numList('y_ticks') : null,
      annotations: annotations(o, keys, values.map((v) => v ?? NaN), (v) => v.toFixed(decimals)),
      reference: ref ? { value: ref.num('value'), label: ref.optStr('label') } : undefined,
    },
  }
  return [chart(o.optStr('title'), spec)]
}

const annualBars: ChartBuilder = async (o, data) => {
  const doc = await data.json(o.str('series'))
  const byYear = pick(doc, o.strList('path')) as Record<string, number>
  const years = Object.keys(byYear).sort()
  const values = years.map((y) => byYear[y])
  const decimals = o.num('decimals', 0)
  const unit = o.optStr('unit')
  const blocks: Block[] = [
    chart(o.optStr('title'), {
      kind: 'bars',
      options: {
        labels: years.map((y) => (+y % 5 === 0 ? y : '')),
        values,
        height: o.num('height', 140),
        format: (v) => `${Math.round(v).toLocaleString('en-US')}${unit ? ` ${unit}` : ''}`,
        highlight: o.has('highlight') ? years.indexOf(o.str('highlight')) : null,
        annotations: annotations(o, years, values, (v) => v.toFixed(decimals)),
      },
    }),
  ]
  const m = o.sub('multiples')
  if (m) {
    const regions = pick(doc, m.strList('path')) as Record<string, Record<string, number>>
    const names = m.strList('names').filter((n) => regions[n])
    const top = Math.max(...names.flatMap((n) => Object.values(regions[n])))
    const md = m.num('decimals', 1)
    const show = new Set(m.strList('label_years'))
    blocks.push(
      multiplesBlock(
        m,
        names.map((n) => ({
          title: n,
          total: `${Math.round(sum(Object.values(regions[n]))).toLocaleString('en-US')}${unit ? ` ${unit}` : ''}`,
          spec: {
            kind: 'bars',
            options: {
              labels: years.map((y) => (show.has(y) ? y : '')),
              values: years.map((y) => regions[n][y]),
              height: m.num('height', 78),
              format: (v) => `${v.toFixed(md)}${unit ? ` ${unit}` : ''}`,
              max: top,
              tickFormat: (v) => String(v),
              annotations: annotations(m, years, [], String),
            },
          },
        })),
      ),
    )
  }
  return blocks
}

/**
 * class-bars: one horizontal bar per class, largest first. Rows come from a list of objects
 * (`rows_path`, `label_field`, `value_field`, `group_field`) or from a {key: value} map
 * (`values_path`, with `labels_path` {key: label}; the key is the group). `groups` {group: {label,
 * colour}}, `tip` a template over the row ({label}, {value}, and every field of an object row).
 */
const classBars: ChartBuilder = async (o, data) => {
  const doc = await data.json(o.str('series'))
  type Row = { label: string; value: number; group?: string; fields: Record<string, unknown> }
  let rows: Row[]
  if (o.has('rows_path')) {
    const list = (pick(doc, o.strList('rows_path')) ?? []) as Record<string, unknown>[]
    const lf = o.optStr('label_field') ?? 'label'
    const vf = o.str('value_field')
    const gf = o.optStr('group_field')
    rows = list.map((r) => ({ label: String(r[lf]), value: Number(r[vf]), group: gf ? String(r[gf]) : undefined, fields: r }))
  } else {
    const values = (pick(doc, o.strList('values_path')) ?? {}) as Record<string, number>
    const labels = (o.has('labels_path') ? pick(doc, o.strList('labels_path')) : {}) as Record<string, string>
    rows = Object.entries(values).map(([k, v]) => ({ label: labels?.[k] ?? k, value: v, group: k, fields: { key: k } }))
  }
  const decimals = o.num('decimals', 0)
  const unit = o.optStr('unit')
  const format = (v: number) => `${v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${unit ? ` ${unit}` : ''}`
  const tip = o.optStr('tip')
  const sorted = [...rows].sort((a, b) => b.value - a.value)
  const spec: ChartSpec = {
    kind: 'hbars',
    rows: sorted.map((r) => ({
      label: r.label,
      value: r.value,
      group: r.group,
      tip: tip ? fillFields(tip, { ...r.fields, label: r.label, value: format(r.value) }) : undefined,
    })),
    options: {
      format,
      groups: (o.raw<Record<string, { label: string; colour: string }>>('groups') ?? null) as Record<string, { label: string; colour: string }> | null,
      max: o.has('max') ? o.num('max') : null,
    },
  }
  return [chart(o.optStr('title'), spec), ...noteBlocks(o)]
}

/**
 * class-sum: the area of chosen classes added up, per year, from a class-areas file shaped
 * {unit: {year: {class: area}}} at `zones_path`. `classes` the codes to add, `zone` the unit of the main
 * chart, `years_path` the year order (else the unit's keys), `year_labels_path` {year: label}.
 * `first_year: {label}` shades the first year (a caution, not a highlight), `note` a note under the
 * charts, `multiples: {title, names, height}` one small chart per unit on a shared scale.
 */
const classSum: ChartBuilder = async (o, data) => {
  const doc = await data.json(o.str('series'))
  const zones = (pick(doc, o.strList('zones_path')) ?? {}) as Record<string, Record<string, Record<string, number>>>
  const codes = (o.raw<(string | number)[]>('classes') ?? []).map(String)
  const zone = zones[o.str('zone')] ?? {}
  const years = o.has('years_path') ? ((pick(doc, o.strList('years_path')) ?? []) as (string | number)[]).map(String) : Object.keys(zone).sort()
  const labelOf = (o.has('year_labels_path') ? pick(doc, o.strList('year_labels_path')) : null) as Record<string, string> | null
  const labels = years.map((y) => labelOf?.[y] ?? y)
  const total = (z: Record<string, Record<string, number>>) => years.map((y) => sum(codes.map((c) => z[y]?.[c] ?? 0)))
  const decimals = o.num('decimals', 0)
  const unit = o.optStr('unit')
  const format = (v: number) => `${v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${unit ? ` ${unit}` : ''}`
  const first = o.sub('first_year')
  const shade: Annotation[] = first && years.length ? [{ from: 0, to: 0, label: first.str('label') }] : []
  const values = total(zone)
  const blocks: Block[] = [
    chart(o.optStr('title'), {
      kind: 'bars',
      options: { labels, values, format, height: o.num('height', 170), annotations: [...shade, ...annotations(o, years, values, format)] },
    }),
  ]
  const m = o.sub('multiples')
  if (m) {
    const names = m.strList('names').filter((n) => zones[n])
    const series = names.map((n) => total(zones[n]))
    const top = Math.max(...series.flat())
    blocks.push(
      multiplesBlock(
        m,
        names.map((n, i) => ({
          title: n,
          total: format(series[i].at(-1) ?? 0),
          spec: {
            kind: 'bars',
            options: { labels: endLabels(labels), values: series[i], height: m.num('height', 78), format, max: top, tickFormat: (v) => String(v) },
          },
        })),
      ),
    )
  }
  return [...blocks, ...noteBlocks(o)]
}

/**
 * year-lines: lines whose values are lists matched to a list of years (`years_path`), with gaps where
 * a value is null. `lines: [{name, path, colour}]` (paths may use `{zone}`), `zone` the unit of the main
 * chart. `left_out: {path, year_field, where: {field: value | [values]}, label}` marks the years of the
 * rows that match (`{zone}` in a where value; `label` a template over the row, e.g. `left out
 * ({valid_share|scale:100|fixed:0} % valid)`). `min`, `max`, `decimals`, `height`, `note`, and
 * `multiples: {title, names, height}` one small chart per unit on the same scale.
 */
const yearLines: ChartBuilder = async (o, data) => {
  const doc = await data.json(o.str('series'))
  const years = ((pick(doc, o.strList('years_path')) ?? []) as (string | number)[]).map(String)
  const lines = o.list('lines')
  const decimals = o.num('decimals', 2)
  const format = (v: number) => v.toFixed(decimals)
  const left = o.sub('left_out')
  const rows = left ? ((pick(doc, left.strList('path')) ?? []) as Record<string, unknown>[]) : []
  const where = left?.raw<Record<string, unknown>>('where') ?? {}
  const marks = (zone: string): Annotation[] => {
    if (!left) return []
    const fits = (r: Record<string, unknown>) =>
      Object.entries(where).every(([f, want]) =>
        (Array.isArray(want) ? want : [want]).some((w) => String(w).replaceAll('{zone}', zone) === String(r[f])),
      )
    const seen = new Set<number>()
    return rows.filter(fits).flatMap((r) => {
      const at = years.indexOf(String(r[left.str('year_field')]))
      if (at < 0 || seen.has(at)) return []
      seen.add(at)
      return [{ at, label: fillFields(left.str('label'), r), short: left.optStr('short') }]
    })
  }
  const spec = (zone: string, height: number, small = false): ChartSpec => ({
    kind: 'line',
    legend: !small,
    options: {
      labels: small ? endLabels(years) : years.map((y, i) => (+y % 5 === 0 || i === 0 ? y : '')),
      tipLabels: years,
      series: lines.map((l) => ({
        name: l.str('name'),
        values: ((pick(doc, l.strList('path'), { zone }) ?? []) as (number | null)[]).slice(0, years.length),
        colour: l.optStr('colour'),
      })),
      format,
      height,
      ...(o.has('min') ? { min: o.num('min') } : {}),
      ...(o.has('max') ? { max: o.num('max') } : {}),
      annotations: marks(zone),
    },
  })
  const blocks: Block[] = [chart(o.optStr('title'), spec(o.str('zone'), o.num('height', 180)))]
  const m = o.sub('multiples')
  if (m) {
    blocks.push(multiplesBlock(m, m.strList('names').map((n) => ({ title: n, total: '', spec: spec(n, m.num('height', 90), true) }))))
  }
  return [...blocks, ...noteBlocks(o)]
}

export const CORE_CHART_BUILDERS: Record<string, ChartBuilder> = {
  'class-bars': classBars,
  'class-sum': classSum,
  'seasonal-total': seasonalTotal,
  'monthly-mean': monthlyMean,
  monthly,
  'annual-bars': annualBars,
  'year-lines': yearLines,
}
