using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Data;
using System.Windows.Media.Animation;
using System.Windows.Threading;

namespace AllEuropeanWechselwerk
{
    public partial class MainWindow : Window
    {
        private readonly EraGraphClient _era = new();
        private readonly Stopwatch _clock = new();
        private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(1) };
        private double _fraction;
        private Destination? _from;
        private Destination? _to;
        private CountryTree? _fromTree;
        private CountryTree? _toTree;

        public MainWindow()
        {
            InitializeComponent();
            Loaded += async (_, _) =>
            {
                await MapView.EnsureCoreWebView2Async();
                MapView.CoreWebView2.WebMessageReceived += MapMessage;
                ShowMap(null, null, null, null);
                await LoadDataAsync(false);
            };

            _era.Log += AppendLog;
            _era.ProgressChanged += f =>
            {
                _fraction = f;
                Progress.IsIndeterminate = false;
                Progress.BeginAnimation(RangeBase.ValueProperty, new DoubleAnimation(f * 100, TimeSpan.FromMilliseconds(400)));
                UpdateEta();
            };
            _timer.Tick += (_, _) => UpdateEta();
        }

        private async Task LoadDataAsync(bool forceRefresh)
        {
            SetBusy(true);
            try
            {
                await _era.LoadAsync(forceRefresh, CancellationToken.None);
                _from = _to = null;
                FromText.Text = ToText.Text = "(none)";
                _fromTree = new CountryTree(FromTree, _era, d => { _from = d; FromText.Text = d.Display; });
                _toTree = new CountryTree(ToTree, _era, d => { _to = d; ToText.Text = d.Display; });
                StatusText.Text = $"{_era.CountryCounts.Count} countries available. Expand a country to pick a point.";
                AppendLog(StatusText.Text);
            }
            catch (Exception ex)
            {
                StatusText.Text = "Error: " + ex.Message;
                AppendLog("ERROR: " + ex);
            }
            finally
            {
                SetBusy(false);
            }
        }

        private void SetBusy(bool busy)
        {
            if (busy)
            {
                _fraction = 0;
                Progress.BeginAnimation(RangeBase.ValueProperty, null);
                Progress.Value = 0;
                Progress.IsIndeterminate = true;
                Progress.BeginAnimation(OpacityProperty, null);
                Progress.Visibility = Visibility.Visible;
                Progress.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(250)));
                _clock.Restart();
                _timer.Start();
            }
            else
            {
                _timer.Stop();
                _clock.Stop();
                Progress.IsIndeterminate = false;
                EtaText.Text = $"Finished in {_clock.Elapsed:mm\\:ss}";
                var fadeOut = new DoubleAnimation(0, TimeSpan.FromMilliseconds(500)) { BeginTime = TimeSpan.FromMilliseconds(600) };
                fadeOut.Completed += (_, _) =>
                {
                    if (_clock.IsRunning) return;
                    Progress.BeginAnimation(OpacityProperty, null);
                    Progress.Visibility = Visibility.Collapsed;
                };
                Progress.BeginAnimation(OpacityProperty, fadeOut);
            }
            SearchButton.IsEnabled = !busy && _era.CountryCounts.Count > 0;
            RefreshButton.IsEnabled = !busy;
        }

        private void AppendLog(string message)
        {
            LogBox.AppendText($"[{DateTime.Now:HH:mm:ss}] {message}{Environment.NewLine}");
            LogBox.ScrollToEnd();
        }

        private void UpdateEta()
        {
            var elapsed = _clock.Elapsed;
            if (_fraction > 0.01)
            {
                var remaining = TimeSpan.FromSeconds(elapsed.TotalSeconds * (1 - _fraction) / _fraction);
                EtaText.Text = $"{_fraction:P0} - elapsed {elapsed:mm\\:ss}, estimated remaining {remaining:mm\\:ss} " +
                               $"(finish ~{DateTime.Now + remaining:HH:mm:ss})";
            }
            else
            {
                EtaText.Text = $"Elapsed {elapsed:mm\\:ss} - estimating remaining time...";
            }
        }

        // Each button gets its own transform so the hover animation can modify it (style-level freezables are frozen).
        private void Button_Loaded(object sender, RoutedEventArgs e)
        {
            if (sender is System.Windows.Controls.Button b && b.RenderTransform is not System.Windows.Media.ScaleTransform)
                b.RenderTransform = new System.Windows.Media.ScaleTransform(1, 1);
        }

        private async void RefreshButton_Click(object sender, RoutedEventArgs e) => await LoadDataAsync(true);

        private async void SearchButton_Click(object sender, RoutedEventArgs e)
        {
            var from = _from;
            var to = _to;
            if (from == null || to == null)
            {
                StatusText.Text = "Pick both a start and an end point in the trees.";
                return;
            }
            SearchButton.IsEnabled = false;
            try
            {
                AppendLog($"Search: {from.Display} -> {to.Display}");
                Timeline.ItemsSource = null;
                _entries = new();
                var route = _era.FindShortestRoute(from, to);
                if (route == null)
                {
                    StatusText.Text = "No connected rail route found in the ERA Knowledge Graph.";
                    AppendLog(StatusText.Text);
                    return;
                }
                StatusText.Text = $"Shortest rail distance: {route.DistanceKm:F1} km, summed over {route.PointCount - 1} " +
                                  $"sections between operational points ({from.Display} -> {to.Display}).";
                AppendLog(StatusText.Text);

                List<PathPoint> path = new();
                try
                {
                    AppendLog("Resolving names and coordinates of the route's operational points...");
                    path = await _era.ResolvePathAsync(route, CancellationToken.None);
                    for (int i = 0; i < path.Count; i++)
                        AppendLog($"  {i + 1,3}. {path[i].Name}  +{path[i].LegKm:F2} km  (total {path[i].CumulativeKm:F2} km)");
                }
                catch (Exception ex)
                {
                    AppendLog("Could not resolve route points: " + ex.Message);
                    // Keep the route usable (list, tracks, export) with the operational point IDs as names.
                    double prev = 0;
                    path = route.Steps.Select(s =>
                    {
                        var pp = new PathPoint(s.Uri, s.Uri[(s.Uri.LastIndexOf('/') + 1)..], null, null, s.CumulativeKm - prev, s.CumulativeKm);
                        prev = s.CumulativeKm;
                        return pp;
                    }).ToList();
                }
                try
                {
                    AppendLog("Looking up the running track at each operational point (N/O = one direction, no suffix = both)...");
                    var entries = await _era.DescribeTracksAsync(path, CancellationToken.None);
                    foreach (var en in entries) AppendLog(en.Line);
                    Timeline.ItemsSource = entries;
                    _entries = entries;
                }
                catch (Exception ex)
                {
                    AppendLog("Could not look up tracks: " + ex.Message);
                }
                var extra = new List<NearbyPoint>();
                try
                {
                    var countries = path.Select(p => p.Country).Where(c => !string.IsNullOrEmpty(c)).Distinct().ToList();
                    if (countries.Count > 0)
                    {
                        AppendLog("Looking up operational points with coordinates along the route's countries...");
                        extra = await _era.GetCoordinatePointsAsync(countries, CancellationToken.None);
                        AppendLog($"  {extra.Count} candidate points.");
                    }
                }
                catch (Exception ex)
                {
                    AppendLog("Could not look up additional points: " + ex.Message);
                }
                ShowMap(from, to, route, path, _entries, extra);
                _lastFrom = from; _lastTo = to; _lastRoute = route; _lastPath = path;
                ExportButton.IsEnabled = path.Count > 0;
                ExportD2Button.IsEnabled = path.Count > 0;
            }
            catch (Exception ex)
            {
                StatusText.Text = "Error: " + ex.Message;
                AppendLog("ERROR: " + ex);
            }
            finally
            {
                SearchButton.IsEnabled = true;
            }
        }

        private List<TrackEntry> _entries = new();
        private Destination? _lastFrom, _lastTo;
        private RouteResult? _lastRoute;
        private List<PathPoint> _lastPath = new();

        private async void ExportButton_Click(object sender, RoutedEventArgs e)
        {
            if (_lastFrom == null || _lastTo == null || _lastRoute == null || _lastPath.Count == 0) return;
            ExportButton.IsEnabled = false;
            try
            {
                AppendLog("Route book: capturing map image...");
                byte[]? png = null;
                try
                {
                    using var ms = new MemoryStream();
                    await MapView.CoreWebView2.CapturePreviewAsync(
                        Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat.Png, ms);
                    png = ms.ToArray();
                }
                catch (Exception ex) { AppendLog("Map capture failed: " + ex.Message); }

                var file = await RouteBookExporter.ExportAsync(_era, _lastFrom, _lastTo, _lastRoute, _lastPath,
                    _entries, png, AppendLog, CancellationToken.None);
                AppendLog("Route book saved: " + file);
                StatusText.Text = "Route book saved: " + file;
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(file) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                StatusText.Text = "Export failed: " + ex.Message;
                AppendLog("ERROR: " + ex);
            }
            finally { ExportButton.IsEnabled = true; }
        }

        private async void ExportD2Button_Click(object sender, RoutedEventArgs e)
        {
            if (_lastFrom == null || _lastTo == null || _lastRoute == null || _lastPath.Count == 0) return;
            ExportD2Button.IsEnabled = false;
            try
            {
                var doc = await RouteBookBuilder.BuildAsync(_era, _lastFrom, _lastTo, _lastRoute, _lastPath,
                    _entries, AppendLog, CancellationToken.None);
                var dir = Path.Combine(Directory.GetParent(_era.DataDirectory)?.FullName ?? AppContext.BaseDirectory, "Exports");
                var name = $"RouteBookD2_{DateTime.Now:yyyyMMdd_HHmmss}";
                var (json, html) = RouteBookWriter.Write(doc, dir, name);
                AppendLog($"D2 route book saved: {json} and {html}");
                StatusText.Text = "D2 route book saved: " + html;
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(html) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                StatusText.Text = "D2 export failed: " + ex.Message;
                AppendLog("ERROR: " + ex);
            }
            finally { ExportD2Button.IsEnabled = true; }
        }

        // Click on a point (timeline or map): list everything RINF holds for it next to the item.
        private async void Timeline_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            if (Timeline.SelectedItem is not TrackEntry entry) return;
            var container = Timeline.ItemContainerGenerator.ContainerFromItem(entry) as FrameworkElement;
            Timeline.SelectedItem = null;
            if (container == null) return;
            DetailsPopup.Placement = PlacementMode.Left;
            await ShowDetailsAsync(entry, container);
        }

        // Click on a point on the map: show the same details panel at the mouse position.
        private async void MapMessage(object? sender, Microsoft.Web.WebView2.Core.CoreWebView2WebMessageReceivedEventArgs e)
        {
            string? uri;
            try
            {
                var root = JsonDocument.Parse(e.TryGetWebMessageAsString()).RootElement;
                if (root.TryGetProperty("log", out var msg)) { AppendLog("Map: " + msg.GetString()); return; }
                uri = root.GetProperty("uri").GetString();
            }
            catch { return; }
            var entry = _entries.FirstOrDefault(x => x.Uri == uri);
            if (entry == null) return;
            DetailsPopup.Placement = PlacementMode.Mouse;
            await ShowDetailsAsync(entry, MapView);
        }

        private async Task ShowDetailsAsync(TrackEntry entry, FrameworkElement target)
        {
            DetailsTitle.Text = string.IsNullOrEmpty(entry.Signature) ? entry.Name : $"{entry.Signature}  {entry.Name}";
            DetailsInfo.Text = "Loading...";
            DetailsGrid.ItemsSource = null;
            DetailsPopup.IsOpen = false;
            DetailsPopup.PlacementTarget = target;
            DetailsPopup.IsOpen = true;
            try
            {
                var details = await _era.GetPointDetailsAsync(entry.Uri, CancellationToken.None);
                DetailsGrid.ItemsSource = details;
                DetailsInfo.Text = $"{details.Count} values registered in RINF.";
            }
            catch (Exception ex)
            {
                DetailsInfo.Text = "Could not load details: " + ex.Message;
            }
        }

        // OpenStreetMap tiles via Leaflet. The route is drawn through the operational points that have coordinates
        // in ERA; the two endpoints are also geocoded with Nominatim since most points lack coordinates.
        private void ShowMap(Destination? from, Destination? to, RouteResult? route, List<PathPoint>? path, List<TrackEntry>? entries = null, List<NearbyPoint>? extra = null)
        {
            string places = "null";
            string points = "[]";
            string allPoints = "[]";
            string label = "''";
            string extraPoints = JsonSerializer.Serialize((extra ?? new())
                .Select(e => new object[] { Math.Round(e.Lat, 5), Math.Round(e.Lon, 5), e.Name, e.Uri }));
            if (from != null && to != null && route != null)
            {
                places = JsonSerializer.Serialize(new object[]
                {
                    new { name = from.Name, country = ToIso2(from.Country) },
                    new { name = to.Name, country = ToIso2(to.Country) },
                });
                points = JsonSerializer.Serialize((path ?? new())
                    .Where(p => p.Lat != null && p.Lon != null)
                    .Select(p => new object[] { p.Lat!.Value, p.Lon!.Value, p.Name, Math.Round(p.LegKm, 3), Math.Round(p.CumulativeKm, 3) }));
                allPoints = JsonSerializer.Serialize((path ?? new()).Select((p, i) => new object?[]
                {
                    p.Lat, p.Lon, p.Name, Math.Round(p.LegKm, 3), Math.Round(p.CumulativeKm, 3), p.Uri,
                    entries != null && i < entries.Count ? entries[i].Signature : "",
                    entries != null && i < entries.Count ? entries[i].Track : "",
                }));
                label = JsonSerializer.Serialize($"{route.DistanceKm:F1} km by rail");
            }

            string html = @"<!DOCTYPE html><html><head><meta charset='utf-8'>
<link rel='stylesheet' href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'/>
<script src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'></script>
<style>html,body,#map{height:100%;margin:0}
#spin{position:absolute;top:0;left:0;right:0;bottom:0;z-index:2000;background:rgba(255,255,255,.6);display:none;align-items:center;justify-content:center}
#spin .card{width:420px;padding:14px 16px 12px;background:#fff;border:1px solid #222;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.35);
  font:14px sans-serif;color:#222;text-align:center}
#spin .scene{overflow:hidden;margin-bottom:6px;line-height:0}
#spin .sl,#spin .tf{animation:run 1.6s linear infinite;opacity:0}
#spin .tf{animation-duration:3.2s}
@keyframes run{
0%{opacity:0;transform:translate(calc(200px + 1px*var(--k)*var(--s)*0),112px) scale(.04)}
10%{opacity:1;transform:translate(calc(200px + 1px*var(--k)*var(--s)*.01),112.8px) scale(.04)}
20%{transform:translate(calc(200px + 1px*var(--k)*var(--s)*.04),115.1px) scale(.06)}
30%{transform:translate(calc(200px + 1px*var(--k)*var(--s)*.09),119px) scale(.09)}
40%{transform:translate(calc(200px + 1px*var(--k)*var(--s)*.16),124.5px) scale(.16)}
50%{transform:translate(calc(200px + 1px*var(--k)*var(--s)*.25),131.5px) scale(.25)}
60%{transform:translate(calc(200px + 1px*var(--k)*var(--s)*.36),140px) scale(.36)}
70%{transform:translate(calc(200px + 1px*var(--k)*var(--s)*.49),150px) scale(.49)}
80%{transform:translate(calc(200px + 1px*var(--k)*var(--s)*.64),162px) scale(.64)}
90%{transform:translate(calc(200px + 1px*var(--k)*var(--s)*.81),175px) scale(.81)}
100%{opacity:1;transform:translate(calc(200px + 1px*var(--k)*var(--s)),190px) scale(1)}}
#spin .sl{--k:0;--s:0}
@keyframes sway{from{transform:translate(-.4px,0)}to{transform:translate(.4px,.4px)}}
#spin .loco{animation:sway .18s ease-in-out infinite alternate}
@keyframes lamp{50%{opacity:.45}}
#spin .lamp{animation:lamp 1.2s ease-in-out infinite}
</style></head><body><div id='map'></div>
<div id='spin'><div class='card'><div class='scene'>
<svg width='400' height='160' viewBox='0 30 400 160'>
<path d='M0 108 L40 96 L70 100 L105 88 L140 100 L170 104 L178 108 Z' fill='#fff' stroke='#000' stroke-width='2'/>
<path d='M222 108 L240 96 L262 88 L285 78 L300 90 L325 82 L360 96 L400 92 V108 Z' fill='#fff' stroke='#000' stroke-width='2'/>
<path d='M250 108 L275 96 L290 90 L305 100 L330 108 Z' fill='#000'/><path d='M60 108 L90 100 L120 108 Z' fill='#000'/>
<rect x='0' y='111' width='400' height='2.5' fill='#000'/>
<g fill='#000'><circle cx='30' cy='125' r='1.3'/><circle cx='70' cy='135' r='1.3'/><circle cx='110' cy='122' r='1'/><circle cx='320' cy='124' r='1.3'/><circle cx='360' cy='140' r='1.3'/><circle cx='290' cy='132' r='1'/></g>
<g fill='#000'><rect class='sl' x='-100' y='-3.5' width='200' height='7' style='animation-delay:0s'/><rect class='sl' x='-100' y='-3.5' width='200' height='7' style='animation-delay:-.2s'/><rect class='sl' x='-100' y='-3.5' width='200' height='7' style='animation-delay:-.4s'/><rect class='sl' x='-100' y='-3.5' width='200' height='7' style='animation-delay:-.6s'/><rect class='sl' x='-100' y='-3.5' width='200' height='7' style='animation-delay:-.8s'/><rect class='sl' x='-100' y='-3.5' width='200' height='7' style='animation-delay:-1s'/><rect class='sl' x='-100' y='-3.5' width='200' height='7' style='animation-delay:-1.2s'/><rect class='sl' x='-100' y='-3.5' width='200' height='7' style='animation-delay:-1.4s'/></g>
<g fill='#fff' stroke='#000' stroke-width='1'><polygon points='196,112 198.5,112 123,190 111,190'/><polygon points='201.5,112 204,112 289,190 277,190'/></g>
<g fill='#000'>
<path class='tf' style='--k:-190;--s:1;animation-delay:0s' d='M-7 0 L-4 -11 L-1 0 L2 -14 L5 0 L8 -9 L9 0Z'/>
<path class='tf' style='--k:-120;--s:1;animation-delay:-1.1s' d='M-7 0 L-4 -11 L-1 0 L2 -14 L5 0 L8 -9 L9 0Z'/>
<path class='tf' style='--k:-230;--s:1;animation-delay:-2.2s' d='M-7 0 L-4 -11 L-1 0 L2 -14 L5 0 L8 -9 L9 0Z'/>
<path class='tf' style='--k:170;--s:1;animation-delay:-.5s' d='M-7 0 L-4 -11 L-1 0 L2 -14 L5 0 L8 -9 L9 0Z'/>
<path class='tf' style='--k:110;--s:1;animation-delay:-1.6s' d='M-7 0 L-4 -11 L-1 0 L2 -14 L5 0 L8 -9 L9 0Z'/>
<path class='tf' style='--k:220;--s:1;animation-delay:-2.7s' d='M-7 0 L-4 -11 L-1 0 L2 -14 L5 0 L8 -9 L9 0Z'/>
</g>
<g class='loco'>
<path d='M178 112 V62 Q178 46 190 46 H210 Q222 46 222 62 V112 Z' fill='#000'/>
<rect x='195' y='41' width='10' height='5' rx='1' fill='#000'/><rect x='197' y='42.5' width='6' height='2' fill='#fff'/>
<rect x='186' y='53' width='28' height='24' rx='2' fill='#000' stroke='#fff' stroke-width='1.4'/>
<rect x='189' y='56' width='22' height='18' fill='#222'/><line x1='200' y1='56' x2='200' y2='74' stroke='#fff' stroke-width='1'/>
<g stroke='#fff' stroke-width='1'><line x1='180' y1='60' x2='185' y2='60'/><line x1='180' y1='64' x2='185' y2='64'/><line x1='180' y1='68' x2='185' y2='68'/><line x1='215' y1='60' x2='220' y2='60'/><line x1='215' y1='64' x2='220' y2='64'/><line x1='215' y1='68' x2='220' y2='68'/></g>
<rect x='181' y='82' width='38' height='3' fill='#fff'/>
<circle class='lamp' cx='186' cy='92' r='2.4' fill='#fff'/><circle class='lamp' cx='214' cy='92' r='2.4' fill='#fff'/><circle cx='200' cy='94' r='2' fill='#fff'/>
<rect x='181' y='101' width='7' height='4' fill='#fff'/><rect x='212' y='101' width='7' height='4' fill='#fff'/>
<rect x='188' y='106' width='24' height='6' fill='#000' stroke='#fff' stroke-width='.8'/>
</g>
</svg></div>Drawing the rail route...</div></div><script>
function showSpinner(){document.getElementById('spin').style.display='flex';}
function hideSpinner(){document.getElementById('spin').style.display='none';}
// Roughly the area of the ERA member states (Europe); panning and zooming out are limited to it.
var bounds=L.latLngBounds([34,-25],[72,45]);
var map=L.map('map',{maxBounds:bounds,maxBoundsViscosity:1.0,minZoom:4}).setView([50,10],4);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',{maxZoom:18,maxNativeZoom:16,minZoom:4,bounds:bounds,attribution:'Tiles &copy; Esri'}).addTo(map);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',{maxZoom:18,maxNativeZoom:16,minZoom:4,bounds:bounds}).addTo(map);
var places=" + places + @", pts=" + points + @", allpts=" + allPoints + @", label=" + label + @", extra=" + extraPoints + @";
var usedExtra={}, osm=[], finalPass=true, guessOf=null, ptLayer=L.layerGroup().addTo(map), nearLayer=L.layerGroup().addTo(map);
// Lower-case, accent-free name without a trailing central-station marker, so 'Lund c' matches 'Lund Central'.
function nameKey(s){
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ')
    .replace(/\s+/g,' ').trim().replace(/ (c|central|centralstation|hbf|hb)$/,'');
}
// Railway stations, halts and yards within 400 m of the drawn track (one Overpass request per 100 track points).
async function osmStations(line){
  var thin=[], last=null;
  line.forEach(function(c){if(!last||map.distance(last,c)>1500){thin.push(c);last=c;}});
  var out=[];
  for(var s=0;s<thin.length;s+=99){
    var part=thin.slice(s,s+100); if(part.length<2) break;
    var q='[out:json][timeout:60];node(around:400,'+part.map(function(c){return c[0].toFixed(5)+','+c[1].toFixed(5);}).join(',')+')'
      +'[railway~""^(station|halt|yard|stop|service_station|junction)$""][name];out body;';
    // Several mirrors: some are blocked or too slow behind corporate proxies.
    var mirrors=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass.private.coffee/api/interpreter'];
    for(var mi=0;mi<mirrors.length;mi++){
      try{
        var ctl=new AbortController(), tm=setTimeout(function(){ctl.abort();},20000);
        var r=await fetch(mirrors[mi],{method:'POST',body:'data='+encodeURIComponent(q),signal:ctl.signal,
          headers:{'Content-Type':'application/x-www-form-urlencoded'}});
        clearTimeout(tm);
        if(!r.ok) continue;
        var j=await r.json();
        j.elements.forEach(function(e){out.push([e.lat,e.lon,e.tags.name]);});
        break;
      }catch(e){}
    }
  }
  return out;
}
// Place search: Nominatim first, Photon (also OpenStreetMap data) when Nominatim is blocked or fails.
// Returns a list of [lat,lon], or null when no service could be reached. box = [minLon,minLat,maxLon,maxLat] or null.
async function geoSearch(q,box,cc){
  try{
    var u='https://nominatim.openstreetmap.org/search?format=json&limit=10&q='+encodeURIComponent(q)
      +(box?'&bounded=1&viewbox='+box[0]+','+box[3]+','+box[2]+','+box[1]:'')+(cc?'&countrycodes='+cc.toLowerCase():'');
    var r=await fetch(u);
    if(r.ok) return (await r.json()).map(function(x){return [parseFloat(x.lat),parseFloat(x.lon)];});
  }catch(e){}
  try{
    var u2='https://photon.komoot.io/api/?limit=10&q='+encodeURIComponent(q)+(box?'&bbox='+box.join(','):'');
    var r2=await fetch(u2);
    if(r2.ok) return (await r2.json()).features.filter(function(f){
      return !cc||!f.properties.countrycode||f.properties.countrycode.toLowerCase()==cc.toLowerCase();
    }).map(function(f){return [f.geometry.coordinates[1],f.geometry.coordinates[0]];});
  }catch(e){}
  return null;
}
// Operational points with ERA coordinates that the drawn track passes (within 300 m) but that are not part of the ERA section chain.
function plotNearby(line){
  nearLayer.clearLayers();
  if(!extra.length||line.length<2) return;
  var Z=15, proj=line.map(function(c){return map.project(L.latLng(c[0],c[1]),Z);});
  var lo=[1e9,1e9], hi=[-1e9,-1e9];
  line.forEach(function(c){lo[0]=Math.min(lo[0],c[0]);lo[1]=Math.min(lo[1],c[1]);hi[0]=Math.max(hi[0],c[0]);hi[1]=Math.max(hi[1],c[1]);});
  var known={}; allpts.forEach(function(p){known[p[5]]=1;});
  var pad=0.01, n=0;
  extra.forEach(function(e){
    if(known[e[3]]||usedExtra[e[3]]||e[0]<lo[0]-pad||e[0]>hi[0]+pad||e[1]<lo[1]-pad||e[1]>hi[1]+pad) return;
    var pp=map.project(L.latLng(e[0],e[1]),Z), mpp=156543.03*Math.cos(e[0]*Math.PI/180)/Math.pow(2,Z), lim=300/mpp, best=1e18;
    for(var i=1;i<proj.length&&best>lim;i++){
      var d=L.LineUtil.pointToSegmentDistance(pp,proj[i-1],proj[i]); if(d<best) best=d;
    }
    if(best>lim) return;
    n++;
    L.circleMarker([e[0],e[1]],{radius:4,color:'#2a6fdb',weight:2,fillColor:'white',fillOpacity:1}).addTo(nearLayer)
      .bindTooltip(e[2]+'<br>on the drawn track, not in the ERA section chain');
  });
}
// Points still without coordinates are looked up by name with Nominatim, restricted to the area of the drawn track and
// accepted only when the hit lies within 2.5 km of the track. Runs in the background (1 request per second) and
// redraws as results arrive; hits and misses are cached in localStorage.
async function geocodeMissing(line){
  var lo=[1e9,1e9], hi=[-1e9,-1e9];
  line.forEach(function(c){lo[0]=Math.min(lo[0],c[0]);lo[1]=Math.min(lo[1],c[1]);hi[0]=Math.max(hi[0],c[0]);hi[1]=Math.max(hi[1],c[1]);});
  var Z=15, proj=line.map(function(c){return map.project(L.latLng(c[0],c[1]),Z);});
  function trackDist(ll){
    var pp=map.project(L.latLng(ll[0],ll[1]),Z), mpp=156543.03*Math.cos(ll[0]*Math.PI/180)/Math.pow(2,Z), d=1e18;
    for(var i=1;i<proj.length;i++){var x=L.LineUtil.pointToSegmentDistance(pp,proj[i-1],proj[i]); if(x<d) d=x;}
    return d*mpp;
  }
  var hits=0;
  for(var i=0;i<allpts.length;i++){
    var p=allpts[i];
    if(p[0]!=null) continue;
    var g=guessOf?guessOf(p):[(lo[0]+hi[0])/2,(lo[1]+hi[1])/2];
    var key='wechselwerkgeo3|'+nameKey(p[2])+'|'+g[0].toFixed(1)+','+g[1].toFixed(1), res=null, cached=false;
    try{var cv=localStorage.getItem(key); if(cv!==null){cached=true; res=JSON.parse(cv);}}catch(e){}
    if(!cached){
      var base=nameKey(p[2]), variants=[p[2],base+' station',base], reached=false;
      var box=[g[1]-1,g[0]-0.6,g[1]+1,g[0]+0.6];
      for(var vi=0;vi<variants.length&&!res;vi++){
        var rr=await geoSearch(variants[vi],box,null), bd=1e18;
        if(rr){
          reached=true;
          rr.forEach(function(ll){
            var d=trackDist(ll);
            if(d<=2500&&d<bd){bd=d;res=ll;}
          });
        }
        await new Promise(function(z){setTimeout(z,1100);});
      }
      // Do not cache a miss when no search service could be reached.
      if(res||reached){try{localStorage.setItem(key,JSON.stringify(res));}catch(e){}}
    }
    if(res){p[0]=res[0];p[1]=res[1];p[8]='geo';hits++; if(hits%4==0) placePoints(line);}
  }
  if(hits){placePoints(line);plotNearby(line);}
}
async function geocode(p){
  // Prefer an OpenStreetMap railway station/halt with exactly this name in the country: the router needs a point on the rail net.
  var n=p.name.replace(/[^\p{L}\p{N} .\-]/gu,'.');
  var els=await overpass('[out:json][timeout:25];area[""ISO3166-1""=""'+p.country+'""]->.a;node(area.a)[railway~""^(station|halt|stop|yard)$""][name~""^'+n+'$"",i];out body;');
  if(els&&els.length){
    var st=els.filter(function(e){return e.tags.railway=='station';});
    var e0=(st.length?st:els)[0];
    return [e0.lat,e0.lon];
  }
  // Photon restricted to railway stations / halts.
  for(var ti=0;ti<2;ti++){
    try{
      var pr=await fetch('https://photon.komoot.io/api/?limit=10&q='+encodeURIComponent(p.name)+'&osm_tag='+(ti==0?'railway:station':'railway:halt'));
      if(!pr.ok) continue;
      var fs=(await pr.json()).features.filter(function(f){return f.properties.countrycode&&f.properties.countrycode.toLowerCase()==p.country.toLowerCase();});
      var exact=fs.filter(function(f){return nameKey(f.properties.name||'')==nameKey(p.name);});
      var f0=(exact.length?exact:fs)[0];
      if(f0) return [f0.geometry.coordinates[1],f0.geometry.coordinates[0]];
    }catch(e){}
  }
  var r=await geoSearch(p.name+' station',null,p.country);
  if(!r||!r.length) r=await geoSearch(p.name,null,p.country);
  return r&&r.length?r[0]:null;
}
async function overpass(q){
  var mirrors=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass.private.coffee/api/interpreter'];
  for(var mi=0;mi<mirrors.length;mi++){
    try{
      var ctl=new AbortController(), tm=setTimeout(function(){ctl.abort();},10000);
      var r=await fetch(mirrors[mi],{method:'POST',body:'data='+encodeURIComponent(q),signal:ctl.signal,
        headers:{'Content-Type':'application/x-www-form-urlencoded'}});
      clearTimeout(tm);
      if(r.ok) return (await r.json()).elements;
    }catch(e){}
  }
  return null;
}
// Nearest railway station, halt or stop within 8 km, or null.
async function snapToRail(ll){
  var els=await overpass('[out:json][timeout:25];node(around:8000,'+ll[0].toFixed(5)+','+ll[1].toFixed(5)+')[railway~""^(station|halt|stop)$""];out body;');
  if(!els||!els.length) return null;
  var best=null,bd=1e18;
  els.forEach(function(e){var d=map.distance(ll,[e.lat,e.lon]); if(d<bd){bd=d;best=[e.lat,e.lon];}});
  return best;
}
function note(text){
  var c=L.control({position:'bottomleft'});
  c.onAdd=function(){var d=L.DomUtil.create('div');d.style.cssText='background:white;padding:6px 10px;border:1px solid #c00;font:13px sans-serif;max-width:480px';
    d.textContent=text;return d;};
  c.addTo(map);
}
// Follows the real tracks using the OpenRailRouting service (OpenStreetMap railway data).
function dbg(m){try{window.chrome.webview.postMessage(JSON.stringify({log:m}));}catch(e){}}
var lastBad=-1;
async function railRoute(wps,quiet){
  var u='https://routing.openrailrouting.org/route?profile=all_tracks&points_encoded=false'
    +wps.map(function(w){return '&point='+w[0].toFixed(5)+','+w[1].toFixed(5);}).join('');
  lastBad=-1;
  // Network errors, rate limiting (429) and server errors (5xx) are retried; a real 'no route' answer (4xx) is not.
  for(var attempt=0;attempt<3;attempt++){
    try{
      var resp=await fetch(u);
      if(resp.status==429||resp.status>=500){if(!quiet)dbg('rail router HTTP '+resp.status+', retrying');await new Promise(function(z){setTimeout(z,1500*(attempt+1));});continue;}
      var r=await resp.json();
      if(r.paths&&r.paths.length){
        return {line:r.paths[0].points.coordinates.map(function(c){return [c[1],c[0]];}),km:r.paths[0].distance/1000};
      }
      var mm=/Cannot find point (\d+)/.exec(r.message||''); if(mm) lastBad=+mm[1];
      if(!quiet) dbg('rail router HTTP '+resp.status+' for '+wps.length+' waypoints: '+(r.message||JSON.stringify(r).slice(0,200)));
      return null;
    }catch(e){if(!quiet)dbg('rail router request failed: '+e+' ('+wps.length+' waypoints)');await new Promise(function(z){setTimeout(z,1500*(attempt+1));});}
  }
  return null;
}
// When the router cannot locate an end point on the rail net, tries points in growing rings around it (400 m - 5 km).
async function probeRoute(a,b){
  var cur=[a,b], radii=[400,1000,2500,5000];
  for(var round=0;round<2;round++){
    var r=await railRoute(cur,true); if(r) return r;
    var i=lastBad; if(i<0||i>1) return null;
    var fixed=false;
    for(var ri=0;ri<radii.length&&!fixed;ri++) for(var k=0;k<8&&!fixed;k++){
      var ang=k*Math.PI/4, d=radii[ri]/111320;
      var trial=cur.slice();
      trial[i]=[cur[i][0]+d*Math.sin(ang),cur[i][1]+d*Math.cos(ang)/Math.cos(cur[i][0]*Math.PI/180)];
      var r2=await railRoute(trial,true);
      if(r2) return r2;
      if(lastBad>=0&&lastBad!==i){cur=trial;fixed=true;}
    }
    if(!fixed) return null;
  }
  return null;
}
// Points whose RINF coordinates contradict the rail distances (straight-line distance can never exceed the rail
// distance) are treated as erroneous: a point is kept when it is consistent with most of the other points.
function splitConsistent(){
  var ok=[], bad=[];
  pts.forEach(function(p,i){
    var agree=0,total=0;
    pts.forEach(function(q,j){
      if(i==j) return;
      total++;
      if(map.distance([p[0],p[1]],[q[0],q[1]])<=Math.abs(p[4]-q[4])*1000*1.1+300) agree++;
    });
    if(total==0||agree*2>=total) ok.push(p); else bad.push(p);
  });
  return {ok:ok,bad:bad};
}
// Routes a list of waypoints. If the router rejects them, the list is split in half and each half is retried, so a
// bad point only breaks its own hop, for which no track is drawn (never a straight line) and a notice is shown.
async function routeSeg(w){
  var r=await railRoute(w.map(function(x){return x.ll;}));
  if(r) return [{line:r.line,ok:true,from:w[0].name,to:w[w.length-1].name}];
  if(w.length<=2){
    // A point that is not on the rail net is moved to the nearest station and routed once more.
    var a=await snapToRail(w[0].ll), b=await snapToRail(w[w.length-1].ll);
    if(a&&b){
      var r2=await railRoute([a,b]);
      if(r2) return [{line:r2.line,ok:true,from:w[0].name,to:w[w.length-1].name}];
    }
    var r3=await probeRoute(w[0].ll,w[w.length-1].ll);
    if(r3) return [{line:r3.line,ok:true,from:w[0].name,to:w[w.length-1].name}];
    return [{line:[],ok:false,from:w[0].name,to:w[w.length-1].name}];
  }
  var m=w.length>>1;
  return (await routeSeg(w.slice(0,m+1))).concat(await routeSeg(w.slice(m)));
}
(async function(){
  if(!places) return;
  showSpinner();
  var all=[];
  var ends=[];
  for(var i=0;i<places.length;i++){
    var c=await geocode(places[i]);
    // A same-named point with ERA coordinates is more reliable than a free-text name search.
    try{
      var k=nameKey(places[i].name), cand=extra.filter(function(e){return nameKey(e[2])==k;});
      if(cand.length){
        var best=cand[0];
        if(c) cand.forEach(function(e){if(map.distance(c,[e[0],e[1]])<map.distance(c,[best[0],best[1]])) best=e;});
        if(!c||map.distance(c,[best[0],best[1]])>3000) c=[best[0],best[1]];
      }
    }catch(e){}
    if(!c){
      var ep=i==0?allpts[0]:allpts[allpts.length-1];
      if(ep&&ep[0]!=null) c=[ep[0],ep[1]];
    }
    if(!c){
      var nf=L.control({position:'bottomleft'});
      nf.onAdd=function(){var d=L.DomUtil.create('div');d.style.cssText='background:white;padding:6px 10px;border:1px solid #c00;font:13px sans-serif';
        d.textContent='No map position found for '+places[i].name+', so no rail route can be drawn.';return d;};
      nf.addTo(map);
    }
    dbg('end point '+places[i].name+' ('+places[i].country+') -> '+(c?c[0].toFixed(5)+','+c[1].toFixed(5):'not found'));
    if(c){ends.push(c);L.marker(c).addTo(map).bindPopup(places[i].name+'<br>'+label);}
  }
  if(ends.length==2){
    var sp=splitConsistent();
    sp.bad.forEach(function(p){
      L.circleMarker([p[0],p[1]],{radius:6,color:'orange',weight:2,fillColor:'white',fillOpacity:1}).addTo(map)
        .bindTooltip(p[2]+': RINF coordinates inconsistent with the rail distance, ignored');
    });
    var wps=[{ll:ends[0],name:places[0].name}].concat(
      sp.ok.map(function(p){return {ll:[p[0],p[1]],name:p[2]};}),
      [{ll:ends[1],name:places[1].name}]);
    var line=[], failed=0, missing=[];
    // Windows of 12 waypoints (overlapping by one) keep each request small.
    for(var s=0;s<wps.length-1;s+=11){
      var pieces=await routeSeg(wps.slice(s,Math.min(s+12,wps.length)));
      pieces.forEach(function(pc){
        line=line.concat(pc.line);
        if(pc.ok) L.polyline(pc.line,{color:'red',weight:4}).addTo(map).bindTooltip(label+' (ERA); '+pc.from+' - '+pc.to,{sticky:true});
        else{failed++;missing.push(pc.from+' - '+pc.to);}
      });
    }
    if(failed) note('The rail net could not be connected for: '+missing.join('; ')+'. No track is drawn for these parts.');
    all=all.concat(line);
    placePoints(line.length?line:null);
    try{plotNearby(line);}catch(e){}
    hideSpinner();
    // Refine positions with OpenStreetMap stations once they arrive; the points are already visible by now.
    try{
      if(line.length>1){
        osm=await osmStations(line);
        if(osm.length){placePoints(line);plotNearby(line);}
        await geocodeMissing(line);
      }
    }catch(e){}
    finalPass=true;
    placePoints(line.length?line:null);
  }else placePoints(null);
  all=all.concat(ends);
  if(all.length>1) map.fitBounds(all,{padding:[40,40]});
  else if(all.length==1) map.setView(all[0],9);
})().then(hideSpinner,hideSpinner);

// Draws every operational point of the route. Points without coordinates in ERA are placed on the track line
// by their ERA distance from the start, anchored to the points whose coordinates are known (approximate position).
function placePoints(line){
  ptLayer.clearLayers();
  if(!allpts.length) return;
  var cum=[0], L2=0;
  if(line) for(var i=1;i<line.length;i++){L2+=map.distance(line[i-1],line[i]);cum.push(L2);}
  function nearestDist(ll){var b=0,bd=1e18;for(var i=0;i<line.length;i++){var d=map.distance(ll,line[i]);if(d<bd){bd=d;b=i;}}return cum[b];}
  function at(d){
    var lo=0,hi=cum.length-1;
    while(lo<hi-1){var m=(lo+hi)>>1;if(cum[m]<=d)lo=m;else hi=m;}
    var f=cum[hi]>cum[lo]?(d-cum[lo])/(cum[hi]-cum[lo]):0;
    return [line[lo][0]+(line[hi][0]-line[lo][0])*f,line[lo][1]+(line[hi][1]-line[lo][1])*f];
  }
  var anchors=[];
  function buildAnchors(){
    anchors=[];
    if(!line) return;
    var total=allpts[allpts.length-1][4];
    anchors.push([0,0]);
    allpts.forEach(function(p){
      if(p[0]!=null){var d=nearestDist([p[0],p[1]]);if(d>=anchors[anchors.length-1][1])anchors.push([p[4],d]);}
    });
    anchors.push([total,L2]);
  }
  function approxPos(p){
    var a=anchors[0],b=anchors[anchors.length-1];
    for(var i=0;i<anchors.length-1;i++){if(p[4]>=anchors[i][0]&&p[4]<=anchors[i+1][0]){a=anchors[i];b=anchors[i+1];break;}}
    var f=b[0]>a[0]?(p[4]-a[0])/(b[0]-a[0]):0;
    return at(a[1]+(b[1]-a[1])*f);
  }
  buildAnchors();
  guessOf=approxPos;
  // Points without ERA coordinates: use a same-named operational point that has coordinates, lies on the drawn track
  // (within 500 m) and is near the interpolated position. This is far more accurate than interpolation alone.
  if(line&&extra.length){
    var byName={};
    extra.forEach(function(e){var k=e[2].toLowerCase();(byName[k]=byName[k]||[]).push(e);});
    var Z=15, proj=line.map(function(c){return map.project(L.latLng(c[0],c[1]),Z);});
    var matched=false;
    allpts.forEach(function(p){
      if(p[0]!=null) return;
      var cands=byName[String(p[2]).toLowerCase()]; if(!cands) return;
      var guess=approxPos(p), best=null, bd=1e18;
      cands.forEach(function(e){
        if(map.distance(guess,[e[0],e[1]])>80000) return;
        var pp=map.project(L.latLng(e[0],e[1]),Z), lim=500/(156543.03*Math.cos(e[0]*Math.PI/180)/Math.pow(2,Z)), d=1e18;
        for(var i=1;i<proj.length&&d>lim;i++){var x=L.LineUtil.pointToSegmentDistance(pp,proj[i-1],proj[i]); if(x<d) d=x;}
        if(d<=lim&&d<bd){bd=d;best=e;}
      });
      if(best){p[0]=best[0];p[1]=best[1];p[8]='name';usedExtra[best[3]]=1;matched=true;}
    });
    if(matched) buildAnchors();
  }
  // Still without coordinates: match by name against OpenStreetMap railway stations, halts and yards along the track.
  if(line&&osm.length){
    var osmBy={};
    osm.forEach(function(o){var k=nameKey(o[2]);(osmBy[k]=osmBy[k]||[]).push(o);});
    var matched2=false;
    allpts.forEach(function(p){
      if(p[0]!=null) return;
      var cands=osmBy[nameKey(p[2])]; if(!cands) return;
      var guess=approxPos(p), best=null, bd=1e18;
      cands.forEach(function(o){var d=map.distance(guess,[o[0],o[1]]); if(d<bd){bd=d;best=o;}});
      if(best){p[0]=best[0];p[1]=best[1];p[8]='osm';matched2=true;}
    });
    if(matched2) buildAnchors();
  }
  allpts.forEach(function(p){
    var pos=p[0]!=null?[p[0],p[1]]:null, approx=false;
    if(!pos&&line){if(!finalPass) return; pos=approxPos(p);approx=true;}
    if(!pos) return;
    var m=L.circleMarker(pos,{radius:5,color:approx?'#888':'firebrick',weight:2,fillColor:'white',fillOpacity:1}).addTo(ptLayer);
    m.bindTooltip((p[6]?p[6]+'  ':'')+p[2]+(p[7]?'<br>'+p[7]:'')+'<br>'+p[4]+' km'+(approx?' (position approximate)':'')+(p[8]=='name'?' (position of the same-named point in ERA)':'')+(p[8]=='osm'?' (position from OpenStreetMap station of the same name)':'')+(p[8]=='geo'?' (position found by name search along the track)':''));
    m.on('click',function(){window.chrome.webview.postMessage(JSON.stringify({uri:p[5]}));});
  });
}
</script></body></html>";
            // NavigateToString gives the page no Referer, which OSM's tile servers block (HTTP 403).
            // Serving it from a virtual https host makes the browser send a proper Referer.
            Directory.CreateDirectory(_mapFolder);
            File.WriteAllText(Path.Combine(_mapFolder, "map.html"), html);
            MapView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                MapHost, _mapFolder, Microsoft.Web.WebView2.Core.CoreWebView2HostResourceAccessKind.Allow);
            MapView.CoreWebView2.Navigate($"https://{MapHost}/map.html?t={DateTime.Now.Ticks}");
        }

        private const string MapHost = "allwechselwerk.local";
        private readonly string _mapFolder = Path.Combine(Path.GetTempPath(), "AllEuropeanWechselwerkMap");

        // ERA uses ISO 3166 alpha-3 country codes; Nominatim wants alpha-2.
        private static string ToIso2(string alpha3) => CountryTree.FindRegion(alpha3)?.TwoLetterISORegionName ?? alpha3;
    }

    /// <summary>
    /// Two-level tree: countries as roots, operational points as children. Only the expanded country's
    /// points exist as UI items (and are read from the JSON cache on demand); opening another country
    /// collapses the previous one and discards its items.
    /// </summary>
    public class CountryTree
    {
        private readonly TreeView _tree;
        private readonly EraGraphClient _era;
        private readonly Action<Destination> _onPick;

        public CountryTree(TreeView tree, EraGraphClient era, Action<Destination> onPick)
        {
            _tree = tree;
            _era = era;
            _onPick = onPick;
            _tree.Items.Clear();
            foreach (var (code, count) in era.CountryCounts)
            {
                var item = new TreeViewItem { Header = $"{CountryName(code)} ({count})", Tag = code };
                item.Items.Add(new TreeViewItem { Header = "..." });
                item.Expanded += OnExpanded;
                item.Collapsed += OnCollapsed;
                _tree.Items.Add(item);
            }
            _tree.SelectedItemChanged += (_, e) =>
            {
                if (e.NewValue is TreeViewItem { Tag: Destination d }) _onPick(d);
            };
        }

        private void OnExpanded(object sender, RoutedEventArgs e)
        {
            if (e.OriginalSource != sender) return;
            var item = (TreeViewItem)sender;

            foreach (TreeViewItem other in _tree.Items)
                if (!ReferenceEquals(other, item) && other.IsExpanded) other.IsExpanded = false;

            item.Items.Clear();
            foreach (var d in _era.ReadCountry((string)item.Tag))
                item.Items.Add(new TreeViewItem { Header = d.Name, Tag = d });
        }

        private static void OnCollapsed(object sender, RoutedEventArgs e)
        {
            if (e.OriginalSource != sender) return;
            var item = (TreeViewItem)sender;
            item.Items.Clear();
            item.Items.Add(new TreeViewItem { Header = "..." });
        }

        private static string CountryName(string alpha3) => FindRegion(alpha3) is { } r ? $"{r.EnglishName} [{alpha3}]" : alpha3;

        public static RegionInfo? FindRegion(string alpha3)
        {
            foreach (var culture in CultureInfo.GetCultures(CultureTypes.SpecificCultures))
            {
                try
                {
                    var region = new RegionInfo(culture.Name);
                    if (region.ThreeLetterISORegionName.Equals(alpha3, StringComparison.OrdinalIgnoreCase)) return region;
                }
                catch (ArgumentException) { }
            }
            return null;
        }
    }
}
