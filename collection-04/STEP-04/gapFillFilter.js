/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 4 - CROSS-CUTTING: URBAN
 * STEP 04: GAP FILL FILTER
 * ==============================================================================
 * @version       1.0
 * @update        December 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies a bidirectional gap fill to the urban classification
 *                time series. Masked pixels in each year are filled forward
 *                (t0→tn) then backward (tn→t0) from neighboring valid years.
 *                Also masks out pixels with no mosaic data for specified years.
 *                Exports both the filled classification and a year-of-fill
 *                metadata image.
 * @inputs        - Classification ImageCollection (clasificacion-ft/)
 *                - Mosaic ImageCollections (mosaics-3-ct, mosaics-6, mosaics-3, col-amazonia-pathrow)
 *                - Region vector (regiones_urbanaC3)
 * @outputs       - Earth Engine Asset: gap-filled classification image
 *                - Earth Engine Asset: gap-fill year metadata image
 *                  Both saved to 'clasificacion-ft/'
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode: 30407,
  country: 'COLOMBIA',
  previewYear: 2023,   // for visualization only
  versionInput: '11',
  versionOutput: '2',
  yearsGapFill: [2020, 2021, 2022, 2023, 2024, 2025]
};

// Years to process across the full time series.
// Years with no classification band will show a layer error in the map panel
// but will not stop the script from running.
var years = [
  1985, 1986, 1987, 1988,
  1989, 1990, 1991, 1992,
  1993, 1994, 1995, 1996,
  1997, 1998, 1999, 2000,
  2001, 2002, 2003, 2004,
  2005, 2006, 2007, 2008,
  2009, 2010, 2011, 2012,
  2013, 2014, 2015, 2016,
  2017, 2018, 2019, 2020,
  2021, 2022, 2023, 2024,
  2025
];

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-4/modules/Palettes.js');
var eePalettes = require('users/gena/packages:palettes');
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

var classification = ee.ImageCollection(assets.urbanClassFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .mosaic();
print('Input classification:', classification);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

var bandNames = ee.List(
  years.map(function(year) { return 'classification_' + String(year); })
);

// Mask out pixels with no mosaic coverage for gap-fill years
var image = classification;
param.yearsGapFill.forEach(function(year) {
  var band      = image.select('classification_' + year);
  var mosaicYear = mosaic
    .filter(ee.Filter.eq('year', year))
    .select(['swir1_median'])
    .mosaic();
  var masked = band.updateMask(mosaicYear.unmask().neq(0));
  image = image.addBands(masked.rename('classification_' + year), null, true);
});
print('Image after mosaic masking:', image);

// Align all time-series bands — missing bands filled with masked placeholder
var bandsOccurrence = ee.Dictionary(
  bandNames.cat(image.bandNames()).reduce(ee.Reducer.frequencyHistogram())
);

var bandsDictionary = bandsOccurrence.map(function(key, value) {
  return ee.Image(
    ee.Algorithms.If(
      ee.Number(value).eq(2),
      image.select([key]).byte(),
      ee.Image().rename([key]).byte().updateMask(image.select(0))
    )
  );
});

var imageAllBands = ee.Image(
  bandNames.iterate(
    function(band, img) {
      return ee.Image(img).addBands(bandsDictionary.get(ee.String(band)));
    },
    ee.Image().select()
  )
);

// Year-of-pixel image used to track which year filled each gap
var imagePixelYear = ee.Image.constant(years)
  .updateMask(imageAllBands)
  .rename(bandNames);

var imageFilledtnt0  = applyGapFill(imageAllBands);
var imageFilledYear  = applyGapFill(imagePixelYear);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var imageName = param.country + '-' + param.regionCode + '-' + param.versionOutput;

imageFilledtnt0 = imageFilledtnt0.select(bandNames)
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process', 'gapfill')
  .set('step',        'S04-2');
print('Gap-filled classification:', imageFilledtnt0);

Export.image.toAsset({
  image:            imageFilledtnt0,
  description:      imageName,
  assetId:          assets.urbanClassFt + '/' + imageName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.vector.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

var imageNameMetadata = imageName + '-metadata';

Export.image.toAsset({
  image: imageFilledYear
    .set('code_region', param.regionCode)
    .set('country',     param.country)
    .set('version',     param.versionOutput)
    .set('process', 'gapfill metadata')
    .set('step',        'S04-2'),
  description:      imageNameMetadata,
  assetId:          assets.urbanClassFt + '/' + imageNameMetadata,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.vector.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

var vis = {
  bands:   ['classification_' + param.previewYear],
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

Map.addLayer(classification, vis, 'Classification original ' + param.previewYear);

Map.addLayer(imageFilledtnt0, vis, 'Classification gap fill ' + param.previewYear);

Map.addLayer(
  imageFilledYear,
  {
    bands:   ['classification_' + param.previewYear],
    min:     1985,
    max:     2023,
    palette: eePalettes.colorbrewer.YlOrBr[9],
    format:  'png'
  },
  'Gap fill metadata', false
);

Map.addLayer(
  region.vector.style({ color: 'ff0000', fillColor: 'ff000000' }),
  { format: 'png' },
  'Region ' + param.regionCode, false
);

// ==============================================================================
// HELPER FUNCTIONS
// ==============================================================================

/**
 * Applies bidirectional gap fill: forward pass (t0→tn) then backward pass (tn→t0).
 */
function applyGapFill(image) {
  var imageFilledt0tn = bandNames.slice(1)
    .iterate(
      function(bandName, previousImage) {
        var currentImage  = image.select(ee.String(bandName));
        previousImage     = ee.Image(previousImage);
        currentImage      = currentImage.unmask(previousImage.select([0]));
        return currentImage.addBands(previousImage);
      },
      ee.Image(image.select([bandNames.get(0)]))
    );
  imageFilledt0tn = ee.Image(imageFilledt0tn);

  var bandNamesReversed = bandNames.reverse();
  var imageFilledtnt0 = bandNamesReversed.slice(1)
    .iterate(
      function(bandName, previousImage) {
        var currentImage = imageFilledt0tn.select(ee.String(bandName));
        previousImage    = ee.Image(previousImage);
        currentImage     = currentImage.unmask(
          previousImage.select(previousImage.bandNames().length().subtract(1))
        );
        return previousImage.addBands(currentImage);
      },
      ee.Image(imageFilledt0tn.select([bandNamesReversed.get(0)]))
    );

  return ee.Image(imageFilledtnt0).select(bandNames);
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
