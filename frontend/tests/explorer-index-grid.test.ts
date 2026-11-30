/**
 * index-grid with several monthly indices in one grid folder (IND-CH: SPI-3, SPEI-3, SPEI-12): each
 * index dates its bands from its own app_meta.json entry (`months`) and reads the area's series at
 * `basin_path`. Without the two options it reads months_spi3 and `monthly`, as KEN-LVB and PER-PCL.
 * Fake engine and data, no browser.
 */
import { describe, expect, it } from 'vitest'
import type { Block } from '../src/features/explorer/domain/blocks'
import type { OverlayConfig } from '../src/features/explorer/domain/config'
import type { GridStack } from '../src/features/explorer/ports/data'
import type { GridMeta } from '../src/features/explorer/renderers/grid'
import { IndexGridRenderer } from '../src/features/explorer/renderers/index-grid'
import type { ExplorerContext } from '../src/features/explorer/renderers/types'
import { FakeData, FakeEngine } from './explorer-fakes'

/** one grid cell over (79.5, 24.5); SPI-3 from 2000-03 (4 months), SPEI-12 from 2000-12 (3 months) */
const meta = {
  width: 1,
  height: 1,
  transform: [1, 0, 79, 0, -1, 25],
  scale: 0.1,
  normal: '1991-2020',
  months: { start: '2000-01', n_precip: 6 },
  months_spi3: { start: '2000-03', n: 4 },
  months_spei12: { start: '2000-12', n: 3 },
  ranges: {},
  years: {},
} as unknown as GridMeta

/** per-cell series files: the values stored x 100 */
const cells: Record<string, number[]> = {
  'grid/spi3_cells.bin': [10, 20, 30, 40],
  'grid/spei12_cells.bin': [-150, -160, -210],
}

/** low-rainfall check (`qc`): per calendar month a normal 3-month total (mm x 10), then a second band */
const qcStack: GridStack = { width: 1, height: 1, bands: Array.from({ length: 24 }, (_, i) => [i < 12 ? 150 : 0]) }

class GridFakeData extends FakeData {
  async bytes(path = ''): Promise<ArrayBuffer> {
    return new Int16Array(cells[path]).buffer
  }
  async grid(path = ''): Promise<GridStack> {
    if (path.endsWith('qc.tif')) return qcStack
    throw new Error('no stack needed')
  }
}

const context = (): ExplorerContext => {
  const shared = new Map<string, unknown>()
  return {
    engine: new FakeEngine(),
    assets: undefined as never,
    data: new GridFakeData({
      'grid/app_meta.json': meta,
      'series/spi3_region.json': { monthly: { '2000-06': 0.35 } },
      'series/spei_region.json': { spei3: { monthly: {} }, spei12: { monthly: { '2001-02': -1.9 } } },
    }),
    place: () => 'here',
    shared: <T,>(key: string, make: () => T): T => {
      if (!shared.has(key)) shared.set(key, make())
      return shared.get(key) as T
    },
  }
}

const overlay = (extra: Record<string, unknown>): IndexGridRenderer =>
  new IndexGridRenderer(
    {
      id: 'idx',
      group: 'Climate',
      title: 'Drought',
      kind: 'index-grid',
      grid: 'grid/',
      scale: 0.01,
      range: [-3, 3],
      ramp: ['#543005', '#003c30'],
      source: 'test',
      classes: [{ max: -2, label: 'extremely dry' }, { max: -1.5, label: 'severely dry' }, { label: 'other' }],
      ...extra,
    } as unknown as OverlayConfig,
    { inspector: () => null },
  )

const kpis = (blocks: Block[]) => (blocks.find((b) => b.type === 'kpis') as Extract<Block, { type: 'kpis' }>).items

describe('index-grid: several indices in one grid folder', () => {
  it('without the new options reads months_spi3 and the `monthly` series, as before', async () => {
    const ctx = context()
    const r = overlay({ stack: 'spi3.tif', cells: 'spi3_cells.bin', basin_series: 'series/spi3_region.json', short: 'SPI-3' })
    expect(await r.available(ctx)).toBe(true)
    const view = { time: r.initialTime(), variant: null }
    expect(r.timeControl(view)?.caption.strong).toBe('2000-06')
    const out = await r.inspect(ctx, { lng: 79.5, lat: 24.5 }, view)
    const items = kpis(out!.blocks)
    expect(items[0]).toMatchObject({ label: 'SPI-3 · 2000-06', value: '0.40' })
    expect(items[1].value).toBe('0.35')
  })

  it('dates SPEI-12 from months_spei12 and reads its area series at basin_path', async () => {
    const ctx = context()
    const r = overlay({
      stack: 'spei12.tif',
      cells: 'spei12_cells.bin',
      months: 'months_spei12',
      basin_series: 'series/spei_region.json',
      basin_path: ['spei12', 'monthly'],
      short: 'SPEI-12',
    })
    expect(await r.available(ctx)).toBe(true)
    const view = { time: r.initialTime(), variant: null }
    // the last of 3 months from 2000-12, not the last of SPI-3's 4 months from 2000-03
    expect(r.timeControl(view)).toMatchObject({ slider: { max: 2 }, caption: { strong: '2001-02' } })
    expect(r.presetTime(view.time, { month: '2000-12' })).toEqual({ month: 0 })
    const out = await r.inspect(ctx, { lng: 79.5, lat: 24.5 }, view)
    const items = kpis(out!.blocks)
    expect(items[0]).toMatchObject({ label: 'SPEI-12 · 2001-02', value: '-2.10', sub: 'extremely dry' })
    expect(items[1].value).toBe('-1.90')
  })

  it('names its own index in the low-rainfall note, not SPI', async () => {
    const ctx = context()
    const r = overlay({
      stack: 'spei12.tif',
      cells: 'spei12_cells.bin',
      months: 'months_spei12',
      basin_series: 'series/spei_region.json',
      basin_path: ['spei12', 'monthly'],
      short: 'SPEI-12',
      qc: 'qc.tif',
    })
    expect(await r.available(ctx)).toBe(true)
    const out = await r.inspect(ctx, { lng: 79.5, lat: 24.5 }, { time: r.initialTime(), variant: null })
    const note = out!.blocks.find((b) => b.type === 'note')
    expect(note).toMatchObject({ text: expect.stringContaining('SPEI-12 values in this window') })
  })

  it('is not available when app_meta.json has no entry for its months', async () => {
    const r = overlay({ stack: 'x.tif', cells: 'x.bin', months: 'months_spei6', basin_series: 'series/spei_region.json' })
    expect(await r.available(context())).toBe(false)
  })
})
