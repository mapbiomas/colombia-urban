/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 - CROSS-CUTTING: URBAN
 * STEP 03: RANDOM FOREST CLASSIFICATION
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Classifies urban areas using a Random Forest model trained on
 *                stable-pixel samples. Applies additional stable and non-stable
 *                samples, year-based exclusion masks, and water masking. Exports
 *                a multi-band classification image to an Earth Engine asset.
 * @inputs        - Training samples FeatureCollection (urban-{regionId}-{country}-{version})
 *                - Mosaic ImageCollections (mosaics-3-ct, mosaics-6, mosaics-3, col-amazonia-pathrow)
 *                - Classification area mask (URBAN-REF-ACCUM-*)
 *                - Urban all-reference raster (Urbana_all_ref_v2)
 * @outputs       - Earth Engine Asset: RF classification image saved to 'clasificacion/'
 * @geom_struct   ADDITIONAL STABLE SAMPLES (additionalSamples.polygons):
 *                Each item must be a FeatureCollection imported in the Code Editor.
 *                No required properties — polygons define the sampling region.
 *                Class IDs are set by additionalSamples.classes in matching order.
 *
 *                ADDITIONAL NON-STABLE SAMPLES (additionalSamplesNonStable.polygons):
 *                Each item must be a FeatureCollection imported in the Code Editor.
 *                Each feature must contain:
 *                - 't0': Start year of the non-stable period (integer)
 *                - 't1': End year of the non-stable period (integer)
 *                - 'reference': Target class ID for sampling
 *
 *                INCLUSION / EXCLUSION AREAS (classificationArea.inclusion / .exclusion):
 *                Each must be a FeatureCollection imported in the Code Editor.
 *                Each feature must contain:
 *                - 'value': Set to 1 to mark the area as inclusion or exclusion
 *
 *                YEAR-RANGE EXCLUSIONS (exclusionYearRanges):
 *                Each item must be a FeatureCollection imported in the Code Editor.
 *                Each feature must contain:
 *                - 't0': Start year of the exclusion range (integer)
 *                - 't1': End year of the exclusion range (integer)
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionId: 30407,
  country: 'COLOMBIA',
  trees: 50,
  previewYears: [2000, 2018, 2020, 2021, 2025],
  printPreview: true,
  tileScale: 8,
  versionInputSample: '1',
  versionOutClass: '1',
  globalSurfaceWaterThreshold: 1,
  additionalSamples: {
    polygons: [typeof geometry_24 !== 'undefined' ? geometry_24 : null,
               typeof geometry_27 !== 'undefined' ? geometry_27 : null],
    classes: [24, 27], // class IDs matching the polygon order
    points: [50, 30]   // number of samples to add per class
  },
  additionalSamplesNonStable: {
    // Non-stable sample count equals total pixels intersecting the mosaic (no random sampling)
    polygons: [/* e.g., Muestra24_1985_1990, Muestra27_1985_1990 */],
  },
  exclusionYearRanges: [/* e.g., exclusion_2021 */],
  classificationArea: {
    maskArea: {
      col: 'COLECCION2',       // COLECCION4, COLECCION5
      versionClassArea: '1',   // classification area version
    },
    inclusion: typeof inclusion !== 'undefined' ? inclusion : ee.FeatureCollection([]),
    exclusion: typeof exclusion !== 'undefined' ? exclusion : ee.FeatureCollection([]),
    shapefile: {
      useShp: false,           // use pre-built geometries from later steps (cycle 2)
      col: 'COLECCION1',       // COLECCION1, COLECCION2
      step: 'step2',           // 'step2', 'step3'
      shpVersion: '1',
    }
  }
};

var featureSpace = [
  'blue_median',
  'green_median',
  'red_median',
  'red_wet',
  'nir_median',
  'nir_wet',
  'swir1_median',
  'swir2_median',
  'ndvi_median',
  'ndvi_wet',
  'wefi_wet',
  'gcvi_wet',
  'sefi_median',
  'soil_median',
  'snow_median',
  'evi2_median',
  'ndwi_mcfeeters_median',
  'mndwi_median',
  'slope',
  'slppost',
  'elevation',
  'shade_mask2',
  'nuaci_median2'
];

// Years to process across the full time series.
// Years with no classification band will show a layer error in the map panel
// but will not stop the script from running.
var years = [
  1985, 1986, 1987, 1988, 1989,
  1990, 1991, /*1992,*/ 1993, 1994,
  1995, 1996, 1997, 1998, 1999,
  2000, 2001, 2002, 2003, 2004,
  2005, 2006, 2007, 2008, 2009,
  2010, 2011, 2012, 2013, 2014,
  2015, 2016, 2017, 2018, 2019,
  2020, 2021, 2022, 2023, 2024,
  2025
];

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes = require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js');
var mapbiomasPalette = palettes.get('ColombiaCol3');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';

// ==============================================================================
// 3. CLASS DEFINITION
// ==============================================================================

var UrbanClassification = function(parameters) {

  this.param = parameters;

  // --- Input asset paths ---
  this.inputs = {
    regions:            basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/regiones_urbanaC3',
    samplesPath:        basePath + 'LULC/COLLECTION3/CROSS_CUTTING/URBAN/SAMPLES/',
    classificationArea: basePath + 'LULC/COLLECTION3/CROSS_CUTTING/URBAN/STEP1_REGIONS/classification_mask/URBAN-REF-ACCUM-' +
                          parameters.country + '-' + parameters.regionId + '-' +
                          parameters.classificationArea.maskArea.versionClassArea,
    step2Geometry:      'projects/mapbiomas-raisg/COLECCION2/TRANSVERSALES/URBANA/STEP2_GEOMETRY/urban-' +
                          parameters.regionId + '-' + parameters.country + '-' +
                          parameters.classificationArea.shapefile.shpVersion,
    resultPath:         basePath + 'LULC/COLLECTION3/CROSS_CUTTING/URBAN/clasificacion/',
    urbanAllRef:        'projects/mapbiomas-raisg/MOSAICOS/Urbana_all_ref_v2',
    regionesMosaicos:   basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
    palette:            mapbiomasPalette
  };

  // --- Helper methods ---

  /** Initializes the classification pipeline and triggers the full processing chain. */
  this.init = function(paramObj) {

    Map.setOptions({ mapTypeId: 'SATELLITE' });

    var _this        = this;
    var regionId     = paramObj.regionId;
    var countryName  = paramObj.country;
    var threshGsw    = paramObj.globalSurfaceWaterThreshold;
    var additionalSamples = paramObj.additionalSamples;
    var treesNum     = paramObj.trees;
    var versionInput = paramObj.versionInputSample.toString();
    var versionOut   = paramObj.versionOutClass.toString();
    var exclusionAreas = paramObj.exclusionYearRanges;

    var regionData  = _this.getRegion(_this.inputs.regions, regionId);
    var regionMask  = regionData.rasterMask;
    var regionLayer = regionData.vector;
    Map.addLayer(regionLayer, {}, 'Region', true);

    var mosaics = _this.getMosaic(regionLayer);

    var assetClassArea = _this.inputs.classificationArea
      .replace('COLECCION2', paramObj.classificationArea.maskArea.col);
    print('assetClassArea', assetClassArea);

    var classArea = ee.Image(assetClassArea).updateMask(regionMask);

    var assetShpInclExcl = _this.inputs.step2Geometry
      .replace('COLECCION2', paramObj.classificationArea.shapefile.col);
    print('assetShpInclExcl', assetShpInclExcl);

    if (paramObj.classificationArea.shapefile.useShp) {
      var inclusionShp = ee.FeatureCollection(assetShpInclExcl).filter(ee.Filter.eq('type', 'inclusion'));
      var exclusionShp = ee.FeatureCollection(assetShpInclExcl).filter(ee.Filter.eq('type', 'exclusion'));
      classArea = _this.includeExclude(classArea, inclusionShp, exclusionShp);
      Map.addLayer(inclusionShp, {}, 'Inclusion SHP', false);
      Map.addLayer(exclusionShp, {}, 'Exclusion SHP', false);
    }

    // Year-based exclusion masks
    var exclusionStartMask, exclusionEndMask;
    if (exclusionAreas && exclusionAreas.length > 0) {
      var fixOverlap = function(fea) { return fea.union(fea); };
      exclusionAreas = exclusionAreas.map(fixOverlap);
      var allExclusionAreas = ee.FeatureCollection(exclusionAreas);

      exclusionStartMask = allExclusionAreas
        .reduceToImage(['t0'], ee.Reducer.min())
        .clipToBoundsAndScale({ geometry: allExclusionAreas.geometry(), scale: 30 });

      exclusionEndMask = allExclusionAreas
        .reduceToImage(['t1'], ee.Reducer.max())
        .clipToBoundsAndScale({ geometry: allExclusionAreas.geometry(), scale: 30 });
    }

    classArea = _this.includeExclude(
      classArea,
      paramObj.classificationArea.inclusion,
      paramObj.classificationArea.exclusion
    );

    var samplesAssetId  = 'urban-' + regionId + '-' + countryName + '-' + versionInput;
    var trainingSamples = ee.FeatureCollection(_this.inputs.samplesPath + samplesAssetId);
    print('Loading samples from:', _this.inputs.samplesPath + samplesAssetId);

    var classifier = ee.Classifier.smileRandomForest({
      numberOfTrees: treesNum,
      variablesPerSplit: 1
    });

    var dem        = ee.Image('JAXA/ALOS/AW3D30_V1_1').select('AVE');
    var slope      = ee.Terrain.slope(dem).rename('slope');
    var slppost    = ee.Image('projects/mapbiomas-raisg/MOSAICOS/slppost2_30_v2').rename('slppost');
    var shadeMask2 = ee.Image('projects/mapbiomas-raisg/MOSAICOS/shademask2_v2').rename('shade_mask2');
    var water      = ee.Image('JRC/GSW1_2/GlobalSurfaceWater').select('occurrence').gte(threshGsw);

    var urbanAllRefRaster = ee.Image(_this.inputs.urbanAllRef);

    var geomMask = ee.FeatureCollection(regionLayer.geometry().bounds())
      .map(function(item) { return item.set('version', 1); })
      .reduceToImage(['version'], ee.Reducer.first());

    // Non-stable sample extraction — only if polygons are provided
    var regionsNonStableSample = ee.FeatureCollection(paramObj.additionalSamplesNonStable.polygons).flatten();
    var yearStart = null;
    var yearEnd   = null;
    if (paramObj.additionalSamplesNonStable.polygons.length > 0) {
      yearStart = regionsNonStableSample.aggregate_min('t0').getInfo();
      yearEnd   = regionsNonStableSample.aggregate_max('t1').getInfo();
    }

    var classifiedImage = ee.Image().byte();

    years.forEach(function(year) {

      var yearMosaic = mosaics.filter(ee.Filter.eq('year', year))
        .filterBounds(regionLayer)
        .median()
        .addBands(dem.rename('elevation'))
        .addBands(slope)
        .addBands(slppost)
        .addBands(shadeMask2)
        .updateMask(regionMask);

      yearMosaic = _this.newIndex(yearMosaic, urbanAllRefRaster, 1);

      var yearMosaicSel = yearMosaic.select(featureSpace)
        .updateMask(yearMosaic.select('blue_median'))
        .updateMask(classArea);

      Map.addLayer(
        yearMosaic,
        { bands: ['swir2_median', 'swir1_median', 'red_median'], gain: [0.1, 0.06, 0.1] },
        'Mosaic ' + year,
        false
      );

      var yearSamples = trainingSamples.filter(ee.Filter.eq('year', year))
        .map(function(feature) { return _this.removeProperty(feature, 'year'); });

      var validPolygons = additionalSamples.polygons.filter(function(poly) { return poly !== null; });
      if (validPolygons.length > 0) {
        var insidePolygons = ee.FeatureCollection(validPolygons)
          .flatten()
          .reduceToImage(['id'], ee.Reducer.first());

        var outsidePolygons = insidePolygons.mask().eq(0).selfMask();
        outsidePolygons = geomMask.updateMask(outsidePolygons);

        var outsideVector = outsidePolygons.reduceToVectors({
          reducer: ee.Reducer.countEvery(),
          geometry: regionLayer.geometry().bounds(),
          scale: 30,
          maxPixels: 1e13
        });

        var newSamples = _this.resampleCover(yearMosaicSel, additionalSamples);
        yearSamples = yearSamples.filterBounds(outsideVector).merge(newSamples);
      }

      if (paramObj.additionalSamplesNonStable.polygons.length > 0 && year >= yearStart && year <= yearEnd) {
        var polygonsYear = regionsNonStableSample
          .filterBounds(regionLayer)
          .filter(ee.Filter.and(
            ee.Filter.lte('t0', year),
            ee.Filter.gte('t1', year)
          ));
        var newNonStableSamples = yearMosaicSel.sampleRegions(polygonsYear, ['reference'], 30, null, 4);
        print('Non-stable samples for year: ' + year);
        print(newNonStableSamples.aggregate_histogram('reference'));
        yearSamples = yearSamples.merge(newNonStableSamples);
      }

      var classified = _this.classifyRandomForests(yearMosaicSel, classifier, yearSamples);
      var layerName  = 'classification_' + year.toString();

      if (exclusionAreas && exclusionAreas.length > 0) {
        classified = classified.where(
          exclusionStartMask.lte(year).and(exclusionEndMask.gte(year)), 27
        );
      }

      classified = classified.where(water.eq(1), 27);
      classifiedImage = classifiedImage.addBands(classified.rename(layerName));

      Map.addLayer(
        classified.rename(layerName).updateMask(classArea),
        { min: 0, max: _this.inputs.palette.length - 1, palette: _this.inputs.palette },
        'Classification ' + year,
        false
      );
    });

    Map.addLayer(classArea, { palette: 'fcff00' }, 'Class Area', false);

    // Export — slice(1) removes the initial empty band added by ee.Image().byte()
    var siteName = samplesAssetId.toUpperCase() + '-RF-' + versionOut;

    classifiedImage = classifiedImage.slice(1).updateMask(classArea).byte()
      .set({
        region:  regionId,
        country: countryName,
        method:  'Random forest',
        version: versionOut
      });

    if (paramObj.printPreview) print('Final Classified Image', classifiedImage);

    Export.image.toAsset({
      image:            classifiedImage,
      description:      siteName,
      assetId:          _this.inputs.resultPath + siteName,
      region:           regionLayer.geometry().bounds(),
      scale:            30,
      maxPixels:        1e13,
      pyramidingPolicy: { '.default': 'mode' }
    });
  };

  /** Applies inclusion and exclusion FeatureCollections to a binary classification area mask. */
  this.includeExclude = function(layer, includeFc, excludeFc) {
    var inclusionRegions = ee.FeatureCollection(includeFc)
      .reduceToImage(['value'], ee.Reducer.first())
      .clipToBoundsAndScale({ geometry: ee.FeatureCollection(includeFc).geometry(), scale: 30 })
      .eq(1);

    var exclusionRegions = ee.FeatureCollection(excludeFc)
      .reduceToImage(['value'], ee.Reducer.first())
      .clipToBoundsAndScale({ geometry: ee.FeatureCollection(excludeFc).geometry(), scale: 30 })
      .eq(1);

    layer = layer.where(exclusionRegions.eq(1), 0).selfMask();
    layer = ee.Image(0)
      .where(layer.eq(1), 1)
      .where(inclusionRegions.eq(1), 1)
      .selfMask();

    return layer;
  };

  /** Draws random samples from additional stable-pixel polygons for each specified class. */
  this.resampleCover = function(mosaicImg, additionalSamplesData) {
    var polygonsList   = additionalSamplesData.polygons.filter(function(poly) { return poly !== null; });
    var classIds       = additionalSamplesData.classes;
    var pointsData     = additionalSamplesData.points;
    var newSamplesList = [];

    polygonsList.forEach(function(polygon, i) {
      var newSample = mosaicImg.sample({
        numPixels:  pointsData[i],
        region:     polygon,
        scale:      30,
        projection: 'EPSG:4326',
        seed:       1,
        geometries: true,
        tileScale:  param.tileScale
      }).map(function(item) { return item.set('reference', classIds[i]); });

      newSamplesList.push(newSample);
    });

    return ee.FeatureCollection(newSamplesList).flatten();
  };

  /** Retrieves and clips image mosaics to the region of interest. */
  this.getMosaic = function(regionObj) {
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

    var regionMosaics = ee.FeatureCollection(this.inputs.regionesMosaicos);

    return mergedMosaics
      .filterBounds(regionObj)
      .map(function(img) {
        return img
          .clip(regionMosaics.filter(ee.Filter.eq('id_region', img.get('region_code'))))
          .clip(regionObj);
      });
  };

  /** Computes the NUACI urban index and appends it as a band to the mosaic image. */
  this.newIndex = function(image, urbanAllRefRaster, threshold) {
    var uNTL = urbanAllRefRaster.gte(threshold);

    var ndvi = image.expression('float(nir - red) / (nir + red)', {
      nir: image.select('nir_median'),
      red: image.select('red_median')
    });

    var ndwi = image.expression('float(swir1 - green) / (swir1 + green)', {
      swir1: image.select('swir1_median'),
      green: image.select('green_median')
    });

    var ndbi = image.expression('float(swir1 - nir) / (swir1 + nir)', {
      nir:   image.select('nir_median'),
      swir1: image.select('swir1_median')
    });

    var nuaci = image.expression(
      'float(uNTL) * (1.0 - sqrt(pow((NDWI + 0.05), 2) + (pow((NDVI + 0.1), 2) + (pow((NDBI + 0.1), 2)))))',
      { uNTL: uNTL, NDVI: ndvi, NDBI: ndbi, NDWI: ndwi }
    ).multiply(100).add(100).byte().rename(['nuaci_median2']);

    nuaci = ee.Image(1).where(nuaci, nuaci).rename(['nuaci_median2']);

    return image.addBands(nuaci.select([0], ['nuaci_median2']));
  };

  /** Generates the region of interest vector and raster mask. */
  this.getRegion = function(regionPath, regionId) {
    var setVersion = function(item) { return item.set('version', 1); };
    var regionData = ee.FeatureCollection(regionPath)
      .filter(ee.Filter.eq('id_regionC', regionId));
    var regionMask = regionData
      .map(setVersion)
      .reduceToImage(['version'], ee.Reducer.first());
    return { vector: regionData, rasterMask: regionMask };
  };

  /** Trains and applies a Random Forest classifier; returns a single-band byte classification. */
  this.classifyRandomForests = function(mosaicImg, classifierAlg, samplesData) {
    var bandsList = mosaicImg.bandNames();
    var nBands    = bandsList.size();
    var numPoints = samplesData.size();

    var nClassSamples = ee.List(
      samplesData.reduceColumns(ee.Reducer.toList(), ['reference']).get('list')
    ).reduce(ee.Reducer.countDistinct());

    var _classifier = ee.Classifier(
      ee.Algorithms.If(
        ee.Algorithms.IsEqual(nBands, 0), null,
        ee.Algorithms.If(
          ee.Algorithms.IsEqual(nClassSamples, 1), null,
          classifierAlg.train(samplesData, 'reference', bandsList)
        )
      )
    );

    var classifiedResult = ee.Image(
      ee.Algorithms.If(
        ee.Algorithms.IsEqual(numPoints, 0), ee.Image().rename('classification'),
        ee.Algorithms.If(
          ee.Algorithms.IsEqual(nBands, 0), ee.Image().rename('classification'),
          ee.Algorithms.If(
            ee.Algorithms.IsEqual(nClassSamples, 1), ee.Image().rename('classification'),
            mosaicImg.classify(_classifier)
          )
        )
      )
    ).unmask(27).toByte();

    return classifiedResult
      .where(classifiedResult.neq(24), 27)
      .where(classifiedResult.eq(24), 24);
  };

  /** Removes a single named property from a feature. */
  this.removeProperty = function(feature, property) {
    var properties = feature.propertyNames();
    var selectProperties = properties.filter(ee.Filter.neq('item', property));
    return feature.select(selectProperties);
  };

  return this.init(parameters);
};

// ==============================================================================
// RUN
// ==============================================================================

var Urban = new UrbanClassification(param);
