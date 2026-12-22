# Designtokens

[English version](tokens.en.md)

[`tokens.json`](../tokens.json) är källan till färger, typografi, radier och skuggor. Filen har två set, `mode/light` och `mode/dark`. Skripten har inga beroenden, så `npm install` behövs inte. Kör kommandona i repots rot.

**Nuläge (2026-12-22):** webbappen använder färgerna i båda teman genom `AllEuropeanWechselwerk.Web/src/tokens.css`. Filen genereras och ändras inte för hand. Ett test i appen misslyckas om den inte stämmer med `tokens.json`. Typografi, radier och skuggor används inte från tokens.

| Kommando | Gör |
|---|---|
| `npm run validate` | Kontrollerar att `tokens.json` har rätt struktur |
| `npm run build:css` | Skriver färgerna som CSS-variabler till `dist/tokens-mode-light.css` |
| `npm run build:css -- mode/dark` | Samma sak för mörkt tema |
| `npm run tokens` i `AllEuropeanWechselwerk.Web/` | Skriver appens `src/tokens.css` |
| `npm run build:penpot` | Skriver `scripts/penpot/generated/import-payload.js` |
| `npm run build` | De tre stegen ovan, med ljust tema |
| `node .claude/skills/penpot-color-a11y/check-colors.mjs` | Kontrollerar kontrast och färgblindhet; felkod 1 om en regel bryts |

Arbetsflödet `validate-tokens.yml` kör `validate` och `build:penpot` när tokens eller byggskripten ändras. Färgkontrollen ingår inte där utan körs för hand.

## Ändra i git

1. Ändra `tokens.json` och kör `npm run tokens` i `AllEuropeanWechselwerk.Web/`. Committa `src/tokens.css` tillsammans med övriga filer.
2. Kör färgkontrollen och `npm run build`.
3. Committa `tokens.json` och `import-payload.js` tillsammans.
4. Anslut Penpot-filen via MCP. Klistra in `import-payload.js` och `import-from-json.js` i `execute_code`.
5. Kör `import-payload.js` och `validate.js` på samma sätt.

`import-from-github.js` är ett alternativ till steg 4. Det hämtar `tokens.json` från `main` på GitHub, så ändringen måste vara pushad.

## Ändra i Penpot

1. Ändra tokens i Penpot-filen.
2. Kör `export-to-json.js` via MCP och kopiera `storage.designTokensExport` till `tokens.json`. Kör `npm run tokens` i webbappens mapp.
3. Kör färgkontrollen och `npm run build`, och committa. Exporten nästlar tokennamn med punkt (`background.base` blir `background` → `base`). Färgkontrollen läser bara platta namn, så kontrollera att alla färger finns med i utskriften.
