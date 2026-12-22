namespace AllEuropeanWechselwerk
{
    // Builds the D2-structured route book model from RINF data for a calculated route.
    public static class RouteBookBuilder
    {
        public static async Task<RouteBookDocument> BuildAsync(
            EraGraphClient era, Destination from, Destination to, RouteResult route, List<PathPoint> path,
            List<TrackEntry> entries, Action<string> log, CancellationToken ct)
        {
            var points = new List<RouteBookPoint>();
            for (int i = 0; i < path.Count; i++)
            {
                ct.ThrowIfCancellationRequested();
                var details = new List<PointProperty>();
                try { details = await era.GetPointDetailsAsync(path[i].Uri, ct); }
                catch (Exception ex) { log($"  details failed for {path[i].Name}: {ex.Message}"); }

                var values = new List<D2Value>();
                foreach (var p in details)
                    foreach (var row in D2Catalog.AllByProperty(p.Property, D2Level.Point))
                        values.Add(new D2Value(row.Row, row.Property, row.Label, p.Value, "RINF"));
                var signature = entries.FirstOrDefault(e => e.Uri == path[i].Uri)?.Signature ?? "";
                points.Add(new RouteBookPoint(i + 1, path[i].Uri, path[i].Name, signature, path[i].CumulativeKm,
                    values.OrderBy(v => v.Row, D2RowComparer.Instance).ToList()));
                if ((i + 1) % 10 == 0 || i + 1 == path.Count) log($"Route book: operational points {i + 1}/{path.Count}");
            }

            var sectionRows = D2Catalog.Rows.Where(r => r.Level == D2Level.Section).ToList();
            log("Route book: fetching section data...");
            var raw = await era.GetSectionD2PropertiesAsync(path, sectionRows.Select(r => r.Property), ct);
            var byLeg = raw.GroupBy(r => LegKey(r.From, r.To)).ToDictionary(g => g.Key, g => g.Select(x => x.Property).ToList());

            var sections = new List<RouteBookSection>();
            for (int i = 1; i < path.Count; i++)
            {
                var values = new List<D2Value>();
                if (byLeg.TryGetValue(LegKey(path[i - 1].Uri, path[i].Uri), out var props))
                    foreach (var p in props.DistinctBy(p => (p.Property, p.Value)))
                        foreach (var row in D2Catalog.AllByProperty(p.Property, D2Level.Section))
                            values.Add(new D2Value(row.Row, row.Property, row.Label, p.Value, "RINF"));
                sections.Add(new RouteBookSection(i, path[i - 1].Name, path[i].Name, path[i].LegKm,
                    values.OrderBy(v => v.Row, D2RowComparer.Instance).ThenBy(v => v.Value).ToList()));
            }

            return new RouteBookDocument(from.Display, to.Display, route.DistanceKm, DateTime.UtcNow,
                "ERA Register of Infrastructure (RINF) Knowledge Graph", points, sections, Coverage(points, sections));
        }

        private static (string, string) LegKey(string a, string b) =>
            string.CompareOrdinal(a, b) < 0 ? (a, b) : (b, a);

        private static List<D2Coverage> Coverage(List<RouteBookPoint> points, List<RouteBookSection> sections) =>
            D2Catalog.Rows.Select(r =>
            {
                if (r.Level == D2Level.Element)
                    return new D2Coverage(r.Row, r.Property, r.Label, r.Level.ToString(), 0, 0, "not fetched");
                int expected = r.Level == D2Level.Point ? points.Count : sections.Count;
                int found = r.Level == D2Level.Point
                    ? points.Count(p => p.Values.Any(v => v.Row == r.Row && v.Property == r.Property))
                    : sections.Count(s => s.Values.Any(v => v.Row == r.Row && v.Property == r.Property));
                var status = found == 0 ? "missing" : found == expected ? "complete" : "partial";
                return new D2Coverage(r.Row, r.Property, r.Label, r.Level.ToString(), found, expected, status);
            }).ToList();
    }

    // Orders D2 row numbers numerically (3.4.10 after 3.4.9).
    public sealed class D2RowComparer : IComparer<string>
    {
        public static readonly D2RowComparer Instance = new();

        public int Compare(string? x, string? y)
        {
            var a = (x ?? "").Split('.');
            var b = (y ?? "").Split('.');
            for (int i = 0; i < Math.Max(a.Length, b.Length); i++)
            {
                int ai = i < a.Length && int.TryParse(a[i], out var av) ? av : -1;
                int bi = i < b.Length && int.TryParse(b[i], out var bv) ? bv : -1;
                if (ai != bi) return ai.CompareTo(bi);
            }
            return 0;
        }
    }
}
