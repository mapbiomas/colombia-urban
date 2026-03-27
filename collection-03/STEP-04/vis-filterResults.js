/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 - CROSS-CUTTING: URBAN
 * STEP 04: TIME-SERIES VISUALIZATION & COMPARISON
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Generates a multi-panel UI grid to visually compare the
 *                new Collection 3 filtered classification against the baseline
 *                Collection 2 integration across the entire time series.
 * @inputs        - Filtered classification ImageCollection (clasificacion-ft/)
 *                - Collection 2 base image
 *                - Region vector (regiones_urbanaC3)
 * @outputs       - Earth Engine UI: multi-panel interactive map grid
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode: 30407,
  country: 'COLOMBIA',
  versionFilter: '4', // classification version to display
  columnsPerRow: 7    // number of map columns in the UI grid
};

// Years to process across the full time series.
// Years with no classification band will show a layer error in the map panel
// but will not stop the script from running.
var years = [
  1985, 1986, 1987, 1988, 1989, 1990, 1991, 1992,
  1993, 1994, 1995, 1996, 1997, 1998, 1999, 2000,
  2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008,
  2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016,
  2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024,
  2025
];

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';
var assets = {
  regions:          basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/regiones_urbanaC3',
  regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
  urbanClassFt:     basePath + 'LULC/COLLECTION3/CROSS_CUTTING/URBAN/clasificacion-ft',
  collection2:      'projects/mapbiomas-public/assets/colombia/collection2/mapbiomas_colombia_collection2_integration_v1'
};

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var region = getRegion(assets.regions, param.regionCode);
var mosaics = getMosaic(region.vector);

var collectionFilter = ee.ImageCollection(assets.urbanClassFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionFilter))
  .filter(ee.Filter.neq('process', 'gapfill metadata'));

// ==============================================================================
// 4. UI CONSTRUCTION
// ==============================================================================

var maps = [];

years.forEach(function(year) {
  var mosaicFilter  = collectionFilter.mosaic().select('classification_' + year);
  var classCol3Urban = mosaicFilter.eq(24).selfMask().multiply(24);

  var mosaicYear = mosaics.filter(ee.Filter.eq('year', year))
    .mean().clip(region.vector);

  var map = ui.Map();
  map.setControlVisibility(false);

  map.add(ui.Label(String(year), {
    position:   'bottom-left',
    fontWeight: 'bold',
    padding:    '4px',
    margin:     '0px'
  }));

  map.addLayer(region.vector, { palette: 'cccccc', opacity: 0.6 }, 'Region', false);
  map.addLayer(
    mosaicYear,
    { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.2] },
    'Mosaic ' + year, true
  );
  map.addLayer(classCol3Urban, { palette: 'red' }, 'Urban Col3 - ' + year, true);

  maps.push(map);
});

// Link all maps so panning one pans them all
var linker = ui.Map.Linker(maps);

var title = ui.Label(
  'Urban Classification Collection 3 - MapBiomas Colombia - Region ' + param.regionCode,
  { stretch: 'horizontal', textAlign: 'center', fontWeight: 'bold', fontSize: '18px', padding: '10px' }
);

var gridRows = [];
for (var i = 0; i < maps.length; i += param.columnsPerRow) {
  gridRows.push(ui.Panel(
    maps.slice(i, i + param.columnsPerRow),
    ui.Panel.Layout.Flow('horizontal'),
    { stretch: 'both' }
  ));
}

var mapGrid = ui.Panel(gridRows, ui.Panel.Layout.Flow('vertical'), { stretch: 'both' });

ui.root.widgets().reset([title, mapGrid]);
ui.root.setLayout(ui.Panel.Layout.Flow('vertical'));

// ==============================================================================
// HELPER FUNCTIONS
// ==============================================================================

/**
 * Generates the region of interest vector and raster mask.
 */
function getRegion(regionPath, regionCode) {
  var regionData = ee.FeatureCollection(regionPath)
    .filter(ee.Filter.eq('id_regionC', regionCode));
  var regionMask = regionData
    .map(function(item) { return item.set('version', 1); })
    .reduceToImage(['version'], ee.Reducer.first());
  return { vector: regionData, rasterMask: regionMask };
}

/**
 * Retrieves and clips image mosaics to the region of interest.
 */
function getMosaic(regionObj) {
  var mosaicsColPaths = [
    'projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3-ct',
    'projects/mapbiomas-raisg/MOSAICOS/mosaics-6',
    'projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3',
    'projects/mapbiomas-raisg/MOSAICOS/col-amazonia-pathrow'
  ];

  var mosaicCollectionsList = mosaicsColPaths.map(function(path) {
    return ee.ImageCollection(path);
  });

  var mergedMosaics = mosaicCollectionsList[0]
    .merge(mosaicCollectionsList[1])
    .merge(mosaicCollectionsList[2])
    .merge(mosaicCollectionsList[3])
    .filter(ee.Filter.eq('country', 'COLOMBIA'));

  var regionMosaics = ee.FeatureCollection(assets.regionesMosaicos);

  return mergedMosaics
    .filterBounds(regionObj)
    .map(function(img) {
      return img
        .clip(regionMosaics.filter(ee.Filter.eq('id_region', img.get('region_code'))))
        .clip(regionObj);
    });
}
