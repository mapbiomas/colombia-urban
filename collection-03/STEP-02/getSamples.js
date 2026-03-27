/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 (CROSS-CUTTING: URBAN)
 * STEP 02: TRAINING SAMPLE GENERATION FOR URBAN CLASSIFICATION
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Generates training samples for urban area classification by
 *                extracting stable urban/non-urban pixels from the Collection 2
 *                integration image, applying interactive polygon remaps and
 *                spatial inclusion/exclusion masks, and sampling mosaic feature
 *                space values at stratified points across the full time series.
 * @inputs        - Collection 2 integration image (stable pixel source)
 *                - Urban classification area mask (from STEP 01)
 *                - Mosaic image collections
 *                - Urban region FeatureCollection
 *                - Optional Code Editor geometry imports (see @geom_struct)
 * @outputs       - Earth Engine Asset: training samples FeatureCollection saved
 *                  to the 'URBAN/SAMPLES' folder.
 * @geom_struct   REMAP POLYGONS (remapStablePixel.polygons — to_urban / to_no_urban):
 *                Each must be a FeatureCollection imported in the Code Editor.
 *                Each feature must contain two string properties:
 *                - 'original': Comma-separated class IDs to replace (e.g., '27')
 *                - 'new':      Comma-separated target class IDs (e.g., '24')
 *
 *                INCLUSION / EXCLUSION (classificationArea — inclusion / exclusion):
 *                Each must be a FeatureCollection imported in the Code Editor.
 *                Each feature must contain one numeric property:
 *                - 'value': Set to 1 to mark the area as included or excluded.
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionId: 30407,
  country: 'COLOMBIA',
  previewYears: [2019, 2020],
  samples: [
    0,    // Non-urban sample count
    500   // Urban sample count
  ],
  versionOut: '1',
  remapStablePixel: {
    // to_urban and to_no_urban must be imported as FeatureCollections in the Code Editor.
    // Each feature requires 'original' and 'new' properties (see @geom_struct).
    polygons: [
      typeof to_urban    !== 'undefined' ? to_urban    : null,
      typeof to_no_urban !== 'undefined' ? to_no_urban : null
    ],
  },
  classificationArea: {
    maskArea: {
      col: 'COLECCION2',       // Collection identifier for the classification area asset
      versionClassArea: '1',   // Version of the classification area mask
    },
    // inclusion and exclusion must be imported as FeatureCollections in the Code Editor.
    // Each feature requires a 'value: 1' property (see @geom_struct).
    inclusion: typeof inclusion !== 'undefined' ? inclusion : ee.FeatureCollection([]),
    exclusion: typeof exclusion !== 'undefined' ? exclusion : ee.FeatureCollection([]),
    shapefile: {
      useShp: false,       // true: use saved geometries from a previous cycle
      col: 'COLECCION2',
      step: 'step2',       // 'step2' or 'step3'
      shpVersion: '1',
      path: '',            // Asset path for external exclusion zones
      name: ''             // Asset name for external exclusion zones
    }
  },
  exportAssets: {
    geometries: false  // true: export inclusion/exclusion geometries as an asset
  }
};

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

// Spectral and terrain bands used as input features for classification.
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

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes = require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js');
var palettesModule = require('users/gena/packages:palettes');
var mapbiomasPalette = palettes.get('ColombiaCol3');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';

// ==============================================================================
// CLASS: SampleUrban
// ==============================================================================

var SampleUrban = function(parameters) {

  // --- Input asset paths ---
  this.inputs = {
    regions:          basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/regiones_urbanaC3',
    regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
    samplesOut:       basePath + 'LULC/COLLECTION3/CROSS_CUTTING/URBAN/SAMPLES/',
    classificationArea: basePath + 'LULC/COLLECTION3/CROSS_CUTTING/URBAN/STEP1_REGIONS/classification_mask/URBAN-REF-ACCUM-' +
                        parameters.country + '-' + parameters.regionId + '-' + parameters.classificationArea.maskArea.versionClassArea,
    step2Geometry: basePath + 'projects/mapbiomas-raisg/COLECCION2/TRANSVERSALES/URBAN/STEP2_GEOMETRY/urban-' +
                   parameters.regionId + '-' + parameters.country + '-' + parameters.classificationArea.shapefile.shpVersion,
    step3Geometry: basePath + 'projects/mapbiomas-raisg/COLECCION2/TRANSVERSALES/URBAN/STEP3_GEOMETRY/urban-' +
                   parameters.regionId + '-' + parameters.country + '-' + parameters.classificationArea.shapefile.shpVersion,
    references: {
      collection1:  'projects/mapbiomas-public/assets/colombia/collection2/mapbiomas_colombia_collection2_integration_v1',
      urbanAllRef:  'projects/mapbiomas-public/assets/colombia/collection2/mapbiomas_colombia_collection2_integration_v1',
      colombia:     'projects/mapbiomas-public/assets/colombia/collection2/mapbiomas_colombia_collection2_integration_v1',
    },
    palette: require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js').get('ColombiaCol3')
  };

  // --- Initialization ---
  this.init = function(paramObj) {
    var _this = this;
    var assetClassArea = _this.inputs.classificationArea;
    var assetCollection2 = _this.inputs.references.collection1;

    var regionId = paramObj.regionId;
    var previewYears = paramObj.previewYears;
    var nSamples = paramObj.samples;

    var urbanAllRef = ee.Image('projects/mapbiomas-raisg/MOSAICOS/Urbana_all_ref_v1');

    // Load shapefile-based inclusion/exclusion geometry if useShp is enabled
    var assetShpInclExcl;
    if (paramObj.classificationArea.shapefile.step === 'step2') {
      assetShpInclExcl = _this.inputs.step2Geometry;
    } else if (paramObj.classificationArea.shapefile.step === 'step3') {
      assetShpInclExcl = _this.inputs.step3Geometry;
    }
    assetShpInclExcl = assetShpInclExcl.replace('COLECCION2', paramObj.classificationArea.shapefile.col);
    print('assetShpInclExcl', assetShpInclExcl);

    var regionData = _this.getRegion(_this.inputs.regions, regionId);
    var regionMask = regionData.rasterMask;
    var regionLayer = regionData.vector;
    Map.addLayer(regionLayer, {}, 'Region ' + regionId);

    var countryName = paramObj.country.split(' ').join('-').toUpperCase();
    var versionOut = paramObj.versionOut;

    var collection2 = ee.Image(assetCollection2).updateMask(regionMask);
    var mosaics = _this.getMosaic(regionLayer);

    var classesList = ee.List.sequence(1, 34).getInfo();
    var stablePixels = _this.getStablePixels(collection2, classesList);
    print('stablePixels', stablePixels);

    // Build binary reference image: urban (24) vs non-urban (27)
    var nodata = stablePixels.neq(24);
    var urban  = stablePixels.eq(24);
    var stableReference = ee.Image(0).updateMask(regionMask);
    stableReference = stableReference
      .where(urban.eq(1), 24)
      .where(nodata.eq(1), 27)
      .updateMask(regionMask)
      .rename('reference');

    // Apply interactive polygon remapping (to_urban / to_no_urban imports)
    var polygons = paramObj.remapStablePixel.polygons.filter(function(poly) { return poly !== null; });
    stableReference = _this.remapWithPolygons(stableReference, polygons);

    // Apply external shapefile exclusion filter
    stableReference = _this.excludeAreas(
      stableReference,
      paramObj.classificationArea.shapefile.path,
      paramObj.classificationArea.shapefile.name
    );

    assetClassArea = assetClassArea.replace('COLECCION2', paramObj.classificationArea.maskArea.col);
    print('assetClassArea', assetClassArea);

    var classArea = ee.Image(assetClassArea).updateMask(regionMask);
    classArea = _this.includeExclude(classArea, paramObj.classificationArea.inclusion, paramObj.classificationArea.exclusion);

    if (paramObj.classificationArea.shapefile.useShp) {
      var inclusionShp = ee.FeatureCollection(assetShpInclExcl).filter(ee.Filter.eq('type', 'inclusion'));
      var exclusionShp = ee.FeatureCollection(assetShpInclExcl).filter(ee.Filter.eq('type', 'exclusion'));
      classArea = _this.includeExclude(classArea, inclusionShp, exclusionShp);
      Map.addLayer(inclusionShp, {}, 'Inclusion SHP', false);
      Map.addLayer(exclusionShp, {}, 'Exclusion SHP', false);
    }

    var geometriesInclExcl = ee.FeatureCollection([
      paramObj.classificationArea.inclusion,
      paramObj.classificationArea.exclusion
    ]).flatten();

    stableReference = stableReference.updateMask(classArea);

    // Stratified sample points by class
    var points = stableReference
      .addBands(ee.Image.pixelLonLat())
      .stratifiedSample({
        numPoints: 0,
        classBand: 'reference',
        region: regionLayer.geometry().bounds(),
        scale: 30,
        seed: 1,
        geometries: true,
        dropNulls: true,
        classValues: [24, 27],
        classPoints: [nSamples[1], nSamples[0]]
      });

    print('Points class 24:', points.filter(ee.Filter.eq('reference', 24)).size());
    print('Points class 27:', points.filter(ee.Filter.eq('reference', 27)).size());

    Map.setOptions('SATELLITE');

    // Terrain layers
    var dem = ee.Image('JAXA/ALOS/AW3D30_V1_1').select('AVE');
    var slope = ee.Terrain.slope(dem).rename('slope');
    var slppost = ee.Image('projects/mapbiomas-raisg/MOSAICOS/slppost2_30_v2').rename('slppost');
    var shadeMask2 = ee.Image('projects/mapbiomas-raisg/MOSAICOS/shademask2_v2').rename('shade_mask2');
    var urbanAllRefRaster = ee.Image(urbanAllRef);

    // Build training samples for each year
    var samplesList = ee.List([]);

    years.forEach(function(year) {
      var mosaicYear = mosaics
        .filter(ee.Filter.eq('year', Number(year)))
        .filterBounds(regionLayer)
        .median()
        .addBands(dem.rename('elevation'))
        .addBands(slope)
        .addBands(slppost)
        .addBands(shadeMask2)
        .updateMask(regionMask);

      mosaicYear = _this.newIndex(mosaicYear, urbanAllRefRaster, 1);
      var mosaicSel = mosaicYear.updateMask(mosaicYear.select('blue_median')).select(featureSpace).updateMask(classArea);
      print('Mosaic ' + year, mosaicSel.bandNames());

      var trainingSamples = _this.getSamples(stableReference, mosaicSel, points);
      samplesList = samplesList.add(
        trainingSamples.training.map(function(feature) {
          return feature.set('year', year);
        })
      );

      if (previewYears.indexOf(year) > -1) {
        Map.addLayer(
          mosaicYear,
          { bands: ['swir2_median', 'swir1_median', 'red_median'], gain: [0.1, 0.06, 0.1] },
          'Mosaic ' + year, false
        );
        Map.addLayer(
          mosaicYear.select('nuaci_median2').updateMask(regionMask),
          { bands: ['nuaci_median2'], min: 0, max: 200, palette: ['504eff','1ffff4','32ff23','fff71d','ffc31d','ff0000'] },
          'NUACI ' + year, false
        );
      }
    });

    samplesList = ee.FeatureCollection(samplesList).flatten();

    // Export samples
    var fileNameOut = 'urban-' + regionId + '-' + countryName + '-' + versionOut;
    var assetIdOut = _this.inputs.samplesOut + fileNameOut;
    Export.table.toAsset(samplesList, fileNameOut, assetIdOut);

    // Export inclusion/exclusion geometries
    var assetIdGeom = 'projects/mapbiomas-raisg/MAPBIOMAS-COLOMBIA/COLECCION2/TRANSVERSALES/URBANA/STEP2_GEOMETRY/' + fileNameOut;
    if (paramObj.exportAssets.geometries) {
      if (paramObj.classificationArea.shapefile.useShp === false) {
        Export.table.toAsset(geometriesInclExcl, 'geom-' + fileNameOut, assetIdGeom);
      } else {
        geometriesInclExcl = ee.FeatureCollection(assetShpInclExcl).merge(geometriesInclExcl);
        Export.table.toAsset(geometriesInclExcl, 'geom-' + fileNameOut, assetIdGeom);
      }
    }

    // Visualization layers
    Map.addLayer(classArea, { palette: 'fcff00' }, 'Classification Area', false);
    Map.addLayer(
      stableReference,
      { min: 0, max: 34, palette: _this.inputs.palette },
      'Stable Reference', false
    );

    var eeColors = ee.List(_this.inputs.palette);
    var trainingPointsColor = ee.FeatureCollection(points).map(function(feature) {
      return feature.set({
        style: {
          color: eeColors.get(feature.get('reference')),
          pointSize: 4
        }
      });
    });
    Map.addLayer(trainingPointsColor.style({ styleProperty: 'style' }), {}, 'Training Points', false);
  };

  // --- Helper methods ---

  /**
   * Retrieves and merges image mosaics filtered by the region of interest.
   */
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

  /**
   * Computes the NUACI urban index and appends it as a band to the mosaic image.
   */
  this.newIndex = function(image, urbanAllRef, threshold) {
    var uNTL = urbanAllRef.gte(threshold);

    var ndvi = image.expression('float(nir - red)/(nir + red)', {
      nir: image.select('nir_median'),
      red: image.select('red_median')
    });
    var ndwi = image.expression('float(swir1 - green)/(swir1 + green)', {
      swir1: image.select('swir1_median'),
      green: image.select('green_median')
    });
    var ndbi = image.expression('float(swir1 - nir)/(swir1 + nir)', {
      nir: image.select('nir_median'),
      swir1: image.select('swir1_median')
    });

    var nuaci = image.expression(
      'float(uNTL) * (1.0 - sqrt(pow((NDWI + 0.05), 2) + (pow((NDVI + 0.1), 2) + (pow((NDBI + 0.1), 2)))))',
      { uNTL: uNTL, NDVI: ndvi, NDBI: ndbi, NDWI: ndwi }
    ).multiply(100).add(100).byte().rename(['nuaci_median2']);

    nuaci = ee.Image(1).where(nuaci, nuaci).rename(['nuaci_median2']);
    return image.addBands(nuaci.select([0], ['nuaci_median2']));
  };

  /**
   * Extracts pixels that remained the same class throughout the entire time series.
   */
  this.getStablePixels = function(image, classes) {
    var bandNames = image.bandNames();
    var images = [];

    classes.forEach(function(classId) {
      var previousBand = image.select([bandNames.get(0)]).eq(classId);

      var singleClass = ee.Image(
        bandNames.slice(1).iterate(
          function(bandName, prevBand) {
            return image.select(ee.String(bandName)).eq(classId).multiply(prevBand);
          },
          previousBand
        )
      );

      singleClass = singleClass.updateMask(singleClass.eq(1)).multiply(classId);
      images.push(singleClass);
    });

    var allStable = ee.Image();
    for (var i = 0; i < classes.length; i++) {
      allStable = allStable.blend(images[i]);
    }
    return allStable;
  };

  /**
   * Generates the Region of Interest (ROI) vector and raster mask.
   */
  this.getRegion = function(regionPath, regionId) {
    var setVersion = function(item) { return item.set('version', 1); };

    var regionData = ee.FeatureCollection(regionPath)
      .filter(ee.Filter.eq('id_regionC', regionId));

    var regionMask = regionData
      .map(setVersion)
      .reduceToImage(['version'], ee.Reducer.first());

    return { vector: regionData, rasterMask: regionMask };
  };

  /**
   * Applies inclusion and exclusion FeatureCollections to a classification area mask.
   */
  this.includeExclude = function(layer, includeFc, excludeFc) {
    var inclusionRegions = ee.FeatureCollection(includeFc)
      .reduceToImage(['value'], ee.Reducer.first()).eq(1);
    var exclusionRegions = ee.FeatureCollection(excludeFc)
      .reduceToImage(['value'], ee.Reducer.first()).eq(1);

    layer = layer.where(exclusionRegions.eq(1), 0).selfMask();
    layer = ee.Image(0).where(layer.eq(1), 1).where(inclusionRegions.eq(1), 1).selfMask();
    return layer;
  };

  /**
   * Masks out areas defined by an external shapefile asset from the reference image.
   */
  this.excludeAreas = function(image, shapePath, shapeName) {
    var hasShapes = shapePath !== '' && shapeName !== '';

    if (hasShapes) {
      var setVersion = function(item) { return item.set('version', 1); };
      var exclusionMask = ee.FeatureCollection(shapePath + shapeName)
        .map(setVersion)
        .reduceToImage(['version'], ee.Reducer.first())
        .eq(1);
      return image.where(exclusionMask.eq(1), 0).selfMask();
    }

    return image;
  };

  /**
   * Remaps areas enclosed by user-drawn polygons using per-feature class mappings.
   */
  this.remapWithPolygons = function(stablePixels, polygonsList) {
    if (polygonsList.length > 0) {
      polygonsList.forEach(function(polygon) {
        var excluded = polygon.map(function(layer) {
          var area = stablePixels.clip(layer);
          var fromList = ee.String(layer.get('original')).split(',').map(function(item) {
            return ee.Number.parse(item);
          });
          var toList = ee.String(layer.get('new')).split(',').map(function(item) {
            return ee.Number.parse(item);
          });
          return area.remap(fromList, toList);
        });

        excluded = ee.ImageCollection(excluded).mosaic();
        stablePixels = excluded.unmask(stablePixels).rename('reference');
        stablePixels = stablePixels.mask(stablePixels.neq(0));
      });
    }
    return stablePixels;
  };

  /**
   * Samples mosaic feature space values at stratified reference points.
   */
  this.getSamples = function(reference, mosaicImg, pointsData) {
    var trainingData = reference
      .addBands(mosaicImg)
      .sampleRegions({
        collection: pointsData,
        properties: ['reference'],
        scale: 30,
        geometries: true,
        tileScale: 4
      });

    return { points: pointsData, training: trainingData };
  };

  return this.init(parameters);
};

// ==============================================================================
// RUN
// ==============================================================================

var Samples = new SampleUrban(param);
