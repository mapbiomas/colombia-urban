/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 (CROSS-CUTTING: URBAN)
 * STEP 03: REFERENCE AREAS — ACCUMULATED URBAN MASK
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Compares and accumulates multiple urban reference datasets
 *                (ESRI, ESA, WSF, Col2 urban, DANE populated centers) to build
 *                a composite urban mask for a given region. The selected
 *                references are summed, optionally spatial-filtered by minimum
 *                connected pixels, and buffered to produce a classification
 *                mask for urban area mapping.
 * @inputs        - Collection 2 integration image
 *                - Urban region FeatureCollection
 *                - External reference ImageCollections (ESRI, ESA, WSF, HRSL, GLC)
 *                - DANE populated centers FeatureCollection
 * @outputs       - Earth Engine Asset: accumulated urban mask saved to
 *                  'STEP1_REGIONS/classification_mask'.
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  country: 'COLOMBIA',
  countryId: 3,
  regionCode: 30407,
  bufferDistance: 10,    // Max distance (meters) for cumulativeCost buffer
  previewYears: [2023, 2022, 2021, 2020, 2019],
  // Reference datasets to accumulate. Uncomment to activate.
  // Ref1 and Ref2 apply to Amazonia regions only.
  referenceAcc: [
    // 'Ref1_stable_pixel_of_urban_Col2',
    'Ref2_accumulated_of_urban_Col2',
    // 'Ref3_ESRI_Built_Area',
    // 'Ref4_ESA_WorldCover_project_2020_Built_up',
    // 'Ref5_World Settlement Footprint 2015',
    // 'Ref6_World Settlement Footprint 2019',
    // 'Ref7_World Settlement Footprint Evolution 1985-2015',
    // 'Ref8_Mapa_densidad_población_alta_resolución_CIESIN_Facebook',
    // 'Ref9_Global_land_cover_and_land_use_2019',
    'Ref10_CentrosPobladosDANE'  // DANE municipal seats and populated centers
  ],
  spatialFilter: {
    use: false,
    minGroupedPixels: 20,  // Minimum connected pixels to retain a patch
  },
  proportionalBufferArea: {
    use: true,
    threshold: 800,     // Connected pixel count threshold to split buffer zones
    lowerBuffer: 100    // Buffer distance (meters) for patches below threshold
  },
  version: 1,
  exportDrive: false
};

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes = require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js');
var palettesModule = require('users/gena/packages:palettes');
var mapbiomasPalette = palettes.get('ColombiaCol3');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';
var assets = {
  regions:          basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/regiones_urbanaC3',
  regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
  integrateCol2:    'projects/mapbiomas-public/assets/colombia/collection2/mapbiomas_colombia_collection2_integration_v1',
  populatedCenters: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/CabecerasMunicipales',
  outputMask:       basePath + 'LULC/COLLECTION3/CROSS_CUTTING/URBAN/STEP1_REGIONS/classification_mask',
  urbanCorine:      basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/RASTERS/URBAN/Urban_CORINE',
  communities:      basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/Comunidades',
  municipalSeats:   basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/Cabeceras_Mun',
  urbanRef:         basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/URBAN/urbanaref'
};

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var region = getRegion(assets.regions, param.regionCode);
var mosaic = getMosaic(region.vector);

// Collection 2 integration image
var integration = ee.Image(assets.integrateCol2);

// DANE populated centers rasterized by altitude attribute
var assetPopulatedCenter = ee.FeatureCollection(assets.populatedCenters).filterBounds(region.vector);
var rasterPopulatedCenter = assetPopulatedCenter
  .filter(ee.Filter.notNull(['ALTITUD']))
  .reduceToImage({ properties: ['ALTITUD'], reducer: ee.Reducer.first() });

// External reference datasets
var esaLc    = ee.ImageCollection('ESA/WorldCover/v100');
var esriLc   = ee.ImageCollection('projects/sat-io/open-datasets/landcover/ESRI_Global-LULC_10m');
var wsf2015  = ee.ImageCollection('projects/sat-io/open-datasets/WSF/WSF_2015');
var wsf2019  = ee.ImageCollection('projects/sat-io/open-datasets/WSF/WSF_2019');
var wsfEvo   = ee.ImageCollection('projects/sat-io/open-datasets/WSF/WSF_EVO');
var hrsl     = ee.ImageCollection('projects/sat-io/open-datasets/hrsl/hrslpop');
var glcMap2019 = ee.ImageCollection('projects/glad/GLCmap2019').mosaic();

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// --- Build reference binary images ---

// Col2 stable urban: pixels classified as urban (class 24) in all years
var accumulatedSum = integration.eq(24).reduce('sum');
var stables = accumulatedSum.eq(39).selfMask().multiply(24).selfMask();

// Col2 accumulated urban: pixels classified as urban (class 24) in any year
var urban = integration.eq(24);
var accumulated = urban.reduce('max').multiply(24).selfMask();

// Homologated built-up classes from ESA and ESRI
var esaLcMb  = esaLc.first().eq(50).multiply(24).selfMask();
var esriLcMb = esriLc.mosaic().eq(7).multiply(24).selfMask();

var hrslImage = hrsl.median();

// Binary reference bands (1 = presence, 0 = absence)
var refStables        = ee.Image(0).where(stables.selfMask(), 1).rename('Ref1_stable_pixel_of_urban_Col2');
var refAccumulated    = ee.Image(0).where(accumulated.selfMask(), 1).rename('Ref2_accumulated_of_urban_Col2');
var refEsriLcMb       = ee.Image(0).where(esriLcMb.selfMask(), 1).rename('Ref3_ESRI_Built_Area');
var refEsaLcMb        = ee.Image(0).where(esaLcMb.selfMask(), 1).rename('Ref4_ESA_WorldCover_project_2020_Built_up');
var refWsf2015        = ee.Image(0).where(wsf2015.mosaic().selfMask(), 1).rename('Ref5_World Settlement Footprint 2015');
var refWsf2019        = ee.Image(0).where(wsf2019.mosaic().selfMask(), 1).rename('Ref6_World Settlement Footprint 2019');
var refWsfEvo         = ee.Image(0).where(wsfEvo.mosaic().selfMask(), 1).rename('Ref7_World Settlement Footprint Evolution 1985-2015');
var refHrslImage      = ee.Image(0).where(hrslImage.selfMask(), 1).rename('Ref8_Mapa_densidad_población_alta_resolución_CIESIN_Facebook');
var refGlcMap2019     = ee.Image(0).where(glcMap2019.updateMask(glcMap2019.gt(240).and(glcMap2019.lte(249))).selfMask(), 1).rename('Ref9_Global_land_cover_and_land_use_2019');
var refPopulatedCenter = ee.Image(0).where(rasterPopulatedCenter.selfMask(), 1).rename('Ref10_CentrosPobladosDANE');

// Stack all references into a single multi-band image
var accumulatedTotal = ee.Image(0)
  .addBands(refStables)
  .addBands(refAccumulated)
  .addBands(refEsriLcMb)
  .addBands(refEsaLcMb)
  .addBands(refWsf2019)
  .addBands(refWsf2015)
  .addBands(refHrslImage)
  .addBands(refGlcMap2019)
  .addBands(refWsfEvo)
  .addBands(refPopulatedCenter)
  .updateMask(region.rasterMask);

print(accumulatedTotal.bandNames());

// Sum selected references and binarize
var accumulatedTotalSel = accumulatedTotal.select(param.referenceAcc).reduce('sum').selfMask();

// Binarize, reproject to 30m, and compute connected pixel count
var imageExport = accumulatedTotalSel.gte(1).updateMask(region.rasterMask).toUint8();
imageExport = imageExport.reproject('EPSG:4326', null, 30);
var connect = imageExport.connectedPixelCount(1000).rename('connected');

// Apply spatial filter — remove patches below minimum connected pixel threshold
if (param.spatialFilter.use) {
  imageExport = imageExport.mask(connect.select('connected').gte(param.spatialFilter.minGroupedPixels));
}

// Apply buffer — proportional (two zones) or flat (single distance)
var accumulatedTotalSelBuffer;

if (param.proportionalBufferArea.use === false) {
  accumulatedTotalSelBuffer = ee.Image(1)
    .cumulativeCost({ source: imageExport, maxDistance: param.bufferDistance })
    .lt(param.bufferDistance);
  accumulatedTotalSelBuffer = ee.Image(0).where(accumulatedTotalSelBuffer.eq(1), 1)
    .selfMask()
    .updateMask(region.rasterMask);
}

if (param.proportionalBufferArea.use) {
  // Large patches: full buffer distance
  var imageExport1 = imageExport.mask(connect.select('connected').gte(param.proportionalBufferArea.threshold)).selfMask();
  var accumulatedTotalSelBuffer1 = ee.Image(1)
    .cumulativeCost({ source: imageExport1, maxDistance: param.bufferDistance })
    .lt(param.bufferDistance);
  accumulatedTotalSelBuffer1 = ee.Image(0).where(accumulatedTotalSelBuffer1.eq(1), 1).selfMask();

  // Small patches: reduced buffer distance
  var imageExport2 = imageExport.mask(connect.select('connected').lt(param.proportionalBufferArea.threshold)).selfMask();
  var accumulatedTotalSelBuffer2 = ee.Image(1)
    .cumulativeCost({ source: imageExport2, maxDistance: param.proportionalBufferArea.lowerBuffer })
    .lt(param.proportionalBufferArea.lowerBuffer);
  accumulatedTotalSelBuffer2 = ee.Image(0).where(accumulatedTotalSelBuffer2.eq(1), 1).selfMask();

  accumulatedTotalSelBuffer = ee.Image(0)
    .where(accumulatedTotalSelBuffer1, 1)
    .where(accumulatedTotalSelBuffer2, 1)
    .updateMask(region.rasterMask)
    .selfMask();
}

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var filename = 'URBAN-REF-ACCUM-' + param.country + '-' + param.regionCode + '-' + param.version;

Export.image.toAsset({
  image: accumulatedTotalSelBuffer,
  description: filename,
  assetId: assets.outputMask + '/' + filename,
  scale: 30,
  pyramidingPolicy: { '.default': 'mode' },
  maxPixels: 1e13,
  region: region.vector.geometry().bounds()
});

if (param.exportDrive) {
  Export.image.toDrive({
    image: accumulatedTotalSelBuffer,
    description: 'URBAN-ACCUM-' + param.country + '-' + param.version,
    scale: 30,
    maxPixels: 1e13,
    folder: 'EXPORT-MAPBIOMAS',
    region: region.vector.geometry().bounds(),
    shardSize: 1024
  });
}

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

var viz = { min: 0, max: mapbiomasPalette.length - 1, palette: mapbiomasPalette };
var visMosaic = { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.2] };

// Region boundary
Map.addLayer(
  region.vector.style({ fillColor: '00000000', width: 2 }),
  {},
  'Region ' + param.regionCode, true
);

// Mosaic preview
param.previewYears.forEach(function(year) {
  var yearMosaic = mosaic.filter(ee.Filter.eq('year', year)).median().updateMask(region.rasterMask);
  Map.addLayer(yearMosaic, visMosaic, 'Mosaic ' + year, false);
});

// Reference source layers
var wsfEvoPalette = ['#1a9850','#66bd63','#a6d96a','#d9ef8b','#ffffbf','#fee08b','#fdae61','#f46d43','#d73027'];
var visParamMapGlc = {min: 0, max: 255, palette: ['FEFECC','FDFDC8','FCFCC4','FAFAC0','F9F9BC','F7F7B8','F6F6B4','F4F4B0','F2F2AC','F1F1A8','EFEFA4',
  'EEEEA1','ECEC9D','EBEB99','E9E995','E8E891','E6E68D','E5E589','E3E385','E2E281','E0E07D','DFDF7A','DDDD76','DBDB72','DADA6E','D8D86A','D5D564',
  'D4D460','D2D25C','D1D158','CFCF54','CDCD50','CCCC4D','CACA49','C9C945','C7C741','C6C63D','C4C439','C3C335','C1C131','C0C02D','BEBE29','BDBD26',
  'BBBB22','BABA1E','B8B81A','B6B616','B5B512','B3B30E','B2B20A','B0B006','609C60','5E9A5E','5C985C','5A965A','589458','569256','549054','528E52',
  '508C50','4E8A4E','4C884C','4A864A','488448','468246','448044','427E42','407C40','3E7A3E','3C783C','3A763A','387438','367236','347034','326E32',
  '316D31','2F6C2F','2C6A2C','296829','276627','246524','216321','1E611E','1B5E1B','175B17','145A14','115811','0E560E','0B540B','095309','065106',
  '033303','FFABFF','FFA5FF','FF9EFF','FF98FF','FF91FF','FF8AFF','FF83FF','FF7DFF','FF76FF','FF6FFF','FF68FF','FF62FF','FF5AFF','FF53FF','FF4CFF',
  'FF45FF','FF3EFF','FF38FF','FF31FF','FF2AFF','FF23FF','FF1CFF','FF16FF','FF0FFF','FF0000','000000','000000','000000','BFC0C0','BCBFC0','B8BEC2',
  'B4BCC3','B1BBC4','ADBAC5','A9B9C6','A6B8C7','A2B7C9','9EB6CA','9AB5CB','97B4CC','93B2CD','90B2CE','8DB0CF','89AFD0','85AED1','82ADD3','7EACD4',
  '7AABD5','77AAD6','73A9D7','70A8D8','6CA7D9','68A5DA','64A3DC','60A2DD','5CA0DE','589FDF','559EE0','519DE1','4E9CE2','4A9BE3','469AE4','4399E6',
  '3F98E7','3B97E8','3895E9','3494EA','3193EB','2E92EC','2A91ED','2690EE','238FF0','1F8EF1','1C8DF2','188CF3','148BF4','118AF5','0D88F6','0986F7',
  '9DC7C7','99C5C5','95C3C3','90C1C1','8CBFBF','87BDBD','83BBBB','7FB9B9','7AB7B7','76B5B5','72B3B3','6DB1B1','67AEAE','62ABAB','5EA9A9','5AA7A7',
  '55A5A5','51A3A3','4DA1A1','489F9F','449D9D','3F9B9B','3A9999','369797','327C7C','327A7B','31787A','317678','307477','2F7275','2F7074','2F6E73',
  '2C6A6F','2B696E','2B676D','2B656C','2A636A','296169','295F67','285D66','275B65','8C7BF0','8B77EF','8B74EF','8A71EE','8A6DEE','896AED','8967ED',
  '8864EC','8861EC','875DEB','875AEB','8657EA','8351E7','834EE7','824BE6','8248E6','8144E5','8141E5','803EE4','803BE4','7F38E3','7F34E3','7E31E2',
  '7D2EE1','C80000','000000','000000','000000','00F4F4','00E8E8','00DDDD','00D0D0','00C5C5','00B7B7','00ACAC','009F9F','009494','008888','00007D',
  'FFFFFF','FF7D00','000000','000032','010101']};

Map.addLayer(glcMap2019.updateMask(glcMap2019.gt(240).and(glcMap2019.lte(249))), visParamMapGlc, 'Ref9_Global_land_cover_and_land_use_2019', false);
Map.addLayer(hrslImage, { palette: palettesModule.colorbrewer.Reds[9] }, 'Ref8_Mapa_densidad_población_alta_resolución_CIESIN_Facebook', false);
Map.addLayer(wsfEvo.mosaic(), { min: 1985, max: 2015, palette: wsfEvoPalette }, 'Ref7_World Settlement Footprint Evolution 1985-2015', false);
Map.addLayer(wsf2019.mosaic(), { min: 255, max: 255 }, 'Ref6_World Settlement Footprint 2019', false);
Map.addLayer(wsf2015.mosaic(), { min: 255, max: 255 }, 'Ref5_World Settlement Footprint 2015', false);
Map.addLayer(esaLcMb, viz, 'Ref4_ESA_WorldCover_project_2020_Built_up', false);
Map.addLayer(esriLcMb, viz, 'Ref3_ESRI_Built_Area', false);
Map.addLayer(accumulated, viz, 'Ref2_accumulated_of_urban_Col2', false);
Map.addLayer(stables, viz, 'Ref1_stable_pixel_of_urban_Col2', false);

// Processing results
Map.addLayer(accumulatedTotal, {}, 'Accumulated Total (all refs)', false);
Map.addLayer(
  accumulatedTotalSel.updateMask(region.rasterMask),
  { min: 0, max: param.referenceAcc.length, palette: ['fff829','ffce45','ff920a','ff6e19','ff0000','b30000'] },
  'Accumulated Total (selected)', true
);

if (param.spatialFilter.use) {
  Map.addLayer(
    connect,
    { bands: ['connected'], min: 1, max: 100, palette: ['b90000','ff0000','ffbf10','f2ff1b','23ff47','10c9ff'] },
    'Connected pixels', false
  );
  print(connect.projection().nominalScale());
}

if (param.proportionalBufferArea.use === false) {
  Map.addLayer(accumulatedTotalSelBuffer, {}, 'Buffer (flat)', false);
}

if (param.proportionalBufferArea.use) {
  Map.addLayer(accumulatedTotalSelBuffer, {}, 'Buffer (proportional)', true);
}

// Auxiliary reference layers
Map.addLayer(ee.Image(assets.urbanCorine), { palette: 'D69AE7' }, 'Urban CORINE', false);
Map.addLayer(ee.FeatureCollection(assets.communities), { color: 'red' }, 'Communities', false);
Map.addLayer(ee.FeatureCollection(assets.municipalSeats), {}, 'Municipal Seats', false);
Map.addLayer(
  ee.FeatureCollection(assets.urbanRef).style({ color: 'black', fillColor: '00000000' }),
  {},
  'Urban Reference', false
);

// ==============================================================================
// HELPER FUNCTIONS
// ==============================================================================

/**
 * Generates the Region of Interest (ROI) vector and raster mask.
 */
function getRegion(regionPath, regionId) {
  var regionFeature = ee.FeatureCollection(regionPath)
    .filter(ee.Filter.eq('id_regionC', regionId));

  var setVersion = function(item) { return item.set('version', 1); };
  var regionMask = regionFeature
    .map(setVersion)
    .reduceToImage(['version'], ee.Reducer.first());

  return { vector: regionFeature, rasterMask: regionMask };
}

/**
 * Retrieves and merges image mosaics filtered by the region of interest.
 */
function getMosaic(regionObj) {
  var mosaicsCol = [
    'projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3-ct',
    'projects/mapbiomas-raisg/MOSAICOS/mosaics-6',
    'projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3',
    'projects/mapbiomas-raisg/MOSAICOS/col-amazonia-pathrow'
  ];

  var mosaicCollectionsList = mosaicsCol.map(function(path) {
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
