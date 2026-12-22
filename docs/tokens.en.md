# Design tokens

[Svensk version](tokens.md)

[`tokens.json`](../tokens.json) is the source of colours, typography, radii and shadows. The file has two sets, `mode/light` and `mode/dark`. The scripts have no dependencies, so `npm install` is not needed. Run the commands in the root of the repo.

**Current state (2026-12-22):** the web app uses the colours of both themes through `AllEuropeanWechselwerk.Web/src/tokens.css`. The file is generated and is not edited by hand. A test in the app fails if it does not match `tokens.json`. Typography, radii and shadows are not used from tokens.

| Command | Does |
|---|---|
| `npm run validate` | Checks that `tokens.json` has the right structure |
| `npm run build:css` | Writes the colours as CSS variables to `dist/tokens-mode-light.css` |
| `npm run build:css -- mode/dark` | The same for the dark theme |
| `npm run tokens` in `AllEuropeanWechselwerk.Web/` | Writes the app's `src/tokens.css` |
| `npm run build:penpot` | Writes `scripts/penpot/generated/import-payload.js` |
| `npm run build` | The three steps above, with the light theme |
| `node .claude/skills/penpot-color-a11y/check-colors.mjs` | Checks contrast and colour blindness; exit code 1 if a rule is broken |

The workflow `validate-tokens.yml` runs `validate` and `build:penpot` when tokens or build scripts change. The colour check is not included there and is run by hand.

## Change in git

1. Change `tokens.json` and run `npm run tokens` in `AllEuropeanWechselwerk.Web/`. Commit `src/tokens.css` together with the other files.
2. Run the colour check and `npm run build`.
3. Commit `tokens.json` and `import-payload.js` together.
4. Connect the Penpot file through MCP. Paste `import-payload.js` and `import-from-json.js` into `execute_code`.
5. Run `import-payload.js` and `validate.js` in the same way.

`import-from-github.js` is an alternative to step 4. It fetches `tokens.json` from `main` on GitHub, so the change must be pushed.

## Change in Penpot

1. Change tokens in the Penpot file.
2. Run `export-to-json.js` through MCP and copy `storage.designTokensExport` to `tokens.json`. Run `npm run tokens` in the web app's folder.
3. Run the colour check and `npm run build`, and commit. The export nests token names that contain a dot (`background.base` becomes `background` → `base`). The colour check reads only flat names, so check that all colours appear in the output.
