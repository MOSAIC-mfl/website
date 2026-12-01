# Landscapes and the map explorer

The Landscapes page (`/landscapes`, Lizeth's explorer in `components/landscapes/`) shows every living
landscape: selector, photos, locator map, key insights and a section menu. Its catalogue figures and
which landscapes have a map profile are read from mosaic-api when the page opens
(`GET /v1/landscapes`, `GET /v1/landscapes/{code}`), so a new dataset or profile needs no rebuild.

**Map visualization** appears in the section menu only for a landscape whose profile has a
`map-explorer` section (today KEN-LVB and PER-PCL). It shows the profile - map, story, studies:

```
/landscapes#KEN-LVB/map     explorer panel  ->  ProfileMapPanel (React island, client:idle)
/landscapes/ken-lvb/map/    full screen     ->  ProfileMap
                                              -> GET /v1/landscapes/{code} -> map-explorer section
                                              -> MapExplorer -> ExplorerApp (lazy: MapLibre loads here)
```

Both are kept while the team chooses one. The explorer's controller tells the island which
landscape to show (`lx:map-code` event); closing the panel unmounts the map.

## The map explorer

It is the Lake Victoria Basin Explorer (Andrés Aguilar, anaguilarar/mosaic-lake-victoria @ 0d22fe2)
rebuilt so that any profile can use it: what was in its JavaScript is now configuration
(`explorer.yaml` in mosaic-catalog) and modules chosen by `kind`. Its look is kept: the layout, the
rail, the panels, the time bar, the legends, the story drawer and the data palettes; its CSS is ported
in `src/styles/explorer.css` (scoped under `.lvx`) with the site's MOSAIC tokens. Under the site
header it gets a slim bar with its title and the "Uses & studies" button.

```
features/explorer/
  domain/          pure rules, tested: config (parse + types), assets (where each file is served),
                   legend, color ramps, geo (UTM, point in polygon), series, hash (shareable state),
                   blocks (what panels show, as data), options (typed reads of module options)
  ports/           MapEngine (the map), DataSource (files: JSON, byte ranges, COG windows, grids)
  adapters/        maplibre/engine.ts (MapLibre 6 + PMTiles; lazy layers; swipe comparison),
                   data.ts (HTTP + geotiff)
  renderers/       one class per kind of overlay, all with the same interface (OverlayRenderer):
                   raster-tiles, year-tiles, climate-grid, index-grid, style-layers (the overlay's own
                   MapLibre sources and layers: vectors, points); registry.ts maps kind -> class
  inspectors/      what a click shows: cell-sum, class-at-point, annual-series, region-series (core.ts);
                   feature-attributes, value-at-point, series-values, combined (attributes.ts)
  panels/          side panels: series-summary (the lake level panel)
  application/     ExplorerController (the only place that changes what the map shows),
                   chart builders for story charts, a small store
  charts/          the explorer's own SVG charts, vendored (svg-charts.js, typed in svg-charts.d.ts)
  ui/              React components (container ExplorerApp, Rail, Legend, TimeBar, Popover,
                   SidePanel, Blocks, StoryDrawer, AboutPanel)
  plugins.ts       profile plugins, loaded only with their profile
profiles/ken-lvb/  Lake Victoria plugin: the flood click (its query raster's codes)
```

The Ucayali profile (PER-PCL) needs no plugin: its vector layers, clicks and class charts are core
modules (`style-layers`, `feature-attributes`, `value-at-point`, `series-values`, `combined`,
`class-bars`), and story `steps` with `layer`, `time`, `focus` and camera `bounds` are part of the
story drawer.

**Rules that keep it extensible.**

- Components never import MapLibre or geotiff; they talk to the controller, which talks to ports.
- A renderer owns its layers and returns models (legend, time bar, click result). Nothing writes HTML
  strings: panels are `Block`s drawn by `ui/Blocks.tsx`.
- One state, in the controller's store: the active overlay, its time and variant, which floating
  panel is open (one at a time), the story chapter. No `window.*` hooks.
- What changes per profile is configuration. New behaviour is a new module registered by kind.

**Drawn for every profile, not configured in it.** The MOSAIC landscape boundary
(`features/landscape/landscape-outline.ts`): the full-resolution file
`public/data/boundaries/<CODE>.geojson`, written by `scripts/build_map_outlines.py` from
mosaic-standard `boundaries/` with the licence's short `credit` (from `legacy/spec/boundary_provenance.json`)
in the attribution line. A classes legend shows its rows under headings when they carry `group`
(mosaic-standard `docs/landscape-profiles.md`).

**Several monthly indices in one grid folder.** An `index-grid` overlay dates its bands from
`app_meta.json`'s `months_spi3` and reads the area mean at `monthly` in `basin_series`. Another index
of the same folder (IND-CH: SPEI-3, SPEI-12) names its own entries:

```yaml
- id: spei12
  kind: index-grid
  grid: climate/app_mosaic/
  stack: spei12.tif
  cells: spei12_cells.bin
  months: months_spei12             # the app_meta.json entry of this index (default months_spi3)
  basin_series: series/spei_region.json
  basin_path: [spei12, monthly]     # keys to the monthly series in that file (default [monthly])
```

**One click raster per year.** `class-at-point` reads `asset` with `{year}` replaced by the selected
year (`asset: query/lulc_{year}.tif`), for yearly maps whose click rasters are separate files. With no
year selected the click shows nothing.

**The selected year in a region-series click.** `region-series` shows the sum up to the selected
year (`kpi_upto`) and the full record (`kpi_total`). `kpi_year: Detections in {year}` adds a box with
the selected year's value, and `hide_upto: true` leaves out the sum up to it (IND-CH active fires:
counts, where a running total says little). Without the two options the boxes are as before
(KEN-LVB forest loss).

**Story charts from class areas and from year lists** (IND-CH, chapter "The winter crop"):

```yaml
charts:
- builder: class-sum                 # chosen classes added up, per year, from {unit: {year: {class: km²}}}
  series: series/landcover_areas.json
  zones_path: [zones]
  years_path: [years]                # year order (else the unit's keys)
  year_labels_path: [year_labels]    # {year: "2017–18"}
  classes: [9, 10, 11]
  zone: landscape                    # the unit of the main chart
  unit: km²
  first_year: {label: First year}    # optional: shade the first year
  multiples: {title: By district, names: [Jhansi, Damoh]}   # optional: one small chart per unit
  note: Compare the first year with care.
- builder: year-lines                # lines from value lists matched to a list of years; null = gap
  series: series/story_rabi_ndvi.json
  years_path: [years]
  zone: landscape
  lines:
  - {name: Landsat 5 and 7, path: [zones, '{zone}', TM_ETM, mean_peak_ndvi]}
  - {name: Landsat 8 and 9, path: [zones, '{zone}', OLI, mean_peak_ndvi], colour: '#c97d1b'}
  left_out:                          # optional: mark the years of the matching rows
    path: [dropped]
    year_field: harvest_year
    where: {zone: '{zone}', sensor: [TM_ETM, OLI]}
    label: left out ({valid_share|scale:100|fixed:0} % valid)
  min: 0.1
  max: 0.9
```

**Follow-up, not built: class emphasis for yearly maps.** A story chapter that shows a classed
`year-tiles` layer with some classes in full colour and the others grey and faint (IND-CH's own
explorer does this for the cropping classes 9–11, by re-colouring the palette tiles in the browser).
Until then the chapter shows the layer with all its classes.

**Follow-up, not built: year labels of their own on the time bar.** A `year-tiles` overlay names its
years by their keys (`2017`), also in the class-at-point box (`Class · 2017`), while IND-CH's land
cover years are agricultural years (`2017–18`, July–June). Until a `year_labels` option exists the
overlay's `hint` says it, and the story charts label them with `year_labels_path` (class-sum).

**Possible later addition, not built: grid-of-counts layer type (monthly/yearly).** Counts per cell
of the climate grid (IND-CH: active-fire detections, `climate/app/fires*.tif`, `fires_cells.bin`,
`fires_meta.json`) drawn in fixed classes with a month/year switch, cells without a count left
uncoloured, and a click with the cell's monthly series. Until then IND-CH shows yearly tiles
(`year-tiles`, `tiles/fires_YYYY.pmtiles`) and the district's yearly counts on click (`region-series`).

## Adding things

| To add | Where | Then |
|---|---|---|
| A landscape in the explorer | the site's `data/landscapes.json` (+ geometry, photos, texts in `data/`) | — |
| A map profile ("Map visualization") | mosaic-catalog `landscapes/<CODE>/profile.yaml` with a `map-explorer` section and its `explorer.yaml` | `validate-landscapes` |
| A map explorer like Lake Victoria for other data | `explorer.yaml` with the same kinds | — |
| A new section of the Landscapes page | `sectionList` in `LandscapeExplorer.astro` and its panel; data from the API through `ExplorerData` | — |
| A new kind of layer | a class implementing `OverlayRenderer` in `features/explorer/renderers/`, registered in `coreRegistry()` | `kind:` on the overlay |
| A click on a data format of one profile | `src/profiles/<code>/index.ts` (a `ProfilePlugin`), listed in `features/explorer/plugins.ts` | `inspect: {kind: ...}` |
| A story chart from a series | a `ChartBuilder` in `application/chart-builders.ts` or in a plugin | `charts: [{builder: ...}]` |

## Data locally

The explorer reads its files where the profile says (`data.roots`, `data.routes`). To work offline,
put the files in `<folder>/<CODE>/` and set `PUBLIC_MOSAIC_PROFILE_DATA` (see `.env.example`); files
the profile marks `withheld` are never requested, from anywhere.
