/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 4 - CROSS-CUTTING: URBAN
 * STEP 04: SPATIAL FILTER
 * ==============================================================================
 * @version       1.0
 * @update        December 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies a spatial filter to remove isolated pixels (salt & pepper).
 *                Pixels with fewer connected neighbors than the minimum threshold
 *                are replaced by the focal mode (most common neighboring class).
 *                Missing year bands are filled with class 27 (non-urban) before
 *                filtering.
 * @inputs        - Frequency-filtered classification ImageCollection (clasificacion-ft/)
 *                - Mosaic ImageCollections (mosaics-3-ct, mosaics-6, mosaics-3, col-amazonia-pathrow)
 *                - Region vector (regiones_urbanaC3)
 * @outputs       - Earth Engine Asset: spatially filtered classification image
 *                  saved to 'clasificacion-ft/'
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode: 30407,
  country: 'COLOMBIA',
  previewYears: [1986, 2023, 2025],
  versionInput: '5',
  versionOutput: '6',
  minConnectedPixels: 3,   // patches smaller than this are replaced by focal mode
  eightConnected: true     // true: 8-connected; false: 4-connected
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

var inputImage = ee.ImageCollection(assets.urbanClassFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
  .first();
print('Input Classification:', inputImage);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

var bandNames = ee.List(
  years.map(function(year) { return 'classification_' + String(year); })
);

// Mask out no-data pixels and rebuild the image band by band
var classif      = ee.Image();
var existingBands = inputImage.bandNames().getInfo();
if (existingBands[0] === 'constant') {
  existingBands = existingBands.slice(1);
}
existingBands.forEach(function(bandName) {
  var imgBand  = inputImage.select(bandName);
  var validBand = imgBand.updateMask(imgBand.unmask().neq(0));
  classif = classif.addBands(validBand.rename(bandName));
});
inputImage = classif.select(existingBands).unmask().updateMask(region.rasterMask);

// Fill missing years with class 27 (non-urban)
var bandsOccurrence = ee.Dictionary(
  bandNames.cat(inputImage.bandNames()).reduce(ee.Reducer.frequencyHistogram())
);

var bandsDictionary = bandsOccurrence.map(function(key, value) {
  return ee.Image(
    ee.Algorithms.If(
      ee.Number(value).eq(2),
      inputImage.select([key]),
      ee.Image(27).rename([key])
    )
  ).byte();
});

var alignedImage = ee.Image(
  bandNames.iterate(
    function(band, img) {
      var newImage = ee.Image(bandsDictionary.get(ee.String(band)))
        .where(ee.Image(bandsDictionary.get(ee.String(band))).eq(0), 27)
        .where(ee.Image(bandsDictionary.get(ee.String(band))).eq(1), 30)
        .rename(ee.String(band));
      return ee.Image(img).addBands(newImage).updateMask(region.rasterMask);
    },
    ee.Image().select()
  )
);

// Add connected pixel count bands for each year
var imageFilledConnected = alignedImage.addBands(
  alignedImage
    .connectedPixelCount(100, param.eightConnected)
    .rename(bandNames.map(function(band) { return ee.String(band).cat('_connected'); }))
);

// Apply focal mode to patches smaller than minConnectedPixels
var filteredTotalImage = ee.Image(0).updateMask(region.rasterMask);

years.forEach(function(year) {
  var baseImg      = imageFilledConnected.select('classification_' + year);
  var connectedImg = imageFilledConnected.select('classification_' + year + '_connected');
  var focalModeImg = baseImg
    .focal_mode(1, 'square', 'pixels')
    .mask(connectedImg.lte(param.minConnectedPixels));
  var classOut = baseImg.blend(focalModeImg);
  filteredTotalImage = filteredTotalImage.addBands(classOut);
});

// Remove the initial placeholder band — keep only classification bands
filteredTotalImage = filteredTotalImage.select(bandNames).updateMask(region.rasterMask);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var imageName = param.country + '-' + param.regionCode + '-' + param.versionOutput;

var finalExportImage = ee.Image(
  filteredTotalImage
    .copyProperties(inputImage)
    .set({
      code_region: param.regionCode,
      country:     param.country,
      version:     param.versionOutput,
      process:     'spatial filter',
      step:        'S04-6'
    })
);
print('Filtered Classification to Export:', finalExportImage);

Export.image.toAsset({
  image:            finalExportImage,
  description:      imageName,
  assetId:          assets.urbanClassFt + '/' + imageName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.vector.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

Map.setOptions('SATELLITE');

var reprojectedFiltered = finalExportImage.reproject({ crs: 'EPSG:4326', scale: 30 });


param.previewYears.forEach(function(year) {
  var selector = 'classification_' + year;
  var visParams = {
    bands:   [selector],
    min:     0,
    max:     mapbiomasPalette.length - 1,
    palette: mapbiomasPalette
  };
  var mosaicYear = mosaic.filter(ee.Filter.eq('year', year)).mosaic().mask(region.rasterMask);

  Map.addLayer(mosaicYear,           { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.2] }, 'Mosaic ' + year, false);
  Map.addLayer(alignedImage,         visParams, 'Original ' + year, false);
  Map.addLayer(reprojectedFiltered,  visParams, 'Spatial Filter ' + year, true);
});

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
