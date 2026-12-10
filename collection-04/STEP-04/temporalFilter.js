/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 4 - CROSS-CUTTING: URBAN
 * STEP 04: TEMPORAL FILTER
 * ==============================================================================
 * @version       1.0
 * @update        December 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies a sliding-window temporal filter to the urban
 *                classification time series. Single-year and multi-year
 *                isolated patches are corrected based on neighboring year
 *                values. First- and last-year edge cases are handled
 *                separately. Specific classes and years can be excluded
 *                from the filter.
 * @inputs        - Gap-filled classification ImageCollection (clasificacion-ft/)
 *                - Mosaic ImageCollections (mosaics-3-ct, mosaics-6, mosaics-3, col-amazonia-pathrow)
 *                - Region vector (regiones_urbanaC3)
 * @outputs       - Earth Engine Asset: temporally filtered classification image
 *                  saved to 'clasificacion-ft/'
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode: 30407,
  country: 'COLOMBIA',
  previewYear: 2023,   // for visualization only
  versionInput: '2',
  versionOutput: '3',
  exportOptions: {
    driveFolder:          'DRIVE-EXPORT',
    exportClassifToDrive: false,
    exportStatistics:     false,
  },
  exclusion: {
    classes: [], // class IDs to exclude from the filter across all years
    years:   [], // years to exclude from the filter (all classes)
  }
};

// Execution order for the temporal filter passes.
// Example: if [27] is passed first, class 27 takes priority in ambiguous pixels.
var orderExecFirst  = [27];
var orderExecLast   = [24];
var orderExecMiddle = [24, 27, 24, 27];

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
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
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

var bandNamesExclude = ee.List(
  param.exclusion.years.map(function(year) { return 'classification_' + String(year); })
);

// Align all time-series bands — missing bands filled with masked placeholder
var bandsOccurrence = ee.Dictionary(
  bandNames.cat(classification.bandNames()).reduce(ee.Reducer.frequencyHistogram())
);
print('Band alignment check:', bandsOccurrence);

var bandsDictionary = bandsOccurrence.map(function(key, value) {
  return ee.Image(
    ee.Algorithms.If(
      ee.Number(value).eq(2),
      classification.select([key]).byte(),
      ee.Image().rename([key]).byte().updateMask(classification.select(0))
    )
  );
});

var imageAllBands = ee.Image(
  bandNames.iterate(
    function(band, image) {
      return ee.Image(image).addBands(bandsDictionary.get(ee.String(band)));
    },
    ee.Image().select()
  )
);
classification = imageAllBands;

// Replace masked pixels with 0 so filter functions can operate uniformly
var classif = ee.Image();
bandNames.getInfo().forEach(function(band) {
  var bandImg = classification.select(band);
  var band0   = ee.Image(0).updateMask(region.rasterMask);
  band0 = band0.where(bandImg.gte(0), bandImg);
  classif = classif.addBands(band0.rename(band));
});
classification = classif.select(bandNames).selfMask();

// Sliding-window years — end year varies by window size to avoid out-of-bounds access
var years3 = [
  '1986','1987','1988','1989','1990','1991','1992','1993','1994','1995',
  '1996','1997','1998','1999','2000','2001','2002','2003','2004','2005',
  '2006','2007','2008','2009','2010','2011','2012','2013','2014','2015',
  '2016','2017','2018','2019','2020','2021','2022','2023','2024'
]; // ends at 2024: mask3 looks ahead 1 year
var years4 = [
  '1986','1987','1988','1989','1990','1991','1992','1993','1994','1995',
  '1996','1997','1998','1999','2000','2001','2002','2003','2004','2005',
  '2006','2007','2008','2009','2010','2011','2012','2013','2014','2015',
  '2016','2017','2018','2019','2020','2021','2022','2023'
]; // ends at 2023: mask4 looks ahead 2 years
var years5 = [
  '1986','1987','1988','1989','1990','1991','1992','1993','1994','1995',
  '1996','1997','1998','1999','2000','2001','2002','2003','2004','2005',
  '2006','2007','2008','2009','2010','2011','2012','2013','2014','2015',
  '2016','2017','2018','2019','2020','2021','2022'
]; // ends at 2022: mask5 looks ahead 3 years

var filtered = classification;

orderExecFirst.forEach(function(idClass) {
  filtered = mask3first(idClass, filtered);
});

orderExecLast.forEach(function(idClass) {
  filtered = mask3last(idClass, filtered);
});

orderExecMiddle.forEach(function(idClass) {
  filtered = window3years(filtered, idClass);
});

orderExecMiddle.forEach(function(idClass) {
  filtered = window4years(filtered, idClass);
  filtered = window5years(filtered, idClass);
});

orderExecMiddle.forEach(function(idClass) {
  filtered = window3years(filtered, idClass);
});

var classifFt = filtered.select(bandNames);

// Restore excluded classes to their original values
if (param.exclusion.classes.length > 0) {
  var classifExcluded = ee.List([]);
  param.exclusion.classes.forEach(function(targetClass) {
    var clasifCode = classification.eq(targetClass).selfMask();
    classifExcluded = classifExcluded.add(classification.updateMask(clasifCode).selfMask());
  });
  classifExcluded = ee.ImageCollection(classifExcluded).max();
  Map.addLayer(classifExcluded, {}, 'Excluded classes', false);
  classifFt = classifFt.blend(classifExcluded);
  print('Classes excluded from temporal filter:', param.exclusion.classes);
}

// Restore excluded years to their original values
if (param.exclusion.years.length > 0) {
  var yearExclude = classification.select(bandNamesExclude);
  classifFt = classifFt.addBands(yearExclude, null, true);
  print('Years excluded from temporal filter:', param.exclusion.years);
}

filtered = classifFt.select(bandNames).updateMask(region.rasterMask);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var imageName = param.country + '-' + param.regionCode + '-' + param.versionOutput;

filtered = filtered
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process', 'temporal filter')
  .set('step',        'S04-3');
print('Filtered result:', filtered);

Export.image.toAsset({
  image:            filtered,
  description:      imageName,
  assetId:          assets.urbanClassFt + '/' + imageName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.vector.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

if (param.exportOptions.exportClassifToDrive) {
  Export.image.toDrive({
    image:       filtered.toInt8(),
    description: imageName + '-DRIVE',
    folder:      param.exportOptions.driveFolder,
    scale:       30,
    maxPixels:   1e13,
    region:      region.vector.geometry().bounds()
  });
}

if (param.exportOptions.exportStatistics) {
  getAreas(filtered, region.vector);
}

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

var vis = {
  bands:   'classification_' + param.previewYear,
  min:     0,
  max:     mapbiomasPalette.length - 1,
  palette: mapbiomasPalette
};

Map.addLayer(
  mosaic.mosaic().clip(region.vector),
  { bands: ['swir1_median', 'nir_median', 'red_median'], min: 200, max: 5000 },
  'Mosaic ' + param.previewYear, false
);

Map.addLayer(region.vector, {}, 'Region');

Map.addLayer(classification, vis, 'Original ' + param.previewYear);
Map.addLayer(filtered,       vis, 'Filtered ' + param.previewYear);

// ==============================================================================
// HELPER FUNCTIONS
// ==============================================================================

/**
 * Corrects isolated 1-year anomalies: replaces year[t] with `valor` if year[t-1] and year[t+1] equal `valor`.
 */
function mask3(valor, ano, imagem) {
  var mask = imagem.select('classification_' + (parseInt(ano) - 1)).eq(valor)
    .and(imagem.select('classification_' + ano).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 1)).eq(valor));
  var mudaImg = imagem.select('classification_' + ano).mask(mask.eq(1)).where(mask.eq(1), valor);
  return imagem.select('classification_' + ano).blend(mudaImg);
}

/**
 * Corrects isolated 2-year anomalies: replaces year[t, t+1] with `valor` if year[t-1] and year[t+2] equal `valor`.
 */
function mask4(valor, ano, imagem) {
  var mask = imagem.select('classification_' + (parseInt(ano) - 1)).eq(valor)
    .and(imagem.select('classification_' + ano).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 1)).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 2)).eq(valor));
  var mudaImg  = imagem.select('classification_' + ano).mask(mask.eq(1)).where(mask.eq(1), valor);
  var mudaImg1 = imagem.select('classification_' + (parseInt(ano) + 1)).mask(mask.eq(1)).where(mask.eq(1), valor);
  return imagem.select('classification_' + ano).blend(mudaImg).blend(mudaImg1);
}

/**
 * Corrects isolated 3-year anomalies: replaces year[t, t+1, t+2] with `valor` if year[t-1] and year[t+3] equal `valor`.
 */
function mask5(valor, ano, imagem) {
  var mask = imagem.select('classification_' + (parseInt(ano) - 1)).eq(valor)
    .and(imagem.select('classification_' + ano).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 1)).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 2)).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 3)).eq(valor));
  var mudaImg  = imagem.select('classification_' + ano).mask(mask.eq(1)).where(mask.eq(1), valor);
  var mudaImg1 = imagem.select('classification_' + (parseInt(ano) + 1)).mask(mask.eq(1)).where(mask.eq(1), valor);
  var mudaImg2 = imagem.select('classification_' + (parseInt(ano) + 2)).mask(mask.eq(1)).where(mask.eq(1), valor);
  return imagem.select('classification_' + ano).blend(mudaImg).blend(mudaImg1).blend(mudaImg2);
}

/**
 * Applies mask3 across the full time series using a 3-year sliding window.
 */
function window3years(imagem, valor) {
  var imgOut = imagem.select('classification_1985');
  years3.forEach(function(ano) {
    imgOut = imgOut.addBands(mask3(valor, ano, imagem));
  });
  imgOut = imgOut.addBands(imagem.select('classification_2025'));
  return imgOut;
}

/**
 * Applies mask4 across the full time series using a 4-year sliding window.
 */
function window4years(imagem, valor) {
  var imgOut = imagem.select('classification_1985');
  years4.forEach(function(ano) {
    imgOut = imgOut.addBands(mask4(valor, ano, imagem));
  });
  imgOut = imgOut.addBands(imagem.select('classification_2024'));
  imgOut = imgOut.addBands(imagem.select('classification_2025'));
  return imgOut;
}

/**
 * Applies mask5 across the full time series using a 5-year sliding window.
 */
function window5years(imagem, valor) {
  var imgOut = imagem.select('classification_1985');
  years5.forEach(function(ano) {
    imgOut = imgOut.addBands(mask5(valor, ano, imagem));
  });
  imgOut = imgOut.addBands(imagem.select('classification_2023'));
  imgOut = imgOut.addBands(imagem.select('classification_2024'));
  imgOut = imgOut.addBands(imagem.select('classification_2025'));
  return imgOut;
}

/**
 * Corrects the first year (1985) if years 1986 and 1987 both equal `valor`.
 */
function mask3first(valor, imagem) {
  var mask = imagem.select('classification_1985').neq(valor)
    .and(imagem.select('classification_1986').eq(valor))
    .and(imagem.select('classification_1987').eq(valor));
  var mudaImg = imagem.select('classification_1985').mask(mask.eq(1)).where(mask.eq(1), valor);
  var imgOut  = imagem.select('classification_1985').blend(mudaImg);
  imgOut = imgOut.addBands([
    imagem.select('classification_1986'), imagem.select('classification_1987'),
    imagem.select('classification_1988'), imagem.select('classification_1989'),
    imagem.select('classification_1990'), imagem.select('classification_1991'),
    imagem.select('classification_1992'), imagem.select('classification_1993'),
    imagem.select('classification_1994'), imagem.select('classification_1995'),
    imagem.select('classification_1996'), imagem.select('classification_1997'),
    imagem.select('classification_1998'), imagem.select('classification_1999'),
    imagem.select('classification_2000'), imagem.select('classification_2001'),
    imagem.select('classification_2002'), imagem.select('classification_2003'),
    imagem.select('classification_2004'), imagem.select('classification_2005'),
    imagem.select('classification_2006'), imagem.select('classification_2007'),
    imagem.select('classification_2008'), imagem.select('classification_2009'),
    imagem.select('classification_2010'), imagem.select('classification_2011'),
    imagem.select('classification_2012'), imagem.select('classification_2013'),
    imagem.select('classification_2014'), imagem.select('classification_2015'),
    imagem.select('classification_2016'), imagem.select('classification_2017'),
    imagem.select('classification_2018'), imagem.select('classification_2019'),
    imagem.select('classification_2020'), imagem.select('classification_2021'),
    imagem.select('classification_2022'), imagem.select('classification_2023'),
    imagem.select('classification_2024'), imagem.select('classification_2025')
  ]);
  return imgOut;
}

/**
 * Corrects the last year (2025) if years 2023 and 2024 both equal `valor`.
 */
function mask3last(valor, imagem) {
  var mask = imagem.select('classification_2023').eq(valor)
    .and(imagem.select('classification_2024').eq(valor))
    .and(imagem.select('classification_2025').neq(valor));
  var mudaImg = imagem.select('classification_2025').mask(mask.eq(1)).where(mask.eq(1), valor);
  var imgOut  = imagem.select('classification_1985');
  imgOut = imgOut.addBands([
    imagem.select('classification_1986'), imagem.select('classification_1987'),
    imagem.select('classification_1988'), imagem.select('classification_1989'),
    imagem.select('classification_1990'), imagem.select('classification_1991'),
    imagem.select('classification_1992'), imagem.select('classification_1993'),
    imagem.select('classification_1994'), imagem.select('classification_1995'),
    imagem.select('classification_1996'), imagem.select('classification_1997'),
    imagem.select('classification_1998'), imagem.select('classification_1999'),
    imagem.select('classification_2000'), imagem.select('classification_2001'),
    imagem.select('classification_2002'), imagem.select('classification_2003'),
    imagem.select('classification_2004'), imagem.select('classification_2005'),
    imagem.select('classification_2006'), imagem.select('classification_2007'),
    imagem.select('classification_2008'), imagem.select('classification_2009'),
    imagem.select('classification_2010'), imagem.select('classification_2011'),
    imagem.select('classification_2012'), imagem.select('classification_2013'),
    imagem.select('classification_2014'), imagem.select('classification_2015'),
    imagem.select('classification_2016'), imagem.select('classification_2017'),
    imagem.select('classification_2018'), imagem.select('classification_2019'),
    imagem.select('classification_2020'), imagem.select('classification_2021'),
    imagem.select('classification_2022'), imagem.select('classification_2023'),
    imagem.select('classification_2024')
  ]);
  imgOut = imgOut.addBands(imagem.select('classification_2025').blend(mudaImg));
  return imgOut;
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
  var allBandNames = image.bandNames();
  var classIds     = ee.List.sequence(0, 34);

  allBandNames.evaluate(function(bands, error) {
    if (error) print(error.message);
    var yearsAreas = [];

    bands.forEach(function(band) {
      var year      = ee.String(band).split('_').get(1);
      var yearImage = image.select([band]);

      var covers = classIds.map(function(classId) {
        classId = ee.Number(classId).int8();
        var coverArea = yearImage.eq(classId).multiply(pixelArea).divide(1e6);
        return coverArea.reduceRegion(reducer).get(band);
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
      folder:      'P02-TemporalFilter-CLASSIFICATION'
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
