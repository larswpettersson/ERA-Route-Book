---
name: docs-bilingual
description: Håller alla dokument i docs/ på både svenska och engelska. Använd alltid när en .md-fil i docs/ skapas, ändras, byter namn eller tas bort, och när dokumentation ska översättas.
---

# Dokument i docs/ på svenska och engelska

Varje dokument i `docs/` finns i två versioner med samma innehåll:

| Språk | Filnamn | Överst, under rubriken |
|---|---|---|
| Svenska | `namn.md` | `[English version](namn.en.md)` |
| Engelska | `namn.en.md` | `[Svensk version](namn.md)` |

## Arbetsflöde

1. **Ändra båda versionerna i samma ändring.** Lämna aldrig den ena till senare. Gäller även små ändringar, datum och status.
2. **Översätt innebörden, inte ord för ord.** Texten ska läsa naturligt på båda språken. Lägg inte till eller ta bort innehåll i bara den ena.
3. **Behåll samma struktur:** rubriker, tabellrader, listor och ordning.
4. **Ändra inte** krav-id, taggar (`@built`, `@tested`, `@later`), Gherkin-nyckelord, kod, kommandon, filnamn, fältnamn eller appens knapptexter.
5. **Länka inom samma språk** när målet finns i `docs/`.
6. **Kör kontrollen** från repots rot och rätta det den hittar:

   ```bash
   node .claude/skills/docs-bilingual/check-docs.mjs
   ```

Kontrollen jämför filpar, språklänkar, rubriker, tabellrader, listpunkter, kodblock och krav-id med taggar. Den kan inte avgöra om översättningen är rätt, så läs igenom båda texterna.

Säger versionerna emot varandra, ta reda på vilken som stämmer mot koden, eller fråga användaren. Gissa inte.

## Termer

| Svenska | Engelska |
|---|---|
| driftplats | operational point |
| linjesträcka | section of line |
| infrastrukturförvaltare | infrastructure manager |
| järnvägsföretag | railway undertaking |
| referensgränspunkt | reference border point |
| täckning | coverage |
| utkast | draft |
| nuläge | current state |
| avvikelse | deviation |
