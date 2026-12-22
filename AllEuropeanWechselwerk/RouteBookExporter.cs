using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using Color = DocumentFormat.OpenXml.Wordprocessing.Color;
using Style = DocumentFormat.OpenXml.Wordprocessing.Style;
using Drawing = DocumentFormat.OpenXml.Wordprocessing.Drawing;
using DW = DocumentFormat.OpenXml.Drawing.Wordprocessing;
using A = DocumentFormat.OpenXml.Drawing;
using PIC = DocumentFormat.OpenXml.Drawing.Pictures;

namespace AllEuropeanWechselwerk
{
    // Builds a Word "route book" draft from ERA RINF data for the calculated route.
    public static class RouteBookExporter
    {
        private sealed record Op(int No, TrackEntry Entry, PathPoint Point, string Country, List<PointProperty> Props);

        private static readonly (string Topic, string[] Keys)[] Topics =
        {
            ("Operational point name / type", new[] { "opname", "optype" }),
            ("Running tracks / sidings", new[] { "track", "siding" }),
            ("Platforms", new[] { "platform" }),
            ("Switches", new[] { "switch" }),
            ("Signals", new[] { "signal" }),
            ("Electrification / contact line", new[] { "contactline", "electrif" }),
            ("Speed", new[] { "speed" }),
            ("Gradient", new[] { "gradient" }),
            ("Tunnels", new[] { "tunnel" }),
            ("Level crossings", new[] { "levelcrossing" }),
            ("ETCS / GSM-R / train protection", new[] { "etcs", "gsm", "protection" }),
            ("Loading gauge / axle load", new[] { "gauge", "axleload", "loadcapab" }),
        };

        public static async Task<string> ExportAsync(
            EraGraphClient era, Destination from, Destination to, RouteResult route,
            List<PathPoint> path, List<TrackEntry> entries, byte[]? mapPng,
            Action<string> log, CancellationToken ct)
        {
            var ops = new List<Op>();
            for (int i = 0; i < path.Count; i++)
            {
                ct.ThrowIfCancellationRequested();
                var entry = entries.FirstOrDefault(e => e.Uri == path[i].Uri)
                            ?? new TrackEntry(path[i].Uri, path[i].Name, "", "", "", "");
                var props = new List<PointProperty>();
                try { props = await era.GetPointDetailsAsync(path[i].Uri, ct); }
                catch (Exception ex) { log($"  details failed for {path[i].Name}: {ex.Message}"); }
                var country = props.FirstOrDefault(p => p.RawProperty.EndsWith("inCountry", StringComparison.OrdinalIgnoreCase));
                ops.Add(new Op(i + 1, entry, path[i], country == null ? "" : EraGraphClient.LocalName(country.RawValue), props));
                if ((i + 1) % 10 == 0 || i + 1 == path.Count) log($"Route book: collected data for {i + 1}/{path.Count} points...");
            }

            var dir = Path.Combine(Directory.GetParent(era.DataDirectory)?.FullName ?? AppContext.BaseDirectory, "Exports");
            Directory.CreateDirectory(dir);
            var file = Path.Combine(dir, $"RouteBook_{Safe(from.Name)}_{Safe(to.Name)}_{DateTime.Now:yyyyMMdd_HHmmss}.docx");

            var schematic = RenderSchematic(ops, route.DistanceKm);

            using (var doc = WordprocessingDocument.Create(file, WordprocessingDocumentType.Document))
            {
                var main = doc.AddMainDocumentPart();
                main.Document = new Document(new Body());
                var body = main.Document.Body!;
                AddStyles(main);

                body.Append(Para("Route Book (draft)", "Title"));
                body.Append(Para($"{from.Display}  \u2192  {to.Display}", "Subtitle"));

                body.Append(Para("1. Route summary", "Heading1"));
                var countries = ops.Select(o => o.Country).Where(c => c != "").Distinct().ToList();
                body.Append(Table(new[] { 3000, 6000 }, null, new[]
                {
                    new[] { "From", from.Display },
                    new[] { "To", to.Display },
                    new[] { "Total distance", $"{route.DistanceKm:F1} km (summed section by section)" },
                    new[] { "Operational points on route", ops.Count.ToString() },
                    new[] { "Countries", countries.Count == 0 ? "-" : string.Join(", ", countries) },
                    new[] { "Generated", DateTime.Now.ToString("yyyy-MM-dd HH:mm") },
                    new[] { "Source", "ERA Register of Infrastructure (RINF) Knowledge Graph" },
                }, boldFirstCol: true));
                body.Append(Para("This document is generated from RINF data only. It is a draft that supports, but does not replace, " +
                                 "the route book that infrastructure managers must provide under Regulation (EU) 2019/773 (TSI OPE, 4.2.1.2.2 and Appendix D).", "Note"));

                body.Append(Para("2. Route overview", "Heading1"));
                if (mapPng != null) body.Append(Picture(main, mapPng, 6.3, "Route map"));
                else body.Append(Para("Map image not available.", "Note"));
                body.Append(Para("Line diagram (scaled by distance; colours = country)", "Heading2"));
                body.Append(Picture(main, schematic.Png, 6.3, "Line diagram", schematic.Width, schematic.Height));

                body.Append(Para("3. Operational points and tracks along the route", "Heading1"));
                var rows = ops.Select(o => new[]
                {
                    o.No.ToString(), o.Entry.Signature, o.Point.Name, o.Country,
                    o.Point.LegKm.ToString("F2", CultureInfo.InvariantCulture),
                    o.Point.CumulativeKm.ToString("F2", CultureInfo.InvariantCulture),
                    o.Entry.Track,
                }).ToList();
                body.Append(Table(new[] { 600, 900, 3000, 800, 1000, 1100, 2400 },
                    new[] { "No", "Signature", "Operational point", "Country", "Leg km", "Total km", "Track" }, rows,
                    numericCols: new[] { 0, 4, 5 }));

                body.Append(Para("4. Data availability in RINF", "Heading1"));
                body.Append(Para("Number of route points where RINF holds data for each topic (indicative checklist, not the verbatim Appendix D2).", "Note"));
                var cov = Topics.Select(t =>
                {
                    int n = ops.Count(o => o.Props.Any(p => t.Keys.Any(k =>
                        p.RawProperty.Contains(k, StringComparison.OrdinalIgnoreCase) ||
                        p.Property.Contains(k, StringComparison.OrdinalIgnoreCase))));
                    return new[] { t.Topic, $"{n} / {ops.Count}", $"{(ops.Count == 0 ? 0 : 100.0 * n / ops.Count):F0} %",
                                   n == 0 ? "Not registered - must come from the infrastructure manager" : n == ops.Count ? "Complete" : "Partial" };
                }).ToList();
                body.Append(Table(new[] { 3600, 1300, 1000, 3100 }, new[] { "Topic", "Points", "Share", "Status" }, cov, numericCols: new[] { 1, 2 }));

                body.Append(Para("5. Registered data per operational point", "Heading1"));
                foreach (var o in ops)
                {
                    body.Append(Para($"{o.No}. {o.Entry.Tip}  ({o.Point.CumulativeKm:F2} km)", "Heading3"));
                    if (o.Props.Count == 0) { body.Append(Para("No data returned.", "Note")); continue; }
                    body.Append(Table(new[] { 3400, 5600 }, new[] { "Property", "Value" },
                        o.Props.Select(p => new[] { p.Property, p.Value }).ToList()));
                }

                body.Append(new SectionProperties(
                    new PageSize { Width = 11906, Height = 16838 },
                    new PageMargin { Top = 1000, Bottom = 1000, Left = 1300, Right = 1300, Header = 500, Footer = 500, Gutter = 0 }));
                main.Document.Save();
            }
            return file;
        }

        private static string Safe(string s) =>
            string.Concat(s.Select(c => char.IsLetterOrDigit(c) ? c : '_')).Trim('_');

        // ---- line diagram image ----
        private sealed record Schematic(byte[] Png, int Width, int Height);

        private static readonly System.Windows.Media.Color[] Palette =
        {
            System.Windows.Media.Color.FromRgb(0x1f, 0x77, 0xb4), System.Windows.Media.Color.FromRgb(0xff, 0x7f, 0x0e), System.Windows.Media.Color.FromRgb(0x2c, 0xa0, 0x2c),
            System.Windows.Media.Color.FromRgb(0xd6, 0x27, 0x28), System.Windows.Media.Color.FromRgb(0x94, 0x67, 0xbd), System.Windows.Media.Color.FromRgb(0x8c, 0x56, 0x4b),
            System.Windows.Media.Color.FromRgb(0xe3, 0x77, 0xc2), System.Windows.Media.Color.FromRgb(0x17, 0xbe, 0xcf),
        };

        private static Schematic RenderSchematic(List<Op> ops, double totalKm)
        {
            const int W = 1100, H = 380, X0 = 30, X1 = W - 30, Y = 190;
            var countries = ops.Select(o => o.Country).Distinct().ToList();
            Brush BrushFor(string c) => new SolidColorBrush(Palette[Math.Max(0, countries.IndexOf(c)) % Palette.Length]);
            double total = totalKm > 0 ? totalKm : 1;
            double XOf(double km) => X0 + (X1 - X0) * km / total;

            var dv = new DrawingVisual();
            using (var dc = dv.RenderOpen())
            {
                dc.DrawRectangle(Brushes.White, null, new Rect(0, 0, W, H));
                for (int i = 1; i < ops.Count; i++)
                    dc.DrawLine(new Pen(BrushFor(ops[i].Country != "" ? ops[i].Country : ops[i - 1].Country), 8),
                        new Point(XOf(ops[i - 1].Point.CumulativeKm), Y), new Point(XOf(ops[i].Point.CumulativeKm), Y));

                double lastLabel = -1e9; bool up = true;
                foreach (var o in ops)
                {
                    double x = XOf(o.Point.CumulativeKm);
                    dc.DrawEllipse(Brushes.White, new Pen(Brushes.Black, 2), new Point(x, Y), 6, 6);
                    if (x - lastLabel < 18) continue;
                    lastLabel = x;
                    var ft = new FormattedText(o.Entry.Name, CultureInfo.CurrentCulture, FlowDirection.LeftToRight,
                        new Typeface("Segoe UI"), 15, Brushes.Black, 1.0);
                    dc.PushTransform(new TranslateTransform(x, Y + (up ? -16 : 16)));
                    dc.PushTransform(new RotateTransform(up ? -60 : 60));
                    dc.DrawText(ft, new Point(up ? -ft.Width : 0, up ? -ft.Height / 2 : -ft.Height / 2));
                    dc.Pop(); dc.Pop();
                    up = !up;
                }

                double step = total > 1000 ? 200 : total > 400 ? 100 : total > 150 ? 50 : 10;
                for (double km = 0; km <= total; km += step)
                {
                    double x = XOf(km);
                    dc.DrawLine(new Pen(Brushes.Gray, 1), new Point(x, H - 30), new Point(x, H - 22));
                    var ft = new FormattedText($"{km:F0} km", CultureInfo.CurrentCulture, FlowDirection.LeftToRight,
                        new Typeface("Segoe UI"), 12, Brushes.Gray, 1.0);
                    dc.DrawText(ft, new Point(x - ft.Width / 2, H - 20));
                }
                for (int c = 0; c < countries.Count; c++)
                {
                    dc.DrawRectangle(BrushFor(countries[c]), null, new Rect(X0 + c * 70, 8, 14, 14));
                    dc.DrawText(new FormattedText(countries[c] == "" ? "?" : countries[c], CultureInfo.CurrentCulture,
                        FlowDirection.LeftToRight, new Typeface("Segoe UI"), 13, Brushes.Black, 1.0), new Point(X0 + c * 70 + 20, 6));
                }
            }
            var bmp = new RenderTargetBitmap(W, H, 96, 96, PixelFormats.Pbgra32);
            bmp.Render(dv);
            var enc = new PngBitmapEncoder();
            enc.Frames.Add(BitmapFrame.Create(bmp));
            using var ms = new MemoryStream();
            enc.Save(ms);
            return new Schematic(ms.ToArray(), W, H);
        }

        // ---- Word helpers ----
        private static void AddStyles(MainDocumentPart main)
        {
            var sp = main.AddNewPart<StyleDefinitionsPart>();
            Style S(string id, string name, string font, int sz, bool bold, string color, int before, int after, bool italic = false)
            {
                var rp = new StyleRunProperties(new RunFonts { Ascii = font, HighAnsi = font },
                    new Color { Val = color }, new FontSize { Val = (sz * 2).ToString() });
                if (bold) rp.Append(new Bold());
                if (italic) rp.Append(new Italic());
                return new Style(new StyleName { Val = name }, new BasedOn { Val = "Normal" },
                    new StyleParagraphProperties(new KeepNext(), new SpacingBetweenLines { Before = (before * 20).ToString(), After = (after * 20).ToString() }), rp)
                { Type = StyleValues.Paragraph, StyleId = id };
            }
            var normal = new Style(new StyleName { Val = "Normal" },
                new StyleRunProperties(new RunFonts { Ascii = "Calibri", HighAnsi = "Calibri" }, new FontSize { Val = "21" }))
            { Type = StyleValues.Paragraph, StyleId = "Normal", Default = true };
            sp.Styles = new Styles(normal,
                S("Title", "Title", "Calibri Light", 26, true, "1F3864", 0, 4),
                S("Subtitle", "Subtitle", "Calibri", 15, false, "595959", 0, 12),
                S("Heading1", "heading 1", "Calibri Light", 16, true, "1F3864", 16, 6),
                S("Heading2", "heading 2", "Calibri Light", 13, true, "2F5496", 10, 4),
                S("Heading3", "heading 3", "Calibri", 11, true, "2F5496", 10, 3),
                S("Note", "Note", "Calibri", 9, false, "595959", 2, 4, true));
        }

        private static Paragraph Para(string text, string style) =>
            new Paragraph(new ParagraphProperties(new ParagraphStyleId { Val = style }), new Run(new Text(text) { Space = SpaceProcessingModeValues.Preserve }));

        private static Table Table(int[] widths, string[]? header, IEnumerable<string[]> rows,
            bool boldFirstCol = false, int[]? numericCols = null)
        {
            var t = new Table(new TableProperties(
                new TableWidth { Width = widths.Sum().ToString(), Type = TableWidthUnitValues.Dxa },
                new TableLayout { Type = TableLayoutValues.Fixed },
                new TableBorders(
                    new TopBorder { Val = BorderValues.Single, Size = 4, Color = "BFBFBF" },
                    new BottomBorder { Val = BorderValues.Single, Size = 4, Color = "BFBFBF" },
                    new LeftBorder { Val = BorderValues.Single, Size = 4, Color = "BFBFBF" },
                    new RightBorder { Val = BorderValues.Single, Size = 4, Color = "BFBFBF" },
                    new InsideHorizontalBorder { Val = BorderValues.Single, Size = 4, Color = "BFBFBF" },
                    new InsideVerticalBorder { Val = BorderValues.Single, Size = 4, Color = "BFBFBF" }),
                new TableCellMarginDefault(
                    new TopMargin { Width = "40", Type = TableWidthUnitValues.Dxa },
                    new TableCellLeftMargin { Width = 80, Type = TableWidthValues.Dxa },
                    new BottomMargin { Width = "40", Type = TableWidthUnitValues.Dxa },
                    new TableCellRightMargin { Width = 80, Type = TableWidthValues.Dxa })));
            t.Append(new TableGrid(widths.Select(w => new GridColumn { Width = w.ToString() })));

            TableCell Cell(string text, int w, bool bold, string? fill, bool right, string? color = null)
            {
                var rp = new RunProperties();
                if (bold) rp.Append(new Bold());
                if (color != null) rp.Append(new Color { Val = color });
                rp.Append(new FontSize { Val = "18" });
                var pp = new ParagraphProperties(new SpacingBetweenLines { After = "0" });
                if (right) pp.Append(new Justification { Val = JustificationValues.Right });
                var tcp = new TableCellProperties(new TableCellWidth { Width = w.ToString(), Type = TableWidthUnitValues.Dxa });
                if (fill != null) tcp.Append(new Shading { Val = ShadingPatternValues.Clear, Color = "auto", Fill = fill });
                return new TableCell(tcp, new Paragraph(pp, new Run(rp, new Text(text ?? "") { Space = SpaceProcessingModeValues.Preserve })));
            }

            if (header != null)
            {
                var hr = new TableRow(new TableHeader());
                for (int i = 0; i < header.Length; i++)
                    hr.Append(Cell(header[i], widths[i], true, "1F3864", numericCols?.Contains(i) == true, "FFFFFF"));
                t.Append(hr);
            }
            int r = 0;
            foreach (var row in rows)
            {
                var tr = new TableRow(new TableRowProperties(new CantSplit()));
                for (int i = 0; i < widths.Length; i++)
                    tr.Append(Cell(i < row.Length ? row[i] : "", widths[i], boldFirstCol && i == 0,
                        boldFirstCol && i == 0 ? "DEEAF6" : (r % 2 == 1 ? "F2F2F2" : null), numericCols?.Contains(i) == true));
                t.Append(tr);
                r++;
            }
            return t;
        }

        private static Paragraph Picture(MainDocumentPart main, byte[] png, double widthInches, string name,
            int pxW = 0, int pxH = 0)
        {
            var img = main.AddImagePart(ImagePartType.Png);
            using (var ms = new MemoryStream(png)) img.FeedData(ms);
            string id = main.GetIdOfPart(img);

            if (pxW == 0)
            {
                var frame = BitmapFrame.Create(new MemoryStream(png));
                pxW = frame.PixelWidth; pxH = frame.PixelHeight;
            }
            long cx = (long)(Math.Min(widthInches, 6.3) * 914400);
            long cy = cx * pxH / pxW;

            var drawing = new Drawing(new DW.Inline(
                new DW.Extent { Cx = cx, Cy = cy },
                new DW.DocProperties { Id = (uint)(Math.Abs(name.GetHashCode()) % 100000 + 1), Name = name },
                new A.Graphic(new A.GraphicData(
                    new PIC.Picture(
                        new PIC.NonVisualPictureProperties(new PIC.NonVisualDrawingProperties { Id = 0, Name = name }, new PIC.NonVisualPictureDrawingProperties()),
                        new PIC.BlipFill(new A.Blip { Embed = id }, new A.Stretch(new A.FillRectangle())),
                        new PIC.ShapeProperties(new A.Transform2D(new A.Offset { X = 0, Y = 0 }, new A.Extents { Cx = cx, Cy = cy }),
                            new A.PresetGeometry(new A.AdjustValueList()) { Preset = A.ShapeTypeValues.Rectangle })))
                    { Uri = "http://schemas.openxmlformats.org/drawingml/2006/picture" })));
            return new Paragraph(new Run(drawing));
        }
    }
}




