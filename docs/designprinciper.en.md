# Design principles: All European Wechselwerk

[Svensk version](designprinciper.md)

Design decisions for the web app in [`AllEuropeanWechselwerk.Web/`](../AllEuropeanWechselwerk.Web/README.md) and for the route books it exports. The document describes what the app is for, how it should look and behave, and why. The requirements are in [kravunderlag-wechselwerk.en.md](kravunderlag-wechselwerk.en.md).

*Current state* describes the code on 2026-12-22. All other rules are direction for future work.

## 1. Purpose and simplicity

### 1.1 What the app is for

- **Explore:** find the shortest rail route between two operational points in Europe and see it on a map and a timeline.
- **Produce source material:** export a draft route book (Word) and a route book arranged by TSI OPE, Appendix D2 (JSON and HTML).
- **Show what is missing:** make it visible which D2 data exists in RINF and which must come from the infrastructure manager.

### 1.2 Principles

1. **As simple as possible.** The main flow has three steps: choose *From* and *To*, search, export. A new feature must make one of the steps easier or the result more reliable.
2. **Intuitive.** What is visible should be usable without reading the documentation.
3. **Honest about data.** The app shows what is registered, calculated, approximate or missing. It never fills a gap silently (section 2).
4. **Source material, not a decision.** The export is a draft that supports, but does not replace, the information the infrastructure manager must provide. Every exported document must say so.
5. **Works when services fail.** The search uses the published cache. If an external service fails, only the part that needs it is lost.
6. **No server of its own.** Everything runs in the browser and can be published as static files. The build (Vite) is needed for React, Leaflet and the Word export.
7. **Traceable.** Documents state their source and time, and D2 values their row and ERA property.

A new feature is tested against the question: *does it make the route easier to find, or make it easier to judge whether the material is good enough?* If the answer is no, it does not belong in the app.

## 2. Data quality and uncertainty

### 2.1 Four quality levels

The terms come from [`RouteBook_Template_D2.md`](../RouteBook_Template_D2.md) and have the same meaning everywhere.

| Level | Meaning | Example |
|---|---|---|
| `rinf` | The value is registered in RINF | Name of the operational point, length of the section |
| `derived` | Calculated from registered values | Total distance, through track |
| `approximate` | Estimated or taken from another source | Position interpolated along the track or found in OpenStreetMap |
| `missing` | RINF has no value | Must come from the infrastructure manager |

### 2.2 Rules

- **"Missing" and "could not be fetched" are different things.** A failed request must never be shown as data missing from RINF. The reader would then look for the wrong thing from the wrong party.
- **"Not fetched yet" is a status of its own** for D2 rows that the app does not query.
- **Better a gap than a guess.** If the track cannot be followed, no straight line is drawn; a notice says which part is missing.
- **Contradictions are shown.** A coordinate that is inconsistent with the distance along the track is not used for drawing, but the point is marked.
- **The uncertainty carries over** from the screen to the exported document.

**Current state:** the map follows the rules through tooltips, notices and distinct symbols. Data that could not be fetched is reported as *could not be fetched* in both exports, in the status line and on the map. The D2 JSON states it in the `Source` field, so that the field names stay the same. The D2 export gives *RINF* as the source of every value, but not the levels above.

## 3. The screen

### 3.1 Layout

| Area | Content |
|---|---|
| Top | Chosen start and destination, search, export and data refresh |
| Left | Two trees, *From* and *To*: country, then operational point |
| Centre | The map, which gets the remaining space |
| Right | Log and timeline of the operational points on the route |
| Bottom | Progress, time and latest status |

- **The map is the main area.** New panels must not cover it permanently.
- **Map and timeline show the same route.** Clicking an operational point opens the same details in both.
- **The log is for those who want to understand or troubleshoot.** What the user must know should also appear in the status line or in a notice on the map.

### 3.2 Buttons

- **One primary button at a time:** *Find shortest route* until there is a route, then an export. Other buttons are neutral.
- **A button that cannot be used is disabled**, and it should be possible to understand why.
- **The button text says what happens and which format you get**, for example *Export Route Book (Word)*.
- **… is used only when the button opens a dialog or a file picker**. Export downloads directly and has no ….

**Current state:** met. After a search, the Word export is primary. If the user changes start or destination, the search becomes primary again. A line below the buttons says what is missing.

### 3.3 Waiting and errors

- **Long waits show progress**, elapsed time and, if possible, estimated time remaining.
- **An error says what happened, what still works and what you can do.** The message shown when ERA cannot be reached is the model.
- **A new search cancels the map drawing in progress**, so that two routes are never mixed.
- **Animations are short** and are turned off when the user has chosen reduced motion (`prefers-reduced-motion`).

**Current state:** met, including zooming and panning of the map.

### 3.4 Language

The interface and exports are in English, because the users and the data are European. Names of operational points are shown as they appear in RINF and are not translated.

**Every document in `docs/` exists in both Swedish and English**, as `name.md` and `name.en.md`. The versions have the same content and are changed together. The skill [`docs-bilingual`](../.claude/skills/docs-bilingual/SKILL.md) describes the workflow and checks that the pairs match.

## 4. Typography

The scale has four sizes and two weights. Fonts are specified by name only and are not embedded.

```css
--font-sans: "Open Sans", Arial, sans-serif;
--font-mono: ui-monospace, Consolas, "Courier New", monospace;
```

| Size | Weight | Used for |
|---|---|---|
| 12 px | 400 / 700 | Secondary text: tracks and kilometres, log, table headers, hints |
| 14 px | 400 | Standard text: trees, buttons, tables, status |
| 16 px | 700 | Panel and dialog headings |
| 20 px | 700 | App title |

- **12 px is the smallest size**, and only the weights 400 and 700 are used.
- **Separate levels by weight before size.**
- **The exports have their own scale** for print and are not covered by the table.

**Current state:** met in `styles.css`.

## 5. Colour and accessibility

### 5.1 Rules

- **WCAG 2.2 AA comes before appearance:** text at least 4.5:1, large text and component boundaries at least 3:1.
- **Colour is never the only cue.** Status also has text, a symbol or a shape. It must be readable in greyscale and on a projector.
- **Colours are defined in [`tokens.json`](../tokens.json)** and used as CSS variables named by meaning, not as fixed values in the rules. See [tokens.en.md](tokens.en.md).
- **Every colour change is checked** with the skill [`penpot-color-a11y`](../.claude/skills/penpot-color-a11y/SKILL.md): contrast and distinguishability in light and dark themes, including under simulated colour blindness.
- **Avoid red against green and red against orange** as the only difference.

**Current state:** `styles.css` and the map use the variables in `src/tokens.css`, which is generated from `tokens.json`. The exception is the veil behind the dialog.

**Theme:** the switch at the far right of the title bar changes between light and dark, with a sun in the light theme and a moon in the dark. The first time, the app follows the system setting, and after that the user's choice. The background map follows the theme. The exports are always light, including the map image in Word.

### 5.2 Map symbols

| Symbol | Meaning |
|---|---|
| Red line (lighter red in the dark theme) | The route along the track |
| Ring, dark red outline (light red in the dark theme) | Operational point on the route |
| Ring, dashed grey outline | Approximate position |
| Yellow diamond with a cross | RINF coordinate that is not used |
| Smaller ring, blue outline | Operational point by the track, outside ERA's chain of sections |
| Blue circle with A | Start |
| Blue square with B | Destination |

There is a **legend** below the map when a route is shown, and it is included in the map image in Word.

### 5.3 Current contrast

Calculated from `tokens.json`. The lowest value against the surfaces where the part is used:

| Part | Token | Light | Dark | Requirement |
|---|---|---|---|---|
| Text | `foreground.base` | 15.1:1 | 10.6:1 | 4.5:1 |
| Secondary text and disabled button | `foreground.muted` | 5.1:1 | 7.1:1 | 4.5:1 |
| Error message | `error` | 12.5:1 | 5.2:1 | 4.5:1 |
| Text on a primary button | `brand.on_primary` on `brand.primary`, `brand.on_tertiary` in the dark theme | 5.4:1 | 5.6:1 | 4.5:1 |
| Borders of panels, buttons and fields | `foreground.muted` | 5.1:1 | 7.1:1 | 3:1 |
| Focus ring | `info` | 7.9:1 | 6.1:1 | 3:1 |
| Route line against the map: water about `#cfcfd4` in light, land about `#414143` in dark | `brand.primary`, `brand.secondary` in the dark theme | 3.5:1 | 3.6:1 | 3:1 |

In the dark theme, white text on `brand.primary` gives only 3.4:1, and the same red line 2.99:1 against the map. That is why other tokens are used there.

The selected operational point is marked with a tick, bold text and a border, not only a background.

### 5.4 Keyboard and screen readers

- **Everything that can be clicked can be reached and activated with the keyboard.** The points on the map are reached through the timeline, which shows the same operational points.
- **The trees follow the tree view pattern:** ↑/↓ moves, → opens, ← closes, Enter selects. Each tree is one Tab stop.
- **The dialog** receives focus when it opens, closes with Esc and returns focus. It is a dialog to assistive technology (`<dialog>`) and has a name.
- **The status line is an `aria-live` region**, so that results and errors are read aloud. The log is not read aloud.
- **Focus is always visible.**

**Current state:** built, and checked with the keyboard in Chromium. Not tried with a screen reader.

## 6. Exported documents

- **The document stands on its own.** Route, distance, source, time and disclaimer are in the document, not just in the app.
- **Marked as a draft.** The title contains *draft*, and the disclaimer comes before the data.
- **Coverage before details.** The reader first sees what is complete, partial or missing.
- **The D2 number is the key** in the D2 export, so that the rows can be compared with the regulation.
- **A missing image or a failed request does not stop the export**, but the document must show what is lacking.
- **JSON is for other systems.** The field names are a contract shared with the WPF app and are not changed without a decision.
- **White background and a print-friendly layout.**
