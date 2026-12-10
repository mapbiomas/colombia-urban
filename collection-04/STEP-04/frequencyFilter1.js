/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 4 - CROSS-CUTTING: URBAN
 * STEP 04: FREQUENCY FILTER
 * ==============================================================================
 * @version       1.0
 * @update        December 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies a frequency filter to stabilize the urban class (24)
 *                across the time series. Pixels classified as urban for more
 *                than the majority percentage threshold are stabilized. Also
 *                enforces first-year and last-year temporal continuity.
 * @inputs        - Temporally filtered classification ImageCollection (clasificacion-ft/)
 *                - Mosaic ImageCollections (mosaics-3-ct, mosaics-6, mosaics-3, col-amazonia-pathrow)
 *                - Region vector (regiones_urbanaC3)
 * @outputs       - Earth Engine Asset: frequency-filtered classification image
 *                  saved to 'clasificacion-ft/'
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode: 30407,
  country: 'COLOMBIA',
  previewYear: 2023,          // for visualization only
  urbanAreaPercThreshold: 30, // minimum urban area % threshold for the filter
  majorityPerc: 30,           // majority % required to stabilize the class
  versionInput: '3',
  versionOutput: '4',
  exportOptions: {
    driveFolder:          'DRIVE-EXPORT',
    exportClassifToDrive: false,
    exportStatistics:     false
  }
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

var palettes = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-4/modules/Palettes.js');
var mapbiomasPalette = palettes.get('colombiaCol4');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';
var assets = {
  regions:          basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/regiones_urbanaC3',
  regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
  urbanClassFt:     basePath + 'LULC/COLECCION4/TRANSVERSALES/URBANA/clasificacion-ft'
};

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var region = getRegion(assets.regions, param.regionCode);
var mosaic  = getMosaic(region.vector).select(['swir1_median', 'nir_median', 'red_median']);

var inputClassification = ee.ImageCollection(assets.urbanClassFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
  .filter(ee.Filter.eq('version', param.versionInput))
  .mosaic();
print('Input Classification:', inputClassification);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

var bandNames = ee.List(
  years.map(function(year) { return 'classification_' + String(year); })
);

inputClassification = inputClassification.select(bandNames);

var filteredFreqClass = applyFrequencyFilter(inputClassification);

// First year continuity: propagate class forward only if consecutive years match
var firstYearSelect = bandNames.iterate(
  function(bandName, previousImage) {
    var currentImage = inputClassification.select(ee.String(bandName));
    previousImage    = ee.Image(previousImage);
    currentImage     = currentImage.eq(previousImage.select(0)).multiply(currentImage);
    return ee.Image(previousImage).addBands(currentImage);
  },
  ee.Image(inputClassification.select([bandNames.get(0)]))
);
firstYearSelect = ee.Image(firstYearSelect).select(bandNames);

var t0 = years[0];
var t1 = years[years.length - 1];

var firstYearContinuity = ee.Image(
  ee.List.sequence(t0, t1).iterate(firstYearContinuityClass, firstYearSelect.select(0))
).select(bandNames);

// Last year continuity: propagate class backward only if consecutive years match
var lastIndex      = bandNames.length().subtract(1);
var lastYearSelect = bandNames.iterate(
  function(bandName, previousImage) {
    var currentImage = inputClassification.select(ee.String(bandName));
    previousImage    = ee.Image(previousImage);
    currentImage     = currentImage.eq(previousImage.select(0)).multiply(currentImage);
    return ee.Image(previousImage).addBands(currentImage);
  },
  ee.Image(inputClassification.select([bandNames.get(lastIndex)]))
);
lastYearSelect = ee.Image(lastYearSelect).select(bandNames);

var lastYearSelectRev  = lastYearSelect.select(bandNames.reverse());
var lastYearContinuity = ee.Image(
  ee.List.sequence(t0, t1).iterate(lastYearContinuityClass, lastYearSelectRev.select(0))
).select(bandNames);

filteredFreqClass = filteredFreqClass.blend(firstYearContinuity.selfMask());

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var imageName = param.country + '-' + param.regionCode + '-' + param.versionOutput;

filteredFreqClass = ee.Image(filteredFreqClass
  .copyProperties(inputClassification)
  .set({
    code_region: param.regionCode,
    country:     param.country,
    version:     param.versionOutput,
    process:     'frequency filter',
    step:        'S04-4'
  }));
print('Filtered Classification to Export:', filteredFreqClass);

Export.image.toAsset({
  image:            filteredFreqClass,
  description:      imageName,
  assetId:          assets.urbanClassFt + '/' + imageName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.vector.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

if (param.exportOptions.exportClassifToDrive) {
  Export.image.toDrive({
    image:       filteredFreqClass.toInt8(),
    description: imageName + '-DRIVE',
    folder:      param.exportOptions.driveFolder,
    scale:       30,
    maxPixels:   1e13,
    region:      region.vector.geometry().bounds()
  });
}

if (param.exportOptions.exportStatistics) {
  getAreas(filteredFreqClass, region.vector);
}

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

var vis = {
  bands:   'classification_' + param.previewYear,
  min:     0,
  max:     mapbiomasPalette.length - 1,
  palette: mapbiomasPalette,
  format:  'png'
};

Map.addLayer(
  mosaic.mosaic().updateMask(region.rasterMask),
  { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.08], gamma: 0.65 },
  'Mosaic ' + param.previewYear, false
);

Map.addLayer(region.vector, {}, 'Region', true);
Map.addLayer(inputClassification,  vis, 'Original ' + param.previewYear);
Map.addLayer(filteredFreqClass,    vis, 'Frequency Filter ' + param.previewYear);

// ==============================================================================
// HELPER FUNCTIONS
// ==============================================================================

/**
 * Applies frequency-based stabilization to the urban class across the time series.
 */
function applyFrequencyFilter(imageMultiBand) {
  var totalYears    = ee.Number(years.length);
  var isUrban       = imageMultiBand.eq(24);
  var urbanFrequency = isUrban.reduce(ee.Reducer.sum()).divide(totalYears).multiply(100);

  var urbanMask = ee.Image(0).where(urbanFrequency.gt(param.urbanAreaPercThreshold), 1);
  var urbanMap  = ee.Image(0)
    .where(urbanMask.eq(1).and(urbanFrequency.gt(param.majorityPerc)), 24)
    .updateMask(ee.Image(0).where(urbanFrequency.gt(param.urbanAreaPercThreshold), 1).neq(0));

  return imageMultiBand.where(urbanMap, urbanMap);
}

/**
 * Propagates first-year class forward, zeroing out pixels that break continuity.
 */
function firstYearContinuityClass(year, previousImage2) {
  var num          = ee.Number(year).subtract(t0);
  var currentImage = firstYearSelect.select(num);
  previousImage2   = ee.Image(previousImage2);
  currentImage     = currentImage.where(previousImage2.select(num).eq(0), 0);
  return ee.Image(previousImage2).addBands(currentImage);
}

/**
 * Propagates last-year class backward, zeroing out pixels that break continuity.
 */
function lastYearContinuityClass(year, previousImage2) {
  var num          = ee.Number(year).subtract(t0);
  var currentImage = lastYearSelectRev.select(num);
  previousImage2   = ee.Image(previousImage2);
  currentImage     = currentImage.where(previousImage2.select(num).eq(0), 0);
  return ee.Image(previousImage2).addBands(currentImage);
}

/**
 * Computes per-class area statistics (km²) for each year band and exports to Drive.
 */
function getAreas(image, regionVector) {
  var pixelArea = ee.Image.pixelArea();
  var reducer = {
    reducer:   ee.Reducer.sum(),
    geometry:  regionVector.geometry(),
    scale:     30,
    maxPixels: 1e13
  };
  var classIds = ee.List.sequence(0, 34);

  image.bandNames().evaluate(function(bands, error) {
    if (error) print(error.message);
    var yearsAreas = [];

    bands.forEach(function(band) {
      var year      = ee.String(band).split('_').get(1);
      var yearImage = image.select([band]);

      var covers = classIds.map(function(classId) {
        classId = ee.Number(classId).int8();
        return yearImage.eq(classId).multiply(pixelArea).divide(1e6)
          .reduceRegion(reducer).get(band);
      }).add(year);

      var keys = classIds.map(function(item) {
        item = ee.Number(item).int8();
        var stringItem = ee.Algorithms.If(
          item.lt(10),
          ee.String('ID0').cat(ee.String(item)),
          ee.String('ID').cat(ee.String(item))
        );
        return ee.String(stringItem);
      }).add('year');

      yearsAreas.push(ee.Feature(null, ee.Dictionary.fromLists(keys, covers)));
    });

    Export.table.toDrive({
      collection:  ee.FeatureCollection(yearsAreas),
      description: 'COVERAGE-STATISTICS-' + param.country + '-' + param.regionCode + '-' + param.versionOutput,
      fileFormat:  'CSV',
      folder:      'P12-FrequencyFilter-CLASSIFICATION'
    });
  });
}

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
