using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Authentication;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace AllEuropeanWechselwerk
{
    /// <summary>A named place (station/stop) that may consist of several operational points in the graph.</summary>
    public class Destination
    {
        public string Name { get; init; } = "";
        public string Country { get; init; } = "";
        public List<string> Uris { get; init; } = new();
        public string Display => $"{Name} ({Country})";
        public override string ToString() => Display;
    }

    public record PathStep(string Uri, double CumulativeKm);

    public record RouteResult(double DistanceKm, List<PathStep> Steps)
    {
        public int PointCount => Steps.Count;
    }

    /// <summary>An operational point along a route, with name and (when ERA has one) coordinates.</summary>
    /// <summary>One row of the route timeline: point, track used and cumulative distance.</summary>
    public record TrackEntry(string Uri, string Name, string Signature, string Track, string Km, string Line)
    {
        public string Tip => string.IsNullOrEmpty(Signature) ? Name : $"{Signature}  {Name}";
    }

    public record PointProperty(string Property, string Value, string RawProperty, string RawValue);

    public record PathPoint(string Uri, string Name, double? Lat, double? Lon, double LegKm, double CumulativeKm, string Country = "");

    /// <summary>An operational point with ERA coordinates that is not necessarily part of the computed section chain.</summary>
    public record NearbyPoint(string Uri, string Name, double Lat, double Lon);

    /// <summary>
    /// Queries the ERA Knowledge Graph (RINF) over SPARQL, caches the result as JSON files inside the repo,
    /// and computes the shortest rail path with Dijkstra over SectionOfLine edges.
    /// </summary>
    public class EraGraphClient
    {
        // Override with the ERA_SPARQL_ENDPOINT environment variable (e.g. a local GraphDB repository).
        public static readonly string Endpoint =
            Environment.GetEnvironmentVariable("ERA_SPARQL_ENDPOINT") ?? "https://rinf.data.era.europa.eu/api/v1/sparql/rinf";
        // Optional explicit proxy (e.g. a corporate proxy that needs Windows credentials).
        private static readonly string? ProxyAddress = Environment.GetEnvironmentVariable("ERA_PROXY");
        private const string Prefixes = "PREFIX era: <http://data.europa.eu/949/> ";
        private const string UriPrefix = "http://data.europa.eu/949/operationalPoint/";
        private const int PageSize = 2000;

        public event Action<string>? Log;
        // Overall progress in [0,1].
        public event Action<double>? ProgressChanged;

        private record DestinationDto(
            [property: JsonPropertyName("n")] string Name,
            [property: JsonPropertyName("u")] List<string> Uris);

        private record SectionDto(
            [property: JsonPropertyName("a")] string A,
            [property: JsonPropertyName("b")] string B,
            [property: JsonPropertyName("km")] double Km);

        public string DataDirectory { get; } = FindDataDirectory();
        private string DestinationsFile => Path.Combine(DataDirectory, "operationalpoints-all.json");
        private string SectionsFile => Path.Combine(DataDirectory, "sections.json");
        private string BorderFile => Path.Combine(DataDirectory, "borderpoints.json");

        private HttpClient? _http;
        private Dictionary<string, List<(string To, double Km)>>? _graph;

        // Only country codes and counts stay in memory; a country's destinations are read from JSON on demand.
        public SortedDictionary<string, int> CountryCounts { get; private set; } = new();

        // The project folder (where the .csproj lives) so the cache files sit inside the repo.
        private static string FindDataDirectory()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && dir.GetFiles("*.csproj").Length == 0) dir = dir.Parent;
            return Path.Combine(dir?.FullName ?? AppContext.BaseDirectory, "Data");
        }

        public bool HasCache => File.Exists(DestinationsFile) && File.Exists(SectionsFile);

        // ---------- Loading (JSON cache first, otherwise ERA Knowledge Graph) ----------

        public async Task LoadAsync(bool forceRefresh, CancellationToken ct)
        {
            if (!forceRefresh && !HasCache && !File.Exists(SectionsFile)) MigrateLegacyTextCache();

            if (!forceRefresh && File.Exists(SectionsFile) && !File.Exists(DestinationsFile))
                await RefetchAllOperationalPointsAsync(ct);

            if (!forceRefresh && HasCache)
            {
                var sw = Stopwatch.StartNew();
                Log?.Invoke($"Loading cached JSON from {DataDirectory}...");
                await Task.Run(LoadFromCache, ct);
                if (File.Exists(BorderFile))
                {
                    var borders = JsonSerializer.Deserialize<List<BorderDto>>(File.ReadAllText(BorderFile)) ?? new();
                    AddBorderLinks(borders.Select(b => (Expand(b.Op), b.Ref)).ToList());
                }
                else
                {
                    Log?.Invoke("No border point cache found; fetching border points from ERA...");
                    await FetchBorderPointsAsync(ct);
                }
                ProgressChanged?.Invoke(1);
                Log?.Invoke($"Loaded {CountryCounts.Count} countries ({CountryCounts.Values.Sum()} destinations) and " +
                            $"{_graph!.Count} graph nodes from cache in {sw.Elapsed.TotalSeconds:F1}s.");
                return;
            }

            await FetchFromEraAsync(ct);
        }

        private record BorderDto(
            [property: JsonPropertyName("op")] string Op,
            [property: JsonPropertyName("ref")] string Ref);

        // Border points of neighbouring countries often have separate operational points but share a
        // reference border point (EU code). Link those at zero distance so routes can cross borders.
        private async Task FetchBorderPointsAsync(CancellationToken ct)
        {
            await EnsureConnectedAsync(ct);
            const string pattern = "?op era:referenceBorderPoint ?r .";
            int count = await CountAsync(pattern, ct);
            var rows = await QueryPagedAsync("Border points", "DISTINCT ?op ?r", pattern, "?op ?r", count, 0, 1, ct);
            var borders = rows.Select(r => (r["op"], r["r"][(r["r"].LastIndexOf('/') + 1)..])).Distinct().ToList();
            Directory.CreateDirectory(DataDirectory);
            File.WriteAllText(BorderFile, JsonSerializer.Serialize(borders.Select(b => new BorderDto(Shorten(b.Item1), b.Item2))));
            AddBorderLinks(borders);
        }

        private void AddBorderLinks(List<(string Op, string Ref)> borders)
        {
            var groups = new Dictionary<string, HashSet<string>>();
            void Join(string code, string uri)
            {
                if (!groups.TryGetValue(code, out var set)) groups[code] = set = new();
                set.Add(uri);
            }
            foreach (var (op, r) in borders) Join(r, op);
            // Operational points identified by an EU border code in their own URI.
            foreach (var uri in _graph!.Keys.ToList())
            {
                var last = uri[(uri.LastIndexOf('/') + 1)..];
                if (last.Length == 7 && last.StartsWith("EU") && last[2..].All(char.IsDigit)) Join(last, uri);
            }

            int links = 0;
            foreach (var set in groups.Values.Where(s => s.Count > 1))
            {
                var first = set.First();
                foreach (var other in set.Skip(1))
                {
                    AddEdge(first, other, 0);
                    AddEdge(other, first, 0);
                    links++;
                }
            }
            Log?.Invoke($"Linked {links} border-point pairs across {groups.Count(g => g.Value.Count > 1)} shared border points.");

            void AddEdge(string a, string b, double km)
            {
                if (!_graph!.TryGetValue(a, out var list)) _graph[a] = list = new();
                list.Add((b, km));
            }
        }

        private async Task FetchFromEraAsync(CancellationToken ct)
        {
            Log?.Invoke($"Endpoint: {Endpoint}");
            await EnsureConnectedAsync(ct);

            const string opPattern =
                "?op a era:OperationalPoint ; era:opName ?name ; era:inCountry ?country .";
            const string secPattern =
                "?s a era:SectionOfLine ; era:opStart ?a ; era:opEnd ?b ; era:lengthOfSectionOfLine ?len .";

            int opCount = await CountAsync(opPattern, ct);
            int secCount = await CountAsync(secPattern, ct);
            Log?.Invoke($"Expecting {opCount} destination rows and {secCount} sections of line.");

            double split = (double)opCount / Math.Max(1, opCount + secCount);
            var opRows = await QueryPagedAsync("Destinations", "?op ?name ?country", opPattern, "?op ?name ?country",
                opCount, 0, split, ct);
            var secRows = await QueryPagedAsync("Sections of line", "?s ?a ?b ?len", secPattern, "?s",
                secCount, split, 1, ct);

            var byCountry = GroupDestinations(opRows);

            var sections = new List<SectionDto>();
            foreach (var r in secRows)
                if (double.TryParse(r["len"], NumberStyles.Float, CultureInfo.InvariantCulture, out var km) && km >= 0)
                    sections.Add(new SectionDto(r["a"], r["b"], km));

            SaveToCache(byCountry, sections);
            BuildModel(byCountry, sections);
            await FetchBorderPointsAsync(ct);
            Log?.Invoke($"Built {CountryCounts.Count} countries and {_graph!.Count} graph nodes.");
        }

        private static SortedDictionary<string, Dictionary<string, List<string>>> GroupDestinations(List<Dictionary<string, string>> opRows)
        {
            var byCountry = new SortedDictionary<string, Dictionary<string, List<string>>>();
            foreach (var r in opRows)
            {
                var country = r["country"][(r["country"].LastIndexOf('/') + 1)..];
                var name = Clean(r["name"]);
                if (!byCountry.TryGetValue(country, out var names)) byCountry[country] = names = new();
                if (!names.TryGetValue(name, out var uris)) names[name] = uris = new();
                var uri = r["op"];
                if (!uris.Contains(uri)) uris.Add(uri);
            }
            return byCountry;
        }

        // Earlier caches held only passenger-type points; this refetches all operational points and keeps the sections cache.
        private async Task RefetchAllOperationalPointsAsync(CancellationToken ct)
        {
            Log?.Invoke("Operational point cache is missing or was filtered; fetching ALL operational points from ERA...");
            await EnsureConnectedAsync(ct);
            const string opPattern = "?op a era:OperationalPoint ; era:opName ?name ; era:inCountry ?country .";
            int opCount = await CountAsync(opPattern, ct);
            var rows = await QueryPagedAsync("Operational points", "?op ?name ?country", opPattern, "?op ?name ?country", opCount, 0, 1, ct);
            var byCountry = GroupDestinations(rows);
            Directory.CreateDirectory(DataDirectory);
            File.WriteAllText(DestinationsFile, JsonSerializer.Serialize(byCountry.ToDictionary(
                c => c.Key,
                c => c.Value.OrderBy(n => n.Key, StringComparer.CurrentCultureIgnoreCase)
                            .Select(n => new DestinationDto(n.Key, n.Value.Select(Shorten).ToList())).ToList())));
            Log?.Invoke($"Saved {Path.GetFileName(DestinationsFile)}.");
        }

        private static string Clean(string s) => string.Join(' ', s.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

        private static string Shorten(string uri) => uri.StartsWith(UriPrefix) ? uri[UriPrefix.Length..] : uri;
        private static string Expand(string id) => id.Contains("://") ? id : UriPrefix + id;

        private void BuildModel(SortedDictionary<string, Dictionary<string, List<string>>> byCountry, List<SectionDto> sections)
        {
            CountryCounts = new SortedDictionary<string, int>(byCountry.ToDictionary(k => k.Key, k => k.Value.Count));
            _graph = BuildGraph(sections);
        }

        private static Dictionary<string, List<(string, double)>> BuildGraph(List<SectionDto> sections)
        {
            var graph = new Dictionary<string, List<(string, double)>>();
            void Add(string from, string to, double km)
            {
                if (!graph.TryGetValue(from, out var list)) graph[from] = list = new();
                list.Add((to, km));
            }
            foreach (var s in sections) { Add(s.A, s.B, s.Km); Add(s.B, s.A, s.Km); }
            return graph;
        }

        // ---------- Local JSON cache ----------

        private void SaveToCache(SortedDictionary<string, Dictionary<string, List<string>>> byCountry, List<SectionDto> sections)
        {
            Directory.CreateDirectory(DataDirectory);
            var dests = byCountry.ToDictionary(
                c => c.Key,
                c => c.Value.OrderBy(n => n.Key, StringComparer.CurrentCultureIgnoreCase)
                            .Select(n => new DestinationDto(n.Key, n.Value.Select(Shorten).ToList())).ToList());
            File.WriteAllText(DestinationsFile, JsonSerializer.Serialize(dests));
            File.WriteAllText(SectionsFile, JsonSerializer.Serialize(
                sections.Select(s => new SectionDto(Shorten(s.A), Shorten(s.B), s.Km))));
            Log?.Invoke($"Saved {Path.GetFileName(DestinationsFile)} and {Path.GetFileName(SectionsFile)} to {DataDirectory}.");
        }

        private void LoadFromCache()
        {
            using (var doc = JsonDocument.Parse(File.ReadAllBytes(DestinationsFile)))
            {
                CountryCounts = new SortedDictionary<string, int>(
                    doc.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetArrayLength()));
            }
            var sections = JsonSerializer.Deserialize<List<SectionDto>>(File.ReadAllBytes(SectionsFile)) ?? new();
            _graph = BuildGraph(sections.Select(s => new SectionDto(Expand(s.A), Expand(s.B), s.Km)).ToList());
        }

        // Reads one country's destinations from the JSON file; nothing is kept afterwards.
        public List<Destination> ReadCountry(string country)
        {
            using var doc = JsonDocument.Parse(File.ReadAllBytes(DestinationsFile));
            if (!doc.RootElement.TryGetProperty(country, out var arr)) return new();
            return arr.Deserialize<List<DestinationDto>>()!
                .Select(d => new Destination { Name = d.Name, Country = country, Uris = d.Uris.Select(Expand).ToList() })
                .ToList();
        }

        // One-time conversion of the earlier tab-separated cache files so the ERA data need not be fetched again.
        private void MigrateLegacyTextCache()
        {
            var oldDests = Path.Combine(DataDirectory, "destinations.txt");
            var oldSecs = Path.Combine(DataDirectory, "sections.txt");
            if (!File.Exists(oldDests) || !File.Exists(oldSecs)) return;

            Log?.Invoke("Converting legacy text cache to JSON...");
            var byCountry = new SortedDictionary<string, Dictionary<string, List<string>>>();
            foreach (var line in File.ReadLines(oldDests))
            {
                var p = line.Split('\t');
                if (p.Length != 3) continue;
                if (!byCountry.TryGetValue(p[2], out var names)) byCountry[p[2]] = names = new();
                if (!names.TryGetValue(p[1], out var uris)) names[p[1]] = uris = new();
                if (!uris.Contains(p[0])) uris.Add(p[0]);
            }
            var sections = new List<SectionDto>();
            foreach (var line in File.ReadLines(oldSecs))
            {
                var p = line.Split('\t');
                if (p.Length == 3 && double.TryParse(p[2], NumberStyles.Float, CultureInfo.InvariantCulture, out var km))
                    sections.Add(new SectionDto(p[0], p[1], km));
            }
            SaveToCache(byCountry, sections);
            File.Delete(oldDests);
            File.Delete(oldSecs);
        }

        // ---------- Routing ----------

        public RouteResult? FindShortestRoute(Destination from, Destination to)
        {
            if (_graph == null) throw new InvalidOperationException("Data has not been loaded yet.");
            var targets = to.Uris.ToHashSet();
            Log?.Invoke($"Computing shortest path {from.Display} -> {to.Display} " +
                        $"({from.Uris.Count} start point(s), {targets.Count} end point(s))...");

            var dist = new Dictionary<string, double>();
            var prev = new Dictionary<string, string>();
            var queue = new PriorityQueue<string, double>();
            foreach (var s in from.Uris) { dist[s] = 0; queue.Enqueue(s, 0); }

            while (queue.TryDequeue(out var u, out var d))
            {
                if (d > dist[u]) continue;
                if (targets.Contains(u))
                {
                    var steps = new List<PathStep>();
                    for (var cur = u; ; cur = prev[cur])
                    {
                        steps.Add(new PathStep(cur, dist[cur]));
                        if (!prev.ContainsKey(cur)) break;
                    }
                    steps.Reverse();
                    return new RouteResult(d, steps);
                }
                if (!_graph.TryGetValue(u, out var edges)) continue;
                foreach (var (next, km) in edges)
                {
                    var nd = d + km;
                    if (!dist.TryGetValue(next, out var old) || nd < old)
                    {
                        dist[next] = nd;
                        prev[next] = u;
                        queue.Enqueue(next, nd);
                    }
                }
            }
            return null;
        }

        // Looks up names and coordinates of the route's operational points so each leg can be listed and drawn.
        public async Task<List<PathPoint>> ResolvePathAsync(RouteResult route, CancellationToken ct)
        {
            await EnsureConnectedAsync(ct);
            var info = new Dictionary<string, (string Name, double? Lat, double? Lon, string Country)>();
            foreach (var chunk in route.Steps.Select(s => s.Uri).Distinct().Chunk(150))
            {
                var values = string.Join(' ', chunk.Select(u => $"<{u}>"));
                var rows = await QueryAsync(
                    "PREFIX gsp: <http://www.opengis.net/ont/geosparql#> " +
                    "SELECT ?op (SAMPLE(?n) AS ?name) (SAMPLE(?w) AS ?wkt) (SAMPLE(?c) AS ?country) WHERE { VALUES ?op { " + values + " } " +
                    "OPTIONAL { ?op era:opName ?n } OPTIONAL { ?op gsp:hasGeometry/gsp:asWKT ?w } OPTIONAL { ?op era:inCountry ?c } } GROUP BY ?op", ct);
                foreach (var r in rows)
                {
                    double? lat = null, lon = null;
                    // WKT is "POINT(lon lat)".
                    if (r.TryGetValue("wkt", out var wkt) && wkt.StartsWith("POINT", StringComparison.OrdinalIgnoreCase))
                    {
                        var parts = wkt[(wkt.IndexOf('(') + 1)..].TrimEnd(')').Split(' ', StringSplitOptions.RemoveEmptyEntries);
                        if (parts.Length >= 2 &&
                            double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var x) &&
                            double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var y))
                        { lon = x; lat = y; }
                    }
                    info[r["op"]] = (r.TryGetValue("name", out var n) ? Clean(n) : "", lat, lon, r.TryGetValue("country", out var c) ? c : "");
                }
            }

            var result = new List<PathPoint>();
            double prevKm = 0;
            foreach (var s in route.Steps)
            {
                info.TryGetValue(s.Uri, out var i);
                result.Add(new PathPoint(s.Uri, string.IsNullOrEmpty(i.Name) ? s.Uri[(s.Uri.LastIndexOf('/') + 1)..] : i.Name,
                    i.Lat, i.Lon, s.CumulativeKm - prevKm, s.CumulativeKm, i.Country ?? ""));
                prevKm = s.CumulativeKm;
            }
            return result;
        }

        // All operational points with coordinates in the given countries (country URIs), cached per country. The map uses
        // them to show points that the drawn track passes but that are not part of the computed ERA section chain.
        public async Task<List<NearbyPoint>> GetCoordinatePointsAsync(IEnumerable<string> countryUris, CancellationToken ct)
        {
            var result = new List<NearbyPoint>();
            foreach (var country in countryUris.Where(c => c.Length > 0).Distinct())
            {
                var file = Path.Combine(DataDirectory, $"op-coords-{country[(country.LastIndexOf('/') + 1)..]}.json");
                List<string[]>? cached = null;
                if (File.Exists(file))
                    try { cached = JsonSerializer.Deserialize<List<string[]>>(File.ReadAllText(file)); } catch { }
                if (cached == null)
                {
                    await EnsureConnectedAsync(ct);
                    Log?.Invoke($"Fetching coordinates of all operational points in {country[(country.LastIndexOf('/') + 1)..]} (cached afterwards)...");
                    var pattern = $"?op a era:OperationalPoint ; era:opName ?name ; era:inCountry <{country}> ; " +
                                  "<http://www.opengis.net/ont/geosparql#hasGeometry>/<http://www.opengis.net/ont/geosparql#asWKT> ?wkt .";
                    int count = await CountAsync(pattern, ct);
                    var rows = await QueryPagedAsync("Point coordinates", "?op ?name ?wkt", pattern, "?op ?name ?wkt", count, 0, 1, ct);
                    cached = new List<string[]>();
                    foreach (var r in rows)
                    {
                        var wkt = r["wkt"];
                        if (!wkt.StartsWith("POINT", StringComparison.OrdinalIgnoreCase)) continue;
                        var parts = wkt[(wkt.IndexOf('(') + 1)..].TrimEnd(')').Split(' ', StringSplitOptions.RemoveEmptyEntries);
                        if (parts.Length >= 2) cached.Add(new[] { r["op"], Clean(r["name"]), parts[1], parts[0] });
                    }
                    Directory.CreateDirectory(DataDirectory);
                    File.WriteAllText(file, JsonSerializer.Serialize(cached));
                }
                foreach (var c in cached)
                    if (c.Length == 4 &&
                        double.TryParse(c[2], NumberStyles.Float, CultureInfo.InvariantCulture, out var lat) &&
                        double.TryParse(c[3], NumberStyles.Float, CultureInfo.InvariantCulture, out var lon))
                        result.Add(new NearbyPoint(c[0], c[1], lat, lon));
            }
            return result;
        }

        // Describes, per operational point on the route, which running track the train uses. ERA records tracks
        // per section of line (with an N/O/B running direction) and per operational point (running tracks and
        // sidings). The through track is the one present in both the arriving and the departing section;
        // sidings are never part of the route and are only counted.
        public async Task<List<TrackEntry>> DescribeTracksAsync(List<PathPoint> path, CancellationToken ct)
        {
            await EnsureConnectedAsync(ct);
            const string label = "<http://www.w3.org/2000/01/rdf-schema#label>";
            var running = new Dictionary<string, SortedSet<string>>();
            var sidings = new Dictionary<string, int>();
            var signatures = new Dictionary<string, string>();
            foreach (var chunk in path.Select(p => p.Uri).Distinct().Chunk(150))
            {
                var values = string.Join(' ', chunk.Select(u => $"<{u}>"));
                foreach (var r in await QueryAsync(
                    "SELECT DISTINCT ?op ?id WHERE { VALUES ?op { " + values + " } ?op era:hasPart ?t . ?t a era:RunningTrack . " +
                    "OPTIONAL { ?t era:trackId ?i } OPTIONAL { ?t " + label + " ?l } BIND(COALESCE(?i, ?l) AS ?id) }", ct))
                {
                    if (!r.TryGetValue("id", out var id) || id.Length == 0) continue;
                    if (!running.TryGetValue(r["op"], out var set)) running[r["op"]] = set = new();
                    set.Add(Clean(id));
                }
                foreach (var r in await QueryAsync(
                    "SELECT ?op (SAMPLE(?u) AS ?sig) WHERE { VALUES ?op { " + values + " } ?op era:uopid ?u } GROUP BY ?op", ct))
                    signatures[r["op"]] = r.GetValueOrDefault("sig") ?? "";
                foreach (var r in await QueryAsync(
                    "SELECT ?op (COUNT(DISTINCT ?t) AS ?n) WHERE { VALUES ?op { " + values + " } ?op era:hasPart ?t . ?t a era:Siding } GROUP BY ?op", ct))
                    sidings[r["op"]] = int.TryParse(r["n"], out var n) ? n : 0;
            }

            // Tracks of each leg; the section may be stored in either direction.
            var legs = new Dictionary<(string, string), Dictionary<string, string>>();
            var pairs = new List<(string A, string B)>();
            for (int i = 1; i < path.Count; i++)
                if (path[i - 1].Uri != path[i].Uri) pairs.Add((path[i - 1].Uri, path[i].Uri));
            foreach (var chunk in pairs.Distinct().Chunk(60))
            {
                var values = string.Join(' ', chunk.SelectMany(p => new[] { $"(<{p.A}> <{p.B}>)", $"(<{p.B}> <{p.A}>)" }));
                foreach (var r in await QueryAsync(
                    "SELECT DISTINCT ?a ?b ?id ?d WHERE { VALUES (?a ?b) { " + values + " } ?s a era:SectionOfLine ; era:opStart ?a ; era:opEnd ?b ; era:hasPart ?t . " +
                    "OPTIONAL { ?t era:trackId ?i } OPTIONAL { ?t " + label + " ?l } BIND(COALESCE(?i, ?l) AS ?id) " +
                    "OPTIONAL { ?t era:trackDirection ?d } }", ct))
                {
                    if (!r.TryGetValue("id", out var id) || id.Length == 0) continue;
                    var key = string.CompareOrdinal(r["a"], r["b"]) < 0 ? (r["a"], r["b"]) : (r["b"], r["a"]);
                    if (!legs.TryGetValue(key, out var d)) legs[key] = d = new();
                    var dir = r.TryGetValue("d", out var dv) && dv.Length > 0 ? dv[(dv.LastIndexOf('/') + 1)..] : "30";
                    d[Clean(id)] = dir switch { "10" => "N", "20" => "O", _ => "B" };
                }
            }

            Dictionary<string, string>? Leg(int i, int j) =>
                i < 0 || j >= path.Count ? null
                : legs.GetValueOrDefault(string.CompareOrdinal(path[i].Uri, path[j].Uri) < 0 ? (path[i].Uri, path[j].Uri) : (path[j].Uri, path[i].Uri));

            static string Fmt(IEnumerable<KeyValuePair<string, string>> t) =>
                string.Join(", ", t.OrderBy(x => x.Key).Select(x => x.Value == "B" ? x.Key : $"{x.Key} ({x.Value})"));

            var lines = new List<TrackEntry>();
            for (int i = 0; i < path.Count; i++)
            {
                var inLeg = Leg(i - 1, i);
                var outLeg = Leg(i, i + 1);
                string used;
                if (inLeg != null && outLeg != null)
                {
                    var both = inLeg.Keys.Intersect(outLeg.Keys).ToList();
                    used = both.Count > 0
                        ? "track " + string.Join(", ", both.Order())
                        : $"arrives on {Fmt(inLeg)}; leaves on {Fmt(outLeg)}";
                }
                else if (outLeg != null) used = "departs on " + Fmt(outLeg);
                else if (inLeg != null) used = "arrives on " + Fmt(inLeg);
                else used = "no track data on the adjacent sections";

                var rt = running.TryGetValue(path[i].Uri, out var set) && set.Count > 0 ? string.Join(", ", set) : "none registered";
                sidings.TryGetValue(path[i].Uri, out var sd);
                lines.Add(new TrackEntry(path[i].Uri, path[i].Name, signatures.GetValueOrDefault(path[i].Uri) ?? "", used, $"{path[i].CumulativeKm:F1} km",
                    $"  {i + 1,3}. {path[i].Name}: {used}  [running tracks at point: {rt}; sidings: {sd}]"));
            }
            return lines;
        }

        // All triples of one operational point; object URIs are shown by their label when ERA has one.
        public async Task<List<PointProperty>> GetPointDetailsAsync(string uri, CancellationToken ct)
        {
            await EnsureConnectedAsync(ct);
            var rows = await QueryAsync(
                "PREFIX skos: <http://www.w3.org/2004/02/skos/core#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> " +
                $"SELECT ?p ?o (SAMPLE(?l) AS ?lab) WHERE {{ <{uri}> ?p ?o . OPTIONAL {{ ?o skos:prefLabel ?l FILTER(lang(?l) IN (\"en\", \"\")) }} " +
                "OPTIONAL { ?o rdfs:label ?l } } GROUP BY ?p ?o", ct);
            return rows.Select(r =>
            {
                var o = r["o"];
                var value = r.TryGetValue("lab", out var lab) && lab.Length > 0 ? Clean(lab)
                    : o.Contains("://") ? o[(o.LastIndexOf('/') + 1)..] : Clean(o);
                return new PointProperty(LocalName(r["p"]), value, r["p"], o);
            }).OrderBy(p => p.Property).ThenBy(p => p.Value).ToList();
        }

        // D2 properties of the sections between consecutive route points. They sit on the section itself, on
        // its tracks, or on the contact line system / ETCS node of a track.
        public async Task<List<(string From, string To, PointProperty Property)>> GetSectionD2PropertiesAsync(
            List<PathPoint> path, IEnumerable<string> eraProperties, CancellationToken ct)
        {
            await EnsureConnectedAsync(ct);
            var props = string.Join(' ', eraProperties.Distinct().Select(p => $"<{D2Catalog.EraNamespace}{p}>"));
            var pairs = new List<(string A, string B)>();
            for (int i = 1; i < path.Count; i++)
                if (path[i - 1].Uri != path[i].Uri) pairs.Add((path[i - 1].Uri, path[i].Uri));

            var result = new List<(string, string, PointProperty)>();
            foreach (var chunk in pairs.Distinct().Chunk(40))
            {
                var values = string.Join(' ', chunk.SelectMany(p => new[] { $"(<{p.A}> <{p.B}>)", $"(<{p.B}> <{p.A}>)" }));
                var rows = await QueryAsync(
                    "PREFIX skos: <http://www.w3.org/2004/02/skos/core#> " +
                    "SELECT DISTINCT ?a ?b ?p ?o ?lab WHERE { VALUES (?a ?b) { " + values + " } VALUES ?p { " + props + " } " +
                    "?s a era:SectionOfLine ; era:opStart ?a ; era:opEnd ?b . " +
                    "{ ?s ?p ?o } UNION { ?s era:hasPart ?t . ?t ?p ?o } " +
                    "UNION { ?s era:hasPart ?t . ?t era:contactLineSystem ?c . ?c ?p ?o } " +
                    "UNION { ?s era:hasPart ?t . ?t era:etcs ?c . ?c ?p ?o } " +
                    "OPTIONAL { ?o skos:prefLabel ?lab FILTER(lang(?lab) IN (\"en\", \"\")) } }", ct);
                foreach (var r in rows)
                {
                    var o = r["o"];
                    var value = r.TryGetValue("lab", out var lab) && lab.Length > 0 ? Clean(lab)
                        : o.Contains("://") ? o[(o.LastIndexOf('/') + 1)..] : Clean(o);
                    result.Add((r["a"], r["b"], new PointProperty(LocalName(r["p"]), value, r["p"], o)));
                }
            }
            return result;
        }

        public static string LocalName(string uri) => uri[(Math.Max(uri.LastIndexOf('/'), uri.LastIndexOf('#')) + 1)..];

        // ---------- HTTP / SPARQL ----------

        private static HttpClient CreateClient(HttpClientHandler handler, TimeSpan timeout)
        {
            handler.SslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13;
            var client = new HttpClient(handler) { Timeout = timeout };
            client.DefaultRequestHeaders.Add("Accept", "application/sparql-results+json");
            return client;
        }

        // Tries the connection strategies in turn and keeps the first one that can reach the endpoint.
        private async Task EnsureConnectedAsync(CancellationToken ct)
        {
            if (_http != null) return;
            var strategies = new List<(string Name, Func<HttpClientHandler> Make)>
            {
                ("system proxy + Windows credentials", () => new HttpClientHandler
                    { UseProxy = true, DefaultProxyCredentials = CredentialCache.DefaultCredentials }),
                ("direct (no proxy)", () => new HttpClientHandler { UseProxy = false, Proxy = null }),
            };
            if (!string.IsNullOrWhiteSpace(ProxyAddress))
                strategies.Add(($"explicit proxy {ProxyAddress} + Windows credentials", () => new HttpClientHandler
                    {
                        UseProxy = true,
                        Proxy = new WebProxy(new Uri(ProxyAddress), true) { Credentials = CredentialCache.DefaultNetworkCredentials }
                    }));
            foreach (var (name, make) in strategies)
            {
                Log?.Invoke($"Testing connection: {name} (10s timeout)...");
                var client = CreateClient(make(), TimeSpan.FromSeconds(10));
                try
                {
                    using var content = new FormUrlEncodedContent(new[] { new KeyValuePair<string, string>("query", "ASK {}") });
                    using var resp = await client.PostAsync(Endpoint, content, ct);
                    Log?.Invoke($"  -> HTTP {(int)resp.StatusCode} {resp.ReasonPhrase}");
                    if (resp.IsSuccessStatusCode)
                    {
                        _http = CreateClient(make(), TimeSpan.FromMinutes(5));
                        Log?.Invoke($"Using connection strategy: {name}");
                        return;
                    }
                }
                catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
                {
                    Log?.Invoke($"  -> failed: {ex.GetBaseException().Message}");
                }
            }
            throw new InvalidOperationException(
                $"Could not reach {Endpoint} with any connection strategy. " +
                "Set ERA_PROXY to your proxy, or ERA_SPARQL_ENDPOINT to a reachable SPARQL endpoint.");
        }

        private async Task<List<Dictionary<string, string>>> QueryAsync(string sparql, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            using var content = new FormUrlEncodedContent(new[] { new KeyValuePair<string, string>("query", Prefixes + sparql) });
            using var resp = await _http!.PostAsync(Endpoint, content, ct);
            resp.EnsureSuccessStatusCode();
            using var doc = await JsonDocument.ParseAsync(await resp.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var rows = new List<Dictionary<string, string>>();
            foreach (var b in doc.RootElement.GetProperty("results").GetProperty("bindings").EnumerateArray())
            {
                var row = new Dictionary<string, string>();
                foreach (var p in b.EnumerateObject())
                    row[p.Name] = p.Value.GetProperty("value").GetString() ?? "";
                rows.Add(row);
            }
            return rows;
        }

        private async Task<int> CountAsync(string pattern, CancellationToken ct)
        {
            Log?.Invoke($"COUNT query: {pattern}");
            var sw = Stopwatch.StartNew();
            var rows = await QueryAsync($"SELECT (COUNT(*) AS ?n) WHERE {{ {pattern} }}", ct);
            int n = int.Parse(rows[0]["n"], CultureInfo.InvariantCulture);
            Log?.Invoke($"  -> {n} rows in {sw.Elapsed.TotalSeconds:F1}s");
            return n;
        }

        private async Task<List<Dictionary<string, string>>> QueryPagedAsync(
            string label, string select, string pattern, string orderBy, int total,
            double progressStart, double progressEnd, CancellationToken ct)
        {
            var all = new List<Dictionary<string, string>>();
            int pages = Math.Max(1, (total + PageSize - 1) / PageSize);
            for (int page = 0; page < pages; page++)
            {
                Log?.Invoke($"{label}: requesting page {page + 1}/{pages} (offset {page * PageSize})...");
                var sw = Stopwatch.StartNew();
                var rows = await QueryAsync(
                    $"SELECT {select} WHERE {{ {pattern} }} ORDER BY {orderBy} LIMIT {PageSize} OFFSET {page * PageSize}", ct);
                all.AddRange(rows);
                Log?.Invoke($"{label}: page {page + 1}/{pages} returned {rows.Count} rows in {sw.Elapsed.TotalSeconds:F1}s");
                ProgressChanged?.Invoke(progressStart + (progressEnd - progressStart) * (page + 1) / pages);
                if (rows.Count < PageSize) break;
            }
            return all;
        }
    }
}
