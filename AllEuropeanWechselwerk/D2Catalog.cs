namespace AllEuropeanWechselwerk
{
    // Where in the RINF graph a D2 property is found.
    public enum D2Level { Point, Section, Element }

    public record D2Row(string Row, string Property, string Label, D2Level Level);

    // TSI OPE Appendix D2 (Reg. (EU) 2019/773 as amended by 2023/1693) mapped to ERA ontology properties.
    // Mapping based on docs/tsi-ope-d2.md of https://github.com/Matdata-eu/rinf-routebook (MIT License,
    // Copyright (c) Matdata), derived from the ERA ontology tag era:tsiOPEAppendixD2Index.
    // Level.Element rows (signals, platforms, tunnels, ...) are listed for the coverage report but are not
    // fetched yet. Rows 3.1.5, 3.1.6, 3.2.8 are blank in the regulation.
    public static class D2Catalog
    {
        public static readonly IReadOnlyList<D2Row> Rows = new List<D2Row>
        {
            new("1.1", "organisationCode", "IM organisation code", D2Level.Element),
            new("2.2.1.1", "lineNationalId", "Line identification", D2Level.Section),
            new("2.2.1.1", "trackId", "Track identification", D2Level.Section),
            new("2.2.1.1", "trackDirection", "Normal running direction", D2Level.Section),
            new("2.2.2", "opName", "Operational point name", D2Level.Point),
            new("2.2.2", "opType", "Operational point type", D2Level.Point),
            new("2.2.2", "uopid", "Unique OP ID", D2Level.Point),
            new("2.2.3", "signalType", "Signal type", D2Level.Element),
            new("2.3.5", "platformId", "Platform identification", D2Level.Element),
            new("2.3.6", "lengthOfPlatform", "Usable platform length", D2Level.Element),
            new("2.3.7", "platformHeight", "Platform height", D2Level.Element),
            new("3.1.1", "opStart", "Section start OP", D2Level.Section),
            new("3.1.2", "opEnd", "Section end OP", D2Level.Section),
            new("3.1.3", "linesideDistanceIndication", "Lineside distance indication", D2Level.Section),
            new("3.1.4", "maximumPermittedSpeed", "Maximum permitted speed", D2Level.Section),
            new("3.1.7", "gsmRVersion", "GSM-R version", D2Level.Section),
            new("3.1.7", "legacyRadioSystem", "Legacy radio system", D2Level.Section),
            new("3.2.1", "gradientProfile", "Gradient profile", D2Level.Section),
            new("3.2.3", "lengthOfSectionOfLine", "Length of section of line", D2Level.Section),
            new("3.2.3", "lengthOfTunnel", "Tunnel length", D2Level.Element),
            new("3.2.3", "tunnelIdentification", "Tunnel identification", D2Level.Element),
            new("3.2.3", "rollingStockFireCategory", "Fire category required", D2Level.Element),
            new("3.2.3", "hasEvacuationAndRescuePoints", "Evacuation and rescue points", D2Level.Element),
            new("3.2.3", "hasWalkway", "Walkways", D2Level.Element),
            new("3.2.4", "specialAreaType", "Special area type", D2Level.Element),
            new("3.2.5", "existenceOfIndustrialRisk", "Industrial risk", D2Level.Section),
            new("3.2.7", "etcsLevelType", "ETCS level", D2Level.Section),
            new("3.2.7", "etcsBaseline", "ETCS baseline", D2Level.Section),
            new("3.2.7", "operationalRegimeType", "Operational regime", D2Level.Section),
            new("3.3.1", "energySupplySystem", "Energy supply system", D2Level.Section),
            new("3.3.2", "maxTrainCurrent", "Maximum train current", D2Level.Section),
            new("3.3.7", "conditionalRegenerativeBrake", "Regenerative braking permission", D2Level.Section),
            new("3.3.7", "conditionsAppliedRegenerativeBraking", "Regenerative braking conditions", D2Level.Section),
            new("3.3.8", "maxCurrentStandstillPantograph", "Max current at standstill per pantograph", D2Level.Section),
            new("3.4.1", "etcsDegradedSituation", "ETCS level, degraded situation", D2Level.Section),
            new("3.4.1", "otherTrainProtection", "Other train protection, degraded situation", D2Level.Section),
            new("3.4.2", "switchProtectControlWarning", "Class B protection switch-over", D2Level.Section),
            new("3.4.2", "conditionsSwitchTrainProtectionSystems", "Class B switch-over conditions", D2Level.Section),
            new("3.4.3", "conditionsSwitchClassBSystems", "ETCS / Class B switch conditions", D2Level.Section),
            new("3.4.4", "switchRadioSystem", "Radio system switch-over", D2Level.Section),
            new("3.4.4", "instructionsSwitchRadioSystems", "Radio switch-over instructions", D2Level.Section),
            new("3.4.4", "radioNetworkId", "Radio network ID", D2Level.Section),
            new("3.4.5", "eddyCurrentBraking", "Eddy current brakes", D2Level.Section),
            new("3.4.5", "eddyCurrentBrakingConditionsDocument", "Eddy current brake conditions", D2Level.Section),
            new("3.4.6", "magneticBraking", "Magnetic brakes", D2Level.Section),
            new("3.4.6", "magneticBrakingConditionsDocument", "Magnetic brake conditions", D2Level.Section),
            new("3.4.7", "rbcID", "RBC ID", D2Level.Section),
            new("3.4.7", "rbcPhone", "RBC phone", D2Level.Section),
            new("3.4.8", "atoGradeAutomation", "ATO grade of automation", D2Level.Section),
            new("3.4.8", "atoSystemVersion", "ATO system version", D2Level.Section),
            new("3.4.9", "atoCommunicationSystem", "ATO communication system", D2Level.Section),
            new("3.4.10", "bigMetalMass", "Big metal mass", D2Level.Section),
            new("3.4.11", "trainIntegrityOnBoardRequired", "On-board train integrity required", D2Level.Section),
            new("3.5.1", "operatingLanguage", "Operating language", D2Level.Section),
        };

        public static readonly string EraNamespace = "http://data.europa.eu/949/";

        public static D2Row? FindByProperty(string property, D2Level level) =>
            Rows.FirstOrDefault(r => r.Level == level && r.Property.Equals(property, StringComparison.OrdinalIgnoreCase));

        public static IEnumerable<D2Row> AllByProperty(string property, D2Level level) =>
            Rows.Where(r => r.Level == level && r.Property.Equals(property, StringComparison.OrdinalIgnoreCase));
    }
}
