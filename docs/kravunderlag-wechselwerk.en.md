# All European Wechselwerk – summary and requirements

[Svensk version](kravunderlag-wechselwerk.md)

**Status:** first draft (2026-12-22), derived from the existing code. The requirements have not been reviewed. The principles behind them are in [designprinciper.en.md](designprinciper.en.md).

All European Wechselwerk finds the shortest rail route between two operational points in ERA's open register of infrastructure (RINF). It shows the route on a map and a timeline and exports draft route books.

## 1. Model and scope

The rail network is a graph. Operational points are nodes and sections of line are edges with a length in kilometres. Shortest means **the smallest sum of registered section lengths**.

The result does not say that a particular train can or may run the route. The search does not consider:

- track gauge, electrification, loading gauge, axle load or train protection systems
- running direction, switches or whether the train must reverse
- speed, travel time, capacity or timetable
- track works, closures and temporary speed restrictions

The app is not a system for train operation. An exported route book is a draft that must be completed and reviewed before it is used in operation.

## 2. Users and needs

The roles are assumptions to be confirmed (section 7).

| Role | Needs |
|---|---|
| The person who produces route books at a railway undertaking | A structured draft, and a list of what must be requested from the infrastructure manager |
| The person who works with infrastructure data | See what RINF contains for a real route, and where data is missing or contradictory |
| The interested individual | See how two places in Europe are connected by rail |

## 3. Decisions in the current solution

1. **Static web app.** Everything runs in the browser and is published on GitHub Pages. No login and no server of its own.
2. **Published cache.** RINF data is stored as JSON in `AllEuropeanWechselwerk/Data` and shared with the WPF app. A GitHub Actions workflow refreshes it every week.
3. **Own refresh in the browser.** *Refresh from ERA* saves in the browser (IndexedDB) on the published site. *Use published cache* goes back.
4. **Border crossings.** Operational points that share a reference border point are linked at distance zero, so that a route can run between countries.
5. **The same name in the same country is one choice.** The search uses the operational point that gives the shortest route.
6. **The map follows real tracks** through OpenRailRouting. ERA's distances apply; the line on the map is an illustration.
7. **Missing coordinates** are looked up in order: same name in ERA, OpenStreetMap stations by the track, name search and finally interpolation. The source is shown.
8. **Two exports.** Word for reading and editing. JSON and HTML according to TSI OPE, Appendix D2.
9. **The WPF app remains** as origin and reference. The requirements here apply to the web app.

## 4. Requirements in Gherkin

A requirement is one sentence with an id. The scenarios below it show that it holds. The id is kept even if the text changes, and is put first in the name of the test when a test is written or updated.

| Tag | Meaning |
|---|---|
| `@tested` | Built, and at least one existing unit test covers the core of the scenario |
| `@built` | Built according to the code, without an automated test |
| `@later` | Not built |

### WW-PICK: choose start and destination

**The user chooses start and destination by opening a country and selecting an operational point.**

```gherkin
Feature: Choose start and destination
  @WW-PICK-1 @built
  Scenario: Select an operational point
    Given data is loaded
    When the user opens a country in the From tree and clicks an operational point
    Then the operational point and the country code are shown after From
    And the operational point is highlighted in the tree

  @WW-PICK-2 @built
  Scenario: One country at a time is open in each tree
    Given a country is open in the tree
    When the user opens another country in the same tree
    Then the first country closes

  @WW-PICK-3 @built
  Scenario: Searching requires both start and destination
    Given only the start is chosen
    Then Find shortest route is disabled

  @WW-PICK-4 @tested
  Scenario: Find an operational point by typing
    When the user types at least two characters in the search field of the tree
    Then operational points in all countries whose names contain the text are shown
    And the search ignores case and accents

  @WW-PICK-5 @built
  Scenario: Reverse the direction
    Given start and destination are chosen
    When the user swaps them
    Then the start is the previous destination and the destination the previous start
```

### WW-ROUTE: find the shortest route

**The app shows the route with the smallest total registered section length, or says that no route exists.**

```gherkin
Feature: Shortest route
  @WW-ROUTE-1 @tested
  Scenario: The shortest route is chosen
    Given there are several routes between start and destination
    When the user searches
    Then the route with the smallest sum of section lengths is shown

  @WW-ROUTE-2 @tested
  Scenario: The route crosses a national border
    Given two countries each have an operational point with the same reference border point
    When the user searches between the countries
    Then the route can pass through the border point
    And the transition between the two operational points is 0 km

  @WW-ROUTE-3 @tested
  Scenario: Several operational points with the same name
    Given the chosen name matches several operational points in the country
    When the user searches
    Then the one that gives the shortest route is used

  @WW-ROUTE-4 @built
  Scenario: No route exists
    Given start and destination are not connected in ERA's data
    When the user searches
    Then the status line says that no connected route was found
    And no route is shown

  @WW-ROUTE-5 @built
  Scenario: The scope is visible with the result
    When a route is shown
    Then it is clear that it is the shortest by distance and has not been checked against a particular train

  @WW-ROUTE-6 @later
  Scenario: The route passes through a chosen operational point
    Given the user has chosen a via point
    When the user searches
    Then the route passes through the via point
```

### WW-MAP: the map

**The map shows the route along real tracks and separates certain positions from uncertain ones.**

```gherkin
Feature: The map
  @WW-MAP-1 @built
  Scenario: The route follows the track
    Given the track service finds a path between the points
    When a route is shown
    Then a line is drawn along the tracks between start and destination

  @WW-MAP-2 @built
  Scenario: No straight line as a substitute
    Given part of the route cannot be followed on tracks
    When the route is drawn
    Then no line is drawn for that part
    And a notice on the map says between which places the line is missing

  @WW-MAP-3 @built
  Scenario: Approximate position is stated
    Given an operational point has no coordinates in ERA
    When it is placed on the map
    Then the tooltip says how the position was obtained or that it is approximate

  @WW-MAP-4 @built
  Scenario: An implausible coordinate is not used
    Given an operational point has a coordinate that is inconsistent with the distances along the route
    When the route is drawn
    Then the coordinate is not used to draw the line
    And the point is marked with an explanation

  @WW-MAP-5 @built
  Scenario: A new search replaces the old one
    Given a route is being drawn
    When a new route is found
    Then the first drawing is cancelled
    And only the new route is shown

  @WW-MAP-6 @built
  Scenario: Legend for the map symbols
    When a route is shown
    Then there is a legend for the line and the different points
    And the symbols can be told apart in greyscale
```

### WW-TIME: timeline and details

**The timeline shows the operational points of the route in order, and each one leads to everything RINF has about it.**

```gherkin
Feature: Timeline and details
  @WW-TIME-1 @built
  Scenario: The operational points are shown in order
    When a route is shown
    Then the timeline shows each operational point with name, track and distance from the start

  @WW-TIME-2 @tested
  Scenario: The track through the operational point
    Given the same track exists on the section before and after the operational point
    Then that track is stated
    But if there is no common track, the arrival and departure tracks are stated

  @WW-TIME-3 @built
  Scenario: Open details
    Given ERA can be reached
    When the user clicks an operational point in the timeline or on the map
    Then all its registered properties and values are shown

  @WW-TIME-4 @built
  Scenario: The details cannot be fetched
    Given ERA cannot be reached
    When the user opens the details
    Then the dialog says that they could not be fetched and why
```

### WW-WORD: route book in Word

**The Word export is a draft that can be read and edited without the app.**

```gherkin
Feature: Route book in Word
  @WW-WORD-1 @built
  Scenario: The content
    Given a route is shown
    When the user chooses Export Route Book (Word)
    Then a .docx is downloaded
    And it has a summary, map, line diagram, operational points with tracks, data availability and data per operational point

  @WW-WORD-2 @built
  Scenario: Marked as a draft
    When the document is opened
    Then the title contains "draft"
    And the source, time and disclaimer about the infrastructure manager's responsibility are stated

  @WW-WORD-3 @built
  Scenario: The map image is missing
    Given the map cannot be captured as an image
    When the user exports
    Then the document is created anyway
    And it says that the map image is not available
```

### WW-D2: route book according to Appendix D2

**The D2 export arranges RINF data by the rows of TSI OPE, Appendix D2, and reports the coverage of each row.**

```gherkin
Feature: Route book according to Appendix D2
  @WW-D2-1 @tested
  Scenario: Two files with the same content
    Given a route is shown
    When the user chooses Export D2 Route Book
    Then a JSON file and an HTML file are downloaded

  @WW-D2-2 @tested
  Scenario: Coverage per row
    When the export is complete
    Then each D2 row in the catalogue has the status complete, partial, missing or not fetched
    And the rows in the HTML file are in D2 order

  @WW-D2-3 @tested
  Scenario: The JSON format is stable
    When the JSON file is created
    Then the fields have the same names as in the WPF app's export

  @WW-D2-4 @later
  Scenario: Elements are fetched
    Given RINF has signals, platforms or tunnels on the route
    When the user exports
    Then their D2 values are in the document
    And the rows no longer have the status not fetched

  @WW-D2-5 @later
  Scenario: Quality level per value
    When the export is complete
    Then each value has the level rinf, derived or approximate
```

### WW-DATA: data, refresh and outages

**The search works with the published cache, and an outage is reported as an outage.**

```gherkin
Feature: Data, refresh and outages
  @WW-DATA-1 @tested
  Scenario: Searching without contact with ERA
    Given the cache is loaded
    And ERA cannot be reached
    When the user searches
    Then the shortest route is shown with names from the cache

  @WW-DATA-2 @built
  Scenario: Refresh in the browser
    Given the user is on the published site and ERA can be reached
    When the user chooses Refresh from ERA
    Then the progress is shown
    And the result is saved in this browser
    And Use published cache is shown

  @WW-DATA-3 @tested
  Scenario: The refresh fails
    Given ERA cannot be reached
    When the user chooses Refresh from ERA
    Then the error says that ERA could not be reached and what still works

  @WW-DATA-4 @tested
  Scenario: A fetch error is not missing data
    Given data for an operational point or section could not be fetched
    When the user exports to Word or D2
    Then the data is reported as "could not be fetched"
    And it is not counted as missing or Not registered

  @WW-DATA-5 @later
  Scenario: The age of the data is stated
    When a route is shown or exported
    Then it is clear when the RINF cache was fetched from ERA
```

### WW-A11Y: accessibility

**The main flow can be completed with the keyboard alone, and no information is carried by colour only.**

```gherkin
Feature: Accessibility
  @WW-A11Y-1 @built
  Scenario: The main flow with the keyboard
    When the user chooses start and destination, searches, opens an operational point and exports
    Then every step can be done without a mouse
    And it is always visible where the focus is

  @WW-A11Y-2 @built
  Scenario: The dialog
    Given the details dialog is open
    When the user presses Esc
    Then the dialog closes
    And focus returns to what opened it

  @WW-A11Y-3 @built
  Scenario: Status is read aloud
    When a search completes or fails
    Then a screen reader reads the status line aloud

  @WW-A11Y-4 @built
  Scenario: Contrast
    Then text has at least 4.5:1 and component boundaries at least 3:1 against the background
    And this applies in both the light and the dark theme

  @WW-A11Y-5 @tested
  Scenario: Light and dark theme
    Given the user has not chosen a theme
    When the app opens
    Then the theme follows the system setting
    And the user can change theme with a button, and the choice remains the next time

  @WW-A11Y-6 @built
  Scenario: The export is light in the dark theme
    Given the app is shown in the dark theme
    When the user exports to Word
    Then the map image in the document is light
```

## 5. Other requirements

| Id | Requirement | Status |
|---|---|---|
| WW-NFR-1 | The built app consists of static files and works in a subfolder, as on GitHub Pages. | Built |
| WW-NFR-2 | The app requires no accounts or API keys. | Built |
| WW-NFR-3 | Tests and type checking must pass before publishing. | Built (`pages.yml`) |
| WW-NFR-4 | Sources and licences are stated: ERA RINF, Esri, OpenStreetMap, OpenRailRouting and Matdata (the D2 mapping). | Partly: the map sources are on the map, Matdata only in the code |
| WW-NFR-5 | The user can see which data is sent to external services. | Not built |
| WW-NFR-6 | Limits for loading time and search time. | Values missing; measure first |

**External services (WW-NFR-5).** The browser calls them directly:

| Service | Used for | Sent |
|---|---|---|
| ERA SPARQL | Details, tracks, coordinates, refresh | Identifiers of the operational points |
| Nominatim, Photon | Place search | Names of the operational points and search area |
| Overpass | Stations by the track | Names and coordinates |
| OpenRailRouting | Path along tracks | Coordinates |
| Esri | Map images | Map extent |

## 6. Not included

- Checking whether a particular vehicle may or can run the route.
- Timetable, travel time, capacity and tickets.
- Temporary changes, such as track works.
- Editing RINF data.
- New development of the WPF app.

## 7. Open questions

- **Users:** are the roles in section 2 right, and which is most important?
- **Priority:** `WW-ROUTE-6`, `WW-D2-4`, `WW-D2-5`, `WW-DATA-5` and `WW-NFR-5` remain. Which matters most?
- **Scope of D2:** which element rows are needed first in `WW-D2-4`?
- **JSON:** should the file have a version number and a `$comment` describing the format? That changes the contract with the WPF app.
- **The WPF app:** should it be maintained, frozen or removed? In that case `Data/` must stay or be moved.
- **`excluded-sections.json`** is in `Data/`, but no code refers to the file. What is it for?

## 8. References to verify

The references are taken from the code and the template and have not been checked against the source.

- Commission Implementing Regulation (EU) 2019/773 (TSI OPE), 4.2.1.2.2 and Appendix D2, as amended by (EU) 2023/1693.
- ERA's ontology and the RINF Knowledge Graph.
- [Matdata-eu/rinf-routebook](https://github.com/Matdata-eu/rinf-routebook), `docs/tsi-ope-d2.md` – mapping from ERA property to D2 row.
- [`RouteBook_Template_D2.md`](../RouteBook_Template_D2.md) – the template in this repo.
- WCAG 2.2, level AA.
- WAI-ARIA Authoring Practices – tree view and dialog.
