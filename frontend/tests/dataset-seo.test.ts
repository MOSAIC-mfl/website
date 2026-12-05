import { describe, expect, it } from 'vitest'
import type { RecordDetail } from '../src/lib/api/types'
import { datasetJsonLd, metaDescription } from '../src/components/dataset/seo'

const detail = (record: Partial<RecordDetail['record']> = {}) =>
  ({
    id: 'mosaic:MFL-2026-001',
    source: 'mosaic',
    local_id: 'MFL-2026-001',
    landscapes: [],
    landscapes_derived: false,
    facets: {},
    same_as: [],
    record: { title: 'LULC', description: 'Land use and land cover of the Central India Highlands.', ...record },
  }) as unknown as RecordDetail

const ORIGIN = 'https://mosaic-mfl.github.io'

describe('dataset page head', () => {
  it('keeps a short description and cuts a long one at a word', () => {
    expect(metaDescription('  Land  cover.  ')).toBe('Land cover.')
    expect(metaDescription(undefined)).toBeNull()
    const long = metaDescription('word '.repeat(60))!
    expect(long.length).toBeLessThanOrEqual(155)
    expect(long.endsWith('word…')).toBe(true)
  })

  it('describes the record as a schema.org Dataset from what it states', () => {
    const ld = datasetJsonLd(
      detail({
        license: 'CC-BY-4.0',
        doi: '10.5281/zenodo.1',
        keywords: ['land cover', { term: 'LULC' }],
        spatial: { bbox: [78, 21, 81, 23] },
        temporal: { start_date: '2001', end_date: '2024' },
        access: 'public',
        contact: [{ organization: 'CIAT', roles: ['producer'] }],
        data: [
          { name: 'a', locations: [{ url: 'https://x.org/a.tif' }], media_type: 'image/tiff' },
          { name: 'b', locations: [{ url: 'https://x.org/' }], access_method: 'landing_page' },
          { name: 'c', locations: [{ url: 'https://x.org/c.zip' }], access: 'restricted' },
        ],
      } as never),
      '/website',
      ORIGIN,
    )!
    expect(ld['@type']).toBe('Dataset')
    expect(ld.url).toBe('https://mosaic-mfl.github.io/website/catalogue/dataset/?id=mosaic:MFL-2026-001')
    expect(ld.identifier).toEqual(['https://doi.org/10.5281/zenodo.1', 'mosaic:MFL-2026-001'])
    expect(ld.license).toBe('https://spdx.org/licenses/CC-BY-4.0.html')
    expect(ld.keywords).toEqual(['land cover', 'LULC'])
    expect(ld.creator).toEqual([{ '@type': 'Organization', name: 'CIAT' }])
    expect(ld.temporalCoverage).toBe('2001/2024')
    // schema.org box is "south west north east"; the standard's bbox is [west, south, east, north]
    expect(ld.spatialCoverage).toEqual({ '@type': 'Place', geo: { '@type': 'GeoShape', box: '21 78 23 81' } })
    expect(ld.isAccessibleForFree).toBe(true)
    // only public downloads: not the landing page, not the restricted file
    expect(ld.distribution).toEqual([{ '@type': 'DataDownload', contentUrl: 'https://x.org/a.tif', encodingFormat: 'image/tiff' }])
  })

  it('leaves out what the record does not state, and gives no Dataset without a description', () => {
    const ld = datasetJsonLd(detail({ license: 'LicenseRef-source-terms' } as never), '/website', ORIGIN)!
    expect(ld).not.toHaveProperty('license')
    expect(ld).not.toHaveProperty('spatialCoverage')
    expect(ld).not.toHaveProperty('distribution')
    expect(ld.identifier).toBe('mosaic:MFL-2026-001')
    expect(datasetJsonLd(detail({ description: undefined }), '/website', ORIGIN)).toBeNull()
  })
})
