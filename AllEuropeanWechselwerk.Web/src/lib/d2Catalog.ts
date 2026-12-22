/** Where in the RINF graph a D2 property is found. */
export type D2Level = 'Point' | 'Section' | 'Element';

export interface D2Row {
  row: string;
  property: string;
  label: string;
  level: D2Level;
}

export const ERA_NAMESPACE = 'http://data.europa.eu/949/';

const r = (row: string, property: string, label: string, level: D2Level): D2Row => ({ row, property, label, level });

// TSI OPE Appendix D2 (Reg. (EU) 2019/773 as amended by 2023/1693) mapped to ERA ontology properties.
// Mapping based on docs/tsi-ope-d2.md of https://github.com/Matdata-eu/rinf-routebook (MIT License,
// Copyright (c) Matdata), derived from the ERA ontology tag era:tsiOPEAppendixD2Index.
// Element rows (signals, platforms, tunnels, ...) are listed for the coverage report but are not
// fetched yet. Rows 3.1.5, 3.1.6, 3.2.8 are blank in the regulation.
export const D2_ROWS: readonly D2Row[] = [
  r('1.1', 'organisationCode', 'IM organisation code', 'Element'),
  r('2.2.1.1', 'lineNationalId', 'Line identification', 'Section'),
  r('2.2.1.1', 'trackId', 'Track identification', 'Section'),
  r('2.2.1.1', 'trackDirection', 'Normal running direction', 'Section'),
  r('2.2.2', 'opName', 'Operational point name', 'Point'),
  r('2.2.2', 'opType', 'Operational point type', 'Point'),
  r('2.2.2', 'uopid', 'Unique OP ID', 'Point'),
  r('2.2.3', 'signalType', 'Signal type', 'Element'),
  r('2.3.5', 'platformId', 'Platform identification', 'Element'),
  r('2.3.6', 'lengthOfPlatform', 'Usable platform length', 'Element'),
  r('2.3.7', 'platformHeight', 'Platform height', 'Element'),
  r('3.1.1', 'opStart', 'Section start OP', 'Section'),
  r('3.1.2', 'opEnd', 'Section end OP', 'Section'),
  r('3.1.3', 'linesideDistanceIndication', 'Lineside distance indication', 'Section'),
  r('3.1.4', 'maximumPermittedSpeed', 'Maximum permitted speed', 'Section'),
  r('3.1.7', 'gsmRVersion', 'GSM-R version', 'Section'),
  r('3.1.7', 'legacyRadioSystem', 'Legacy radio system', 'Section'),
  r('3.2.1', 'gradientProfile', 'Gradient profile', 'Section'),
  r('3.2.3', 'lengthOfSectionOfLine', 'Length of section of line', 'Section'),
  r('3.2.3', 'lengthOfTunnel', 'Tunnel length', 'Element'),
  r('3.2.3', 'tunnelIdentification', 'Tunnel identification', 'Element'),
  r('3.2.3', 'rollingStockFireCategory', 'Fire category required', 'Element'),
  r('3.2.3', 'hasEvacuationAndRescuePoints', 'Evacuation and rescue points', 'Element'),
  r('3.2.3', 'hasWalkway', 'Walkways', 'Element'),
  r('3.2.4', 'specialAreaType', 'Special area type', 'Element'),
  r('3.2.5', 'existenceOfIndustrialRisk', 'Industrial risk', 'Section'),
  r('3.2.7', 'etcsLevelType', 'ETCS level', 'Section'),
  r('3.2.7', 'etcsBaseline', 'ETCS baseline', 'Section'),
  r('3.2.7', 'operationalRegimeType', 'Operational regime', 'Section'),
  r('3.3.1', 'energySupplySystem', 'Energy supply system', 'Section'),
  r('3.3.2', 'maxTrainCurrent', 'Maximum train current', 'Section'),
  r('3.3.7', 'conditionalRegenerativeBrake', 'Regenerative braking permission', 'Section'),
  r('3.3.7', 'conditionsAppliedRegenerativeBraking', 'Regenerative braking conditions', 'Section'),
  r('3.3.8', 'maxCurrentStandstillPantograph', 'Max current at standstill per pantograph', 'Section'),
  r('3.4.1', 'etcsDegradedSituation', 'ETCS level, degraded situation', 'Section'),
  r('3.4.1', 'otherTrainProtection', 'Other train protection, degraded situation', 'Section'),
  r('3.4.2', 'switchProtectControlWarning', 'Class B protection switch-over', 'Section'),
  r('3.4.2', 'conditionsSwitchTrainProtectionSystems', 'Class B switch-over conditions', 'Section'),
  r('3.4.3', 'conditionsSwitchClassBSystems', 'ETCS / Class B switch conditions', 'Section'),
  r('3.4.4', 'switchRadioSystem', 'Radio system switch-over', 'Section'),
  r('3.4.4', 'instructionsSwitchRadioSystems', 'Radio switch-over instructions', 'Section'),
  r('3.4.4', 'radioNetworkId', 'Radio network ID', 'Section'),
  r('3.4.5', 'eddyCurrentBraking', 'Eddy current brakes', 'Section'),
  r('3.4.5', 'eddyCurrentBrakingConditionsDocument', 'Eddy current brake conditions', 'Section'),
  r('3.4.6', 'magneticBraking', 'Magnetic brakes', 'Section'),
  r('3.4.6', 'magneticBrakingConditionsDocument', 'Magnetic brake conditions', 'Section'),
  r('3.4.7', 'rbcID', 'RBC ID', 'Section'),
  r('3.4.7', 'rbcPhone', 'RBC phone', 'Section'),
  r('3.4.8', 'atoGradeAutomation', 'ATO grade of automation', 'Section'),
  r('3.4.8', 'atoSystemVersion', 'ATO system version', 'Section'),
  r('3.4.9', 'atoCommunicationSystem', 'ATO communication system', 'Section'),
  r('3.4.10', 'bigMetalMass', 'Big metal mass', 'Section'),
  r('3.4.11', 'trainIntegrityOnBoardRequired', 'On-board train integrity required', 'Section'),
  r('3.5.1', 'operatingLanguage', 'Operating language', 'Section'),
];

export const d2RowsByProperty = (property: string, level: D2Level) =>
  D2_ROWS.filter((row) => row.level === level && row.property.toLowerCase() === property.toLowerCase());
