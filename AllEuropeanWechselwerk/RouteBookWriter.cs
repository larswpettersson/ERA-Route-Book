using System.Globalization;
using System.IO;
using System.Net;
using System.Text;

namespace AllEuropeanWechselwerk
{
    // Writes the route book model as JSON and as a print-ready HTML page (use "Print to PDF" for PDF).
    public static class RouteBookWriter
    {
        public static (string Json, string Html) Write(RouteBookDocument doc, string directory, string baseName)
        {
            Directory.CreateDirectory(directory);
            var json = Path.Combine(directory, baseName + ".json");
            var html = Path.Combine(directory, baseName + ".html");
            File.WriteAllText(json, doc.ToJson(), new UTF8Encoding(false));
            File.WriteAllText(html, Html(doc), new UTF8Encoding(false));
            return (json, html);
        }

        private static string E(string? s) => WebUtility.HtmlEncode(s ?? "");

        public static string Html(RouteBookDocument d)
        {
            var sb = new StringBuilder();
            sb.Append("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Route Book</title><style>")
              .Append("body{font:11pt Calibri,Arial,sans-serif;margin:24px;color:#222}h1{color:#1F3864}h2{color:#1F3864;margin-top:28px}")
              .Append("h3{color:#2F5496;margin:16px 0 4px}table{border-collapse:collapse;width:100%;margin:6px 0}")
              .Append("th,td{border:1px solid #bfbfbf;padding:3px 6px;font-size:9.5pt;text-align:left;vertical-align:top}")
              .Append("th{background:#1F3864;color:#fff}.note{color:#595959;font-style:italic;font-size:9pt}")
              .Append(".complete{background:#e2f0d9}.partial{background:#fff2cc}.missing{background:#fbe5d6}.nf{background:#eee}")
              .Append("@media print{section{break-inside:avoid}h2{break-after:avoid}}</style></head><body>");
            sb.Append("<h1>Route Book (draft)</h1>");
            sb.Append($"<p>{E(d.From)} &rarr; {E(d.To)}</p>");
            sb.Append("<table><tr><th>Distance</th><td>")
              .Append(d.DistanceKm.ToString("F1", CultureInfo.InvariantCulture)).Append(" km</td></tr>")
              .Append($"<tr><th>Operational points</th><td>{d.Points.Count}</td></tr>")
              .Append($"<tr><th>Generated (UTC)</th><td>{d.GeneratedUtc:yyyy-MM-dd HH:mm}</td></tr>")
              .Append($"<tr><th>Source</th><td>{E(d.Source)}</td></tr></table>");
            sb.Append("<p class=\"note\">Generated from RINF data only, structured after TSI OPE Appendix D2. It supports, but does not " +
                      "replace, the information the infrastructure manager must supply (Reg. (EU) 2019/773, 4.2.1.2.2 and Appendix D2). " +
                      "Rows marked missing must be obtained from the infrastructure manager.</p>");

            sb.Append("<h2>1. D2 coverage</h2><table><tr><th>D2 row</th><th>Item</th><th>ERA property</th><th>Found</th><th>Status</th></tr>");
            foreach (var c in d.Coverage.OrderBy(c => c.Row, D2RowComparer.Instance))
            {
                var css = c.Status == "not fetched" ? "nf" : c.Status;
                var found = c.Status == "not fetched" ? "-" : $"{c.Found} / {c.Expected}";
                sb.Append($"<tr><td>{E(c.Row)}</td><td>{E(c.Label)}</td><td>era:{E(c.Property)}</td><td>{found}</td><td class=\"{css}\">{E(c.Status)}</td></tr>");
            }
            sb.Append("</table>");

            sb.Append("<h2>2. Operational points</h2>");
            foreach (var p in d.Points)
            {
                sb.Append($"<section><h3>{p.No}. {E(p.Name)} <small>{E(p.Signature)} &middot; {p.CumulativeKm.ToString("F2", CultureInfo.InvariantCulture)} km</small></h3>");
                ValueTable(sb, p.Values);
                sb.Append("</section>");
            }

            sb.Append("<h2>3. Sections of line</h2>");
            foreach (var s in d.Sections)
            {
                sb.Append($"<section><h3>{s.No}. {E(s.FromName)} &rarr; {E(s.ToName)} <small>{s.LegKm.ToString("F2", CultureInfo.InvariantCulture)} km</small></h3>");
                ValueTable(sb, s.Values);
                sb.Append("</section>");
            }
            return sb.Append("</body></html>").ToString();
        }

        private static void ValueTable(StringBuilder sb, List<D2Value> values)
        {
            if (values.Count == 0) { sb.Append("<p class=\"note\">No D2 data in RINF.</p>"); return; }
            sb.Append("<table><tr><th style=\"width:70px\">D2</th><th style=\"width:35%\">Item</th><th>Value</th></tr>");
            foreach (var v in values)
                sb.Append($"<tr><td>{E(v.Row)}</td><td>{E(v.Label)}</td><td>{E(v.Value)}</td></tr>");
            sb.Append("</table>");
        }
    }
}
