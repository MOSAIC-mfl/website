/**
 * Modules added for the Central India Highlands profile (IND-CH): the class-sum and year-lines chart
 * builders, class-at-point reading one raster per year, and the region-series year box (with Lake
 * Victoria's forest-loss click unchanged). Fake data, no browser.
 */
import { describe, expect, it } from 'vitest'
import { CORE_CHART_BUILDERS } from '../src/features/explorer/application/chart-builders'
import type { Block, ChartSpec } from '../src/features/explorer/domain/blocks'
import { Options } from '../src/features/explorer/domain/options'
import { classAtPoint, regionSeries } from '../src/features/explorer/inspectors/core'
import kvb from './fixtures-landscape-ken-lvb.json'
import type { RasterFile } from '../src/features/explorer/ports/data'
import type { ExplorerContext } from '../src/features/explorer/renderers/types'
import { FakeData, FakeEngine } from './explorer-fakes'

const specOf = (b: Block): ChartSpec => {
  if (b.type !== 'chart') throw new Error(`not a chart: ${b.type}`)
  return b.spec
}

describe('class-sum chart', () => {
  const areas = {
    years: [2017, 2018, 2019],
    year_labels: { '2017': '2017–18', '2018': '2018–19', '2019': '2019–20' },
    zones: {
      landscape: { '2017': { '8': 50, '9': 1, '10': 10, '11': 100 }, '2018': { '9': 2, '10': 20, '11': 200 }, '2019': { '10': 30 } },
      A: { '2017': { '10': 4 }, '2018': { '10': 6 }, '2019': { '10': 8 } },
      B: { '2017': { '9': 1 }, '2018': { '9': 1 }, '2019': { '9': 1 } },
    },
  }
  const build = (extra: Record<string, unknown> = {}) =>
    CORE_CHART_BUILDERS['class-sum'](
      new Options(
        {
          builder: 'class-sum',
          series: 'series/areas.json',
          zones_path: ['zones'],
          years_path: ['years'],
          year_labels_path: ['year_labels'],
          classes: [9, 10, 11],
          zone: 'landscape',
          unit: 'km²',
          ...extra,
        },
        'chart',
      ),
      new FakeData({ 'series/areas.json': areas }),
    )

  it('adds the chosen classes per year, leaves the others out, and labels the years', async () => {
    const [main] = await build()
    const spec = specOf(main)
    expect(spec.kind).toBe('bars')
    if (spec.kind === 'bars') {
      expect(spec.options.values).toEqual([111, 222, 30]) // class 8 not counted; a missing class is 0
      expect(spec.options.labels).toEqual(['2017–18', '2018–19', '2019–20'])
      expect(spec.options.annotations).toEqual([])
    }
  })

  it('shades the first year, adds small charts per unit on one scale, and the note', async () => {
    const blocks = await build({
      first_year: { label: 'First year' },
      note: 'Compare with care.',
      multiples: { title: 'By district', names: ['A', 'B', 'missing'] },
    })
    const spec = specOf(blocks[0])
    if (spec.kind === 'bars') expect(spec.options.annotations).toEqual([{ from: 0, to: 0, label: 'First year' }])
    const m = blocks[1]
    expect(m.type).toBe('multiples')
    if (m.type === 'multiples') {
      expect(m.items.map((i) => [i.title, i.total])).toEqual([
        ['A', '8 km²'],
        ['B', '1 km²'],
      ])
      const a = m.items[0].spec
      if (a.kind === 'bars') expect(a.options).toMatchObject({ values: [4, 6, 8], max: 8 })
    }
    expect(blocks[2]).toEqual({ type: 'note', text: 'Compare with care.' })
  })
})

describe('year-lines chart', () => {
  const ndvi = {
    years: [2000, 2001, 2002, 2003],
    zones: {
      landscape: { TM_ETM: { mean_peak_ndvi: [0.5, null, 0.6, 0.55] }, OLI: { mean_peak_ndvi: [null, null, 0.62, 0.6] } },
      Jabalpur: { TM_ETM: { mean_peak_ndvi: [0.4, 0.45, null, 0.5] }, OLI: { mean_peak_ndvi: [null, null, null, 0.52] } },
    },
    dropped: [
      { zone: 'Jabalpur', harvest_year: 2002, sensor: 'TM_ETM', valid_share: 0.5063 },
      { zone: 'Jabalpur', harvest_year: 2002, sensor: 'ALL', valid_share: 0.5063 },
      { zone: 'landscape', harvest_year: 2001, sensor: 'ALL', valid_share: 0.4 },
    ],
  }
  const build = (extra: Record<string, unknown> = {}) =>
    CORE_CHART_BUILDERS['year-lines'](
      new Options(
        {
          builder: 'year-lines',
          series: 'series/ndvi.json',
          years_path: ['years'],
          zone: 'landscape',
          lines: [
            { name: 'Landsat 5 and 7', path: ['zones', '{zone}', 'TM_ETM', 'mean_peak_ndvi'] },
            { name: 'Landsat 8 and 9', path: ['zones', '{zone}', 'OLI', 'mean_peak_ndvi'], colour: '#c97d1b' },
          ],
          left_out: {
            path: ['dropped'],
            year_field: 'harvest_year',
            where: { zone: '{zone}', sensor: ['TM_ETM', 'OLI'] },
            label: 'left out ({valid_share|scale:100|fixed:0} % valid)',
          },
          min: 0.1,
          max: 0.9,
          ...extra,
        },
        'chart',
      ),
      new FakeData({ 'series/ndvi.json': ndvi }),
    )

  it('draws one line per series with gaps where a value is null', async () => {
    const [main] = await build()
    const spec = specOf(main)
    expect(spec.kind).toBe('line')
    if (spec.kind === 'line') {
      expect(spec.options.series).toEqual([
        { name: 'Landsat 5 and 7', values: [0.5, null, 0.6, 0.55], colour: undefined },
        { name: 'Landsat 8 and 9', values: [null, null, 0.62, 0.6], colour: '#c97d1b' },
      ])
      expect(spec.options.tipLabels).toEqual(['2000', '2001', '2002', '2003'])
      expect(spec.options).toMatchObject({ min: 0.1, max: 0.9 })
      // the landscape's only left-out row is of the combined sensor group, which has no line
      expect(spec.options.annotations).toEqual([])
    }
  })

  it('marks the left-out years of each unit once, in the small charts too', async () => {
    const blocks = await build({ zone: 'Jabalpur', multiples: { title: 'By district', names: ['Jabalpur'] }, note: 'n' })
    const spec = specOf(blocks[0])
    if (spec.kind === 'line') expect(spec.options.annotations).toEqual([{ at: 2, label: 'left out (51 % valid)', short: undefined }])
    const m = blocks[1]
    if (m.type === 'multiples') {
      const s = m.items[0].spec
      if (s.kind === 'line') expect(s.options.annotations?.map((a) => a.at)).toEqual([2])
    }
    expect(blocks[2]).toEqual({ type: 'note', text: 'n' })
  })
})

describe('region-series boxes', () => {
  const lvb = (kvb as unknown as Record<string, unknown>)
  const findRegionSeries = (o: unknown): Record<string, unknown>[] => {
    if (!o || typeof o !== 'object') return []
    const r = o as Record<string, unknown>
    return r.kind === 'region-series' ? [r] : Object.values(r).flatMap(findRegionSeries)
  }
  const square = (x0: number, y0: number) => ({
    type: 'Polygon',
    coordinates: [[[x0, y0], [x0 + 1, y0], [x0 + 1, y0 + 1], [x0, y0 + 1], [x0, y0]]],
  })
  const series = {
    version: 'v1',
    regions: {
      'Lake Victoria Basin': { '2001': 10, '2002': 20, '2003': 30 },
      Nyando: { '2001': 1, '2002': 2, '2003': 4 },
    },
  }
  const ctx = {
    engine: new FakeEngine(),
    data: new FakeData({
      'series/forest_loss.json': series,
      'vectors/subbasins.geojson': { features: [{ properties: { name: 'Nyando' }, geometry: square(35, -1) }] },
    }),
    place: () => 'here',
  } as unknown as ExplorerContext

  it('Lake Victoria forest loss (no new options): the same boxes as before', async () => {
    const o = findRegionSeries(lvb)[0]
    expect(o.kpi_upto).toBe('Loss 2001–{year}')
    const out = (await regionSeries(new Options(o, 'inspect')).inspect(ctx, { lng: 35.5, lat: -0.5 }, { year: '2002', overlayTitle: 'Forest loss' }))!
    expect(out.title).toBe('Tree-cover loss · Nyando')
    expect(out.blocks[0]).toEqual({
      type: 'kpis',
      items: [
        { label: 'Loss 2001–2002', value: '3', unit: 'km²', lead: true },
        { label: 'Full record', value: '7', unit: 'km²' },
        { label: 'Cover threshold', value: '≥30 % (2000)', size: 16 },
      ],
    })
  })

  it('shows the selected year alone and hides the sum up to it when asked', async () => {
    const o = {
      series: 'series/forest_loss.json',
      regions_path: ['regions'],
      default_region: 'Lake Victoria Basin',
      polygons: 'vectors/subbasins.geojson',
      title: '{region}',
      unit: 'detections',
      kpi_year: 'Detections in {year}',
      hide_upto: true,
      kpi_total: '2001–2003',
      chart_title: '{region}',
    }
    const at = (lng: number, year: string) => regionSeries(new Options(o, 'inspect')).inspect(ctx, { lng, lat: -0.5 }, { year, overlayTitle: 'Fires' })
    expect((await at(35.5, '2002'))!.blocks[0]).toEqual({
      type: 'kpis',
      items: [
        { label: 'Detections in 2002', value: '2', unit: 'detections', lead: true },
        { label: '2001–2003', value: '7', unit: 'detections' },
      ],
    })
    const outside = (await at(20, '2003'))! // no polygon: the default region
    expect(outside.title).toBe('Lake Victoria Basin')
    if (outside.blocks[0].type === 'kpis') expect(outside.blocks[0].items[0].value).toBe('30')
  })
})

describe('class-at-point with one raster per year', () => {
  const raster = (value: number): RasterFile => ({
    width: 1,
    height: 1,
    origin: [79, 25],
    resolution: [1, -1],
    async read() {
      return [[value]]
    },
  })

  it('reads the file of the selected year', async () => {
    const ctx = {
      engine: new FakeEngine(),
      data: new FakeData({ 'query/lulc_2017.tif': raster(9), 'query/lulc_2023.tif': raster(10) }),
      place: () => 'here',
    } as unknown as ExplorerContext
    const inspector = classAtPoint(
      new Options(
        {
          asset: 'query/lulc_{year}.tif',
          title: 'Land cover at {place}',
          classes: [
            { value: 9, name: 'Single Non-Kharif Cropping' },
            { value: 10, name: 'Double Cropping' },
          ],
        },
        'inspect',
      ),
    )
    for (const [year, name] of [
      ['2023', 'Double Cropping'],
      ['2017', 'Single Non-Kharif Cropping'],
    ]) {
      const out = await inspector.inspect(ctx, { lng: 79.5, lat: 24.5 }, { year, overlayTitle: 'Land cover' })
      const kpis = out!.blocks[0]
      if (kpis.type === 'kpis') expect(kpis.items[0]).toMatchObject({ label: `Class · ${year}`, value: name })
    }
  })

  it('shows nothing, and reads no file, when no year is selected', async () => {
    const data = new FakeData({})
    const ctx = { engine: new FakeEngine(), data, place: () => 'here' } as unknown as ExplorerContext
    const inspector = classAtPoint(new Options({ asset: 'query/lulc_{year}.tif', title: 'Land cover at {place}', classes: [] }, 'inspect'))
    expect(await inspector.inspect(ctx, { lng: 79.5, lat: 24.5 }, { overlayTitle: 'Land cover' })).toBeNull()
  })
})
