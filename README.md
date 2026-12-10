# 🇨🇴 MapBiomas Colombia – Urban Area

Developed by ***MapBiomas Colombia***.

## 📖 About

This repository contains the scripts to classify and filter urban areas (Class 24) across the Colombian territory as part of the **MapBiomas Colombia Collections 3 and 4** cross-cutting themes.

We highly recommend reading the [Algorithm Theoretical Basis Document (ATBD)](https://colombia.mapbiomas.org/descargas/documentos-descriptivos-del-metodo-atbd/). The fundamental information about the classification methodology is there.

## 📂 Collections and Codes

### Collection 3

```
collection-03/
├── STEP-01/
│   └── referenceAreas.js              # Reference area definition
├── STEP-02/
│   └── getSamples.js                  # Training sample generation
├── STEP-03/
│   ├── rf-classification.js           # Random Forest classification
│   └── vis-results.js                 # Results visualization
└── STEP-04/
    ├── joinFilter.js                  # Join filter
    ├── gapFillFilter.js               # Gap fill filter
    ├── temporalFilter.js              # Temporal filter
    ├── frequencyFilter1.js            # Frequency filter 1
    ├── frequencyFilter2.js            # Frequency filter 2
    ├── spatialFilter.js               # Spatial filter
    ├── getAreas.js                    # Area statistics export
    └── vis-filterResults.js           # Filter results visualization
```

### Collection 4

```
collection-04/
├── STEP-01/
│   └── referenceAreas.js              # Reference area definition
├── STEP-02/
│   └── getSamples.js                  # Training sample generation
├── STEP-03/
│   ├── rf-classification.js           # Random Forest classification
│   └── vis-results.js                 # Results visualization
└── STEP-04/
    ├── joinFilter.js                  # Join filter
    ├── gapFillFilter.js               # Gap fill filter
    ├── temporalFilter.js              # Temporal filter
    ├── frequencyFilter1.js            # Frequency filter 1
    ├── frequencyFilter2.js            # Frequency filter 2
    ├── spatialFilter.js               # Spatial filter
    ├── getAreas.js                    # Area statistics export
    └── vis-filterResults.js           # Filter results visualization
```

## 📬 Contact

**MapBiomas Colombia** | [mapbiomas.org](https://mapbiomas.org) | [colombia.mapbiomas.org](https://colombia.mapbiomas.org)

---

*Last update: December 2026*
