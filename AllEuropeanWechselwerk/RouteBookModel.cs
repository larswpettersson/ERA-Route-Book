using System.Text.Json;
using System.Text.Json.Serialization;

namespace AllEuropeanWechselwerk
{
    public record D2Value(string Row, string Property, string Label, string Value, string Source);

    public record RouteBookPoint(int No, string Uri, string Name, string Signature, double CumulativeKm, List<D2Value> Values);

    public record RouteBookSection(int No, string FromName, string ToName, double LegKm, List<D2Value> Values);

    // Status: "complete", "partial" or "missing" (RINF holds no value, the IM must supply it).
    public record D2Coverage(string Row, string Property, string Label, string Level, int Found, int Expected, string Status);

    public record RouteBookDocument(
        string From, string To, double DistanceKm, DateTime GeneratedUtc, string Source,
        List<RouteBookPoint> Points, List<RouteBookSection> Sections, List<D2Coverage> Coverage)
    {
        private static readonly JsonSerializerOptions JsonOptions = new()
        {
            WriteIndented = true,
            DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        };

        public string ToJson() => JsonSerializer.Serialize(this, JsonOptions);
    }
}
