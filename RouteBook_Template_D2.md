# Route Book Template aligned to TSI OPE Appendix D2 and RINF

Sources:
- Row mapping: `docs/tsi-ope-d2.md` in https://github.com/Matdata-eu/rinf-routebook (ERA ontology property -> D2 row -> RINF index).
- D2 comes from Reg. (EU) 2019/773 as amended by 2023/1693. Rows 3.1.5, 3.1.6, 3.2.6 and 3.2.8 are blank in the regulation.
- The RU compiles the book. The IM supplies the data. Include only items relevant to the driving task.
- "RINF" = RINF index number(s). "ERA prop" = property in the ERA ontology.
- Mark each item's quality: `rinf` / `derived` / `approximate` / `missing` (as the reference repo does). Say explicitly when data is missing.

## 0. Document control
| Field | Value |
|---|---|
| Route book ID / version | |
| Railway undertaking | |
| Route (from - to, via) | |
| Valid from / to | |
| Language(s) / translations | |
| Dataset source (IM, graph ID, publication date, fetch time) | |
| Change log (permanent and temporary) | |

## 1. Infrastructure manager (D2 1.1)
| IM name | Organisation code (`era:organisationCode`, via `era:infrastructureManager` -> `era:roleOf`) | Border / IM change point |
|---|---|---|

## 2. Route and locations (D2 2.x)
### 2.1 Schematic overview (2.1, 2.1.1, 2.1.2)
Schematic of the route and of each operational point (`era:schematicOverviewOP`, `era:digitalSchematicOverview`). Start and end coordinates come from `geo:asWKT`.

### 2.2 Lines, tracks, operational points (2.2.1 - 2.2.3)
| Line ID (`era:lineId`) | Track ID (`era:trackId`) | Normal direction (`era:trackDirection`) | Siding ID (`era:sidingId`) | Km post (`era:kilometer`) | OP name / type / UOPID / primary location (`opName`, `opType`, `uopid`, `primaryLocationCode`) |
|---|---|---|---|---|---|

Signals (2.2.3, 2.3.3):
| Signal (`era:signalId`) | Type (`era:signalType`) | Orientation (`era:signalOrientation`) | Danger point distance (`era:relativeDistanceDangerPoint`) |
|---|---|---|---|

### 2.3 Operational points and platforms (2.3.1 - 2.3.8)
| OP name / type | Platform ID (2.3.5) | Usable length (2.3.6) | Height (2.3.7) | Curvature (2.3.8) |
|---|---|---|---|---|

## 3. Section of line (D2 3.x)
### 3.1 Speed and lineside information
| From OP (3.1.1 `opStart`) | To OP (3.1.2 `opEnd`) | Lineside distance indication (3.1.3) | Max permitted speed (3.1.4 `maximumPermittedSpeed`) | GSM-R version (3.1.7) | Legacy radio (3.1.7) |
|---|---|---|---|---|---|

### 3.2 Gradients, tunnels, special areas, ETCS
| Item | D2 row | ERA prop |
|---|---|---|
| Gradient profile | 3.2.1, 3.2.2 | `era:gradientProfile` |
| Section length | 3.2.3 | `era:lengthOfSectionOfLine` |
| Tunnel: ID, length | 3.2.3 | `era:tunnelIdentification`, `era:lengthOfTunnel` |
| Tunnel: evacuation/rescue points, walkways, fire category | 3.2.3 | `era:hasEvacuationAndRescuePoints`, `era:hasWalkway`, `era:rollingStockFireCategory` |
| Siding usable length | 3.2.3 | `era:lengthOfSiding` |
| Special areas | 3.2.3 - 3.2.6 | `era:specialAreaType` (no dataset publishes it; list as missing) |
| Industrial risk (dangerous to leave the train) | 3.2.5 | `era:existenceOfIndustrialRisk` |
| ETCS level, baseline, operational regime | 3.2.7 | `era:etcsLevelType`, `era:etcsBaseline`, `era:operationalRegimeType` |

### 3.3 Energy
| Item | D2 row | ERA prop |
|---|---|---|
| Energy supply system (voltage, frequency) | 3.3.1 | `era:energySupplySystem` |
| Max train current | 3.3.2 | `era:maxTrainCurrent` |
| Special areas (e.g. neutral sections, lowered pantograph) | 3.3.5, 3.3.6 | `era:specialAreaType` |
| Regenerative braking permission and conditions | 3.3.7 | `era:conditionalRegenerativeBrake`, `era:conditionsAppliedRegenerativeBraking` |
| Max current at standstill per pantograph | 3.3.8 | `era:maxCurrentStandstillPantograph` |
| Power consumption / contact line separation restrictions | 3.3.3, 3.3.4 | `era:documentRestrictionPowerConsumption`, `era:documentRestrictionPositionContactLineSeparation` |

### 3.4 Train protection, radio, braking, automation
| Item | D2 row | ERA prop |
|---|---|---|
| ETCS level in degraded situation; other train protection | 3.4.1 | `era:etcsDegradedSituation`, `era:otherTrainProtection` |
| Class B switch-over: existence and conditions | 3.4.2 | `era:switchProtectControlWarning`, `era:conditionsSwitchTrainProtectionSystems` |
| ETCS <-> Class B switch conditions | 3.4.3 | `era:conditionsSwitchClassBSystems` |
| Radio switch-over, instructions, radio network ID | 3.4.4 | `era:switchRadioSystem`, `era:instructionsSwitchRadioSystems`, `era:radioNetworkId` |
| Eddy current brake use and conditions document | 3.4.5 | `era:eddyCurrentBraking`, `era:eddyCurrentBrakingConditionsDocument` |
| Magnetic brake use and conditions document | 3.4.6 | `era:magneticBraking`, `era:magneticBrakingConditionsDocument` |
| RBC ID and phone | 3.4.7 | `era:rbcID`, `era:rbcPhone` |
| ATO grade, system version | 3.4.8 | `era:atoGradeAutomation`, `era:atoSystemVersion` |
| ATO communication system | 3.4.9 | `era:atoCommunicationSystem` |
| Big metal mass | 3.4.10 | `era:bigMetalMass` |
| On-board train integrity required | 3.4.11 | `era:trainIntegrityOnBoardRequired` |

### 3.5 Language
| Operating language (3.5.1 `era:operatingLanguage`) |
|---|

## 4. Emergency / other items not in a D2 row (RINF)
- Emergency plan and fire category: `era:hasEmergencyPlan`, `era:nationalRollingStockFireCategory`, `era:tunnelDocRef`
- GSM-R optional functions: `era:gsmROptionalFunctions`
- Servicing installations (e.g. `era:hasToiletDischarge`) on sidings that are part of an OP

## 5. Temporary changes
Temporary speed restrictions, works and closures, with source and validity.

## 6. Annexes
Line diagrams, referenced documents (`era:Document` -> `era:documentUrl`), glossary, SMS cross-reference.
