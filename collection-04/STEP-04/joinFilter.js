/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 4 - CROSS-CUTTING: URBAN
 * STEP 04: JOIN AND FILTER CLASSIFICATIONS
 * ==============================================================================
 * @version       1.0
 * @update        December 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Integrates the new urban RF classification into the base
 * Collection 3 image. New classification bands are added for
 * specified years, and targeted area/year overrides force class 24
 * within user-defined geometries. Exports the merged result to asset.
 * @inputs        - Collection 3 base image (COLECCION3/INTEGRACION/COLOMBIA-3)
 * - New RF classification ImageCollection (clasificacion/)
 * - Region vector (regiones_urbanaC3)
 * @outputs       - Earth Engine Asset: merged classification image saved to 'clasificacion-ft/'
 * @geom_struct   REMAP GEOMETRIES (remapGeometries):
 * Each item must be a FeatureCollection imported in the Code Editor.
 * Each feature must contain:
 * - 't0': Start year of the override range (integer)
 * - 't1': End year of the override range (integer)
 * The geometry defines the spatial area where class 24 is forced
 * from the new classification.
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionId: 30407,
  country: 'COLOMBIA',
  previewYears: [1985, 2020, 2021, 2022, 2023], // for visualization only
  versionInput: '1',  // RF output version
  versionOut: '11',   // final join version
  yearsToAdd: [2022, 2023, 2024, 2025], // years to add from the new classification
  remapGeometries: [
    // incluir_24_2020_2021: Code Editor FeatureCollection import (null if not defined)
    typeof incluir_24_2020_2021 !== 'undefined' ? incluir_24_2020_2021 : null
  ]
};

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-4/modules/Palettes.js');
var mapbiomasPalette = palettes.get('colombiaCol4');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';
var assets = {
  regions:          basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/regiones_urbanaC3',
  regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
  urbanClass:       basePath + 'LULC/COLECCION4/TRANSVERSALES/URBANA/clasificacion',
  urbanClassFt:     basePath + 'LULC/COLECCION4/TRANSVERSALES/URBANA/clasificacion-ft/',
  collection3:      'projects/mapbiomas-colombia/assets/LULC/COLECCION3/INTEGRACION/COLOMBIA-3'
};

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var region     = getRegion(assets.regions, param.regionId);
var mosaic     = getMosaic(region.vector).select(['swir1_median', 'nir_median', 'red_median']);
var baseCollection3 = ee.Image(assets.collection3)
  .where(ee.Image(assets.collection3).eq(24), 24)
  .where(ee.Image(assets.collection3).neq(24), 27)
  .updateMask(region.rasterMask);

var newClassification = ee.ImageCollection(assets.urbanClass)
  .filter(ee.Filter.eq('region', param.regionId))
  .filter(ee.Filter.eq('version', param.versionInput))
  .mosaic();
print('New Classification Image:', newClassification);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

var bandsToAdd = param.yearsToAdd.map(function(year) {
  return 'classification_' + year;
});
var newClassificationJoin = newClassification.select(bandsToAdd);
print('Bands to Join:', newClassificationJoin);
var collection4 = baseCollection3.addBands(newClassificationJoin, null, true).updateMask(region.rasterMask);
print('Merged Collection (Collection 4):', collection4);

// Targeted area/year overrides — force class 24 within user-defined geometries
var allYearsList  = ee.List.sequence(1985, 2025);
var validGeoms    = param.remapGeometries.filter(function(poly) { return poly !== null; });

validGeoms.forEach(function(fea) {
  var featureProps = fea.getInfo().features[0].properties;
  var t0 = featureProps.t0;
  var t1 = featureProps.t1;

  var filteredYears = allYearsList.filter(ee.Filter.and(
    ee.Filter.gte('item', t0),
    ee.Filter.lte('item', t1)
  )).getInfo().map(function(y) { return 'classification_' + y; });

  var classificationClipped = newClassification.clip(fea);

  filteredYears.forEach(function(band) {
    var tempCol4       = collection4.select(band);
    var tempExtraYears = classificationClipped.select(band);
    tempCol4 = tempCol4.where(tempExtraYears.eq(24), tempExtraYears);
    collection4 = collection4.addBands(tempCol4, null, true);
  });
});

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var imageName = param.country + '-' + param.regionId + '-' + param.versionOut;

collection4 = collection4
                  .set({
                      'code_region': param.regionId,
                      'country': param.country,
                      'version': param.versionOut,
                      'process': 'join',
                      'step': 'S04-1'
                    });
print('Final Image to Export:', collection4);

Export.image.toAsset({
  image:            collection4,
  description:      imageName,
  assetId:          assets.urbanClassFt + imageName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.vector.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

param.previewYears.forEach(function(year) {
  var visParams = {
    bands:   ['classification_' + year],
    min:     0,
    max:     mapbiomasPalette.length - 1,
    palette: mapbiomasPalette,
    format:  'png'
  };

  var mosaicYear = mosaic.filter(ee.Filter.eq('year', year))
    .mosaic()
    .clip(region.vector);

  Map.addLayer(
    mosaicYear,
    { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.2] },
    'Mosaic ' + year, false
  );

  if (year < 2024) {
    Map.addLayer(baseCollection3, visParams, 'Collection 3 - ' + year, false);
  }

  Map.addLayer(collection4, visParams, 'Collection 4 - ' + year, false);
});

// ==============================================================================
// HELPER FUNCTIONS
// ==============================================================================

/**
 * Generates the region of interest vector and raster mask.
 */
function getRegion(regionPath, regionId) {
  var regionData = ee.FeatureCollection(regionPath)
    .filter(ee.Filter.eq('id_regionC', regionId));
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