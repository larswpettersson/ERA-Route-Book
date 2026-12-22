# Designprinciper: All European Wechselwerk

[English version](designprinciper.en.md)

Designbeslut för webbappen i [`AllEuropeanWechselwerk.Web/`](../AllEuropeanWechselwerk.Web/README.md) och för de route books den exporterar. Dokumentet beskriver vad appen är till för, hur den ska se ut och bete sig, och varför. Kraven står i [kravunderlag-wechselwerk.md](kravunderlag-wechselwerk.md).

*Nuläge* beskriver koden 2026-12-22. Övriga regler är riktning för kommande arbete.

## 1. Syfte och enkelhet

### 1.1 Vad appen är till för

- **Utforska:** hitta den kortaste järnvägsvägen mellan två driftplatser i Europa och se den på karta och tidslinje.
- **Ta fram underlag:** exportera ett utkast till route book (Word) och en route book ordnad efter TSI OPE, bilaga D2 (JSON och HTML).
- **Visa vad som saknas:** göra synligt vilka D2-uppgifter som finns i RINF och vilka som måste komma från infrastrukturförvaltaren.

### 1.2 Principer

1. **Så enkelt som möjligt.** Huvudflödet är tre steg: välj *From* och *To*, sök, exportera. En ny funktion ska göra något av stegen enklare eller resultatet mer tillförlitligt.
2. **Intuitivt.** Det som syns ska gå att använda utan att läsa dokumentationen.
3. **Ärlig med data.** Appen visar vad som är registrerat, beräknat, ungefärligt eller saknas. Den fyller aldrig i en lucka i tysthet (avsnitt 2).
4. **Ett underlag, inte ett beslut.** Exporten är ett utkast som stödjer, men inte ersätter, den information infrastrukturförvaltaren ska lämna. Det ska stå i varje exporterat dokument.
5. **Fungerar när tjänster faller bort.** Sökningen använder den publicerade cachen. Faller en extern tjänst bort försvinner bara den del som behöver den.
6. **Ingen egen server.** Allt körs i webbläsaren och kan publiceras som statiska filer. Bygget (Vite) behövs för React, Leaflet och Word-exporten.
7. **Spårbart.** Dokument anger källa och tidpunkt, och D2-värden sin rad och ERA-egenskap.

En ny funktion prövas mot frågan: *blir det enklare att hitta vägen, eller lättare att bedöma om underlaget håller?* Om svaret är nej hör den inte hemma i appen.

## 2. Datakvalitet och osäkerhet

### 2.1 Fyra kvalitetsnivåer

Begreppen kommer från [`RouteBook_Template_D2.md`](../RouteBook_Template_D2.md) och används med samma betydelse överallt.

| Nivå | Betydelse | Exempel |
|---|---|---|
| `rinf` | Värdet är registrerat i RINF | Driftplatsens namn, sträckans längd |
| `derived` | Beräknat från registrerade värden | Total sträcka, genomgående spår |
| `approximate` | Uppskattat eller hämtat från en annan källa | Läge interpolerat längs spåret eller funnet i OpenStreetMap |
| `missing` | RINF har inget värde | Måste komma från infrastrukturförvaltaren |

### 2.2 Regler

- **"Saknas" och "kunde inte hämtas" är olika saker.** Ett misslyckat anrop får aldrig visas som att uppgiften saknas i RINF. Läsaren skulle då leta efter fel sak hos fel part.
- **"Hämtas inte ännu" är en egen status** för D2-rader som appen inte frågar efter.
- **Hellre ett hål än en gissning.** Kan spåret inte följas ritas ingen rak linje; en notis säger vilken del som saknas.
- **Motsägelser visas.** En koordinat som inte är förenlig med avståndet längs spåret används inte för ritningen, men punkten markeras.
- **Osäkerheten följer med** från skärmen till det exporterade dokumentet.

**Nuläge:** kartan följer reglerna genom verktygstips, notiser och olika tecken. Det som inte kunde hämtas redovisas som *could not be fetched* i båda exporterna, i statusraden och på kartan. D2-filens JSON anger det i fältet `Source`, så att fältnamnen inte ändras. D2-exporten anger källan *RINF* för alla värden, men inte nivåerna ovan.

## 3. Skärmen

### 3.1 Layout

| Yta | Innehåll |
|---|---|
| Överst | Vald start och mål, sökning, export och uppdatering av data |
| Vänster | Två träd, *From* och *To*: land, sedan driftplats |
| Mitten | Kartan, som får den plats som blir över |
| Höger | Logg och tidslinje över vägens driftplatser |
| Nederst | Förlopp, tid och senaste status |

- **Kartan är huvudytan.** Nya paneler får inte täcka den permanent.
- **Karta och tidslinje visar samma väg.** Ett klick på en driftplats öppnar samma detaljer i båda.
- **Loggen är för den som vill förstå eller felsöka.** Det användaren måste veta ska också stå i statusraden eller i en notis på kartan.

### 3.2 Knappar

- **En primary-knapp åt gången:** *Find shortest route* tills det finns en väg, därefter en export. Övriga knappar är neutrala.
- **En knapp som inte kan användas är inaktiv**, och det ska gå att förstå varför.
- **Knappens text säger vad som händer och vilket format man får**, till exempel *Export Route Book (Word)*.
- **… används bara när knappen öppnar en dialog eller ett filval**. Export laddar ner direkt och har inget ….

**Nuläge:** uppfyllt. Efter en sökning är Word-exporten primary. Byter användaren start eller mål blir sökningen primary igen. En rad under knapparna säger vad som saknas.

### 3.3 Väntan och fel

- **Lång väntan visar förlopp**, förfluten tid och om möjligt beräknad återstående tid.
- **Ett fel säger vad som hände, vad som fortfarande fungerar och vad man kan göra.** Meddelandet när ERA inte nås är förebilden.
- **En ny sökning avbryter den pågående kartritningen**, så att två vägar aldrig blandas.
- **Animationer är korta** och stängs av när användaren har valt minskad rörelse (`prefers-reduced-motion`).

**Nuläge:** uppfyllt, även för kartans zoomning och panorering.

### 3.4 Språk

Gränssnitt och exporter är på engelska, eftersom användare och data är europeiska. Driftplatsnamn visas som de står i RINF och översätts inte.

**Alla dokument i `docs/` finns på både svenska och engelska**, som `namn.md` och `namn.en.md`. Versionerna har samma innehåll och ändras samtidigt. Skillen [`docs-bilingual`](../.claude/skills/docs-bilingual/SKILL.md) beskriver arbetssättet och kontrollerar att paren stämmer.

## 4. Typografi

Skalan har fyra storlekar och två vikter. Typsnitt anges bara med namn och bäddas inte in.

```css
--font-sans: "Open Sans", Arial, sans-serif;
--font-mono: ui-monospace, Consolas, "Courier New", monospace;
```

| Storlek | Vikt | Används till |
|---|---|---|
| 12 px | 400 / 700 | Sekundär text: spår och kilometer, logg, tabellhuvuden, tips |
| 14 px | 400 | Standardtext: träd, knappar, tabeller, status |
| 16 px | 700 | Panel- och dialogrubriker |
| 20 px | 700 | Appens titel |

- **12 px är minsta storlek**, och bara vikterna 400 och 700 används.
- **Skilj nivåer åt med vikt före storlek.**
- **Exporterna har en egen skala** för utskrift och omfattas inte av tabellen.

**Nuläge:** uppfyllt i `styles.css`.

## 5. Färg och tillgänglighet

### 5.1 Regler

- **WCAG 2.2 AA gäller före utseendet:** text minst 4,5:1, stor text och gränser för komponenter minst 3:1.
- **Färg är aldrig enda ledtråden.** Status har också text, symbol eller form. Det ska gå att läsa i gråskala och på projektor.
- **Färger definieras i [`tokens.json`](../tokens.json)** och används som CSS-variabler med namn efter betydelse, inte som fasta värden i reglerna. Se [tokens.md](tokens.md).
- **Varje färgändring kontrolleras** med skillen [`penpot-color-a11y`](../.claude/skills/penpot-color-a11y/SKILL.md): kontrast och särskiljbarhet i ljust och mörkt tema, även vid simulerad färgblindhet.
- **Undvik rött mot grönt och rött mot orange** som enda skillnad.

**Nuläge:** `styles.css` och kartan använder variablerna i `src/tokens.css`, som genereras ur `tokens.json`. Undantaget är slöjan bakom dialogen.

**Tema:** växlingsknappen längst till höger i titelraden byter mellan ljust och mörkt, med en sol i ljust läge och en måne i mörkt. Första gången följer appen systemets inställning, sedan användarens val. Kartbakgrunden följer temat. Exporterna är alltid ljusa, även kartbilden i Word.

### 5.2 Kartans tecken

| Tecken | Betydelse |
|---|---|
| Röd linje (ljusare röd i mörkt tema) | Vägen längs spåret |
| Ring, mörkröd kant (ljusröd i mörkt tema) | Driftplats på vägen |
| Ring, streckad grå kant | Ungefärligt läge |
| Gul romb med kryss | Koordinat i RINF som inte används |
| Mindre ring, blå kant | Driftplats vid spåret, utanför ERA:s sträckkedja |
| Blå cirkel med A | Start |
| Blå kvadrat med B | Mål |

En **förklaring (legend)** finns under kartan när en väg visas och följer med i kartbilden i Word.

### 5.3 Kontrast i nuläget

Beräknat ur `tokens.json`. Lägsta värdet mot de ytor där delen används:

| Del | Token | Ljust | Mörkt | Krav |
|---|---|---|---|---|
| Text | `foreground.base` | 15,1:1 | 10,6:1 | 4,5:1 |
| Sekundär text och inaktiv knapp | `foreground.muted` | 5,1:1 | 7,1:1 | 4,5:1 |
| Felmeddelande | `error` | 12,5:1 | 5,2:1 | 4,5:1 |
| Text på primary-knapp | `brand.on_primary` på `brand.primary`, i mörkt tema `brand.on_tertiary` | 5,4:1 | 5,6:1 | 4,5:1 |
| Kanter på paneler, knappar och fält | `foreground.muted` | 5,1:1 | 7,1:1 | 3:1 |
| Fokusram | `info` | 7,9:1 | 6,1:1 | 3:1 |
| Väglinjen mot kartan: vatten cirka `#cfcfd4` i ljust, land cirka `#414143` i mörkt | `brand.primary`, i mörkt tema `brand.secondary` | 3,5:1 | 3,6:1 | 3:1 |

I mörkt tema ger vit text på `brand.primary` bara 3,4:1 och samma röda linje 2,99:1 mot kartan. Därför används andra tokens där.

Vald driftplats markeras med bock, fet stil och kant, inte bara med bakgrund.

### 5.4 Tangentbord och skärmläsare

- **Allt som går att klicka går att nå och aktivera med tangentbordet.** Kartans punkter nås genom tidslinjen, som visar samma driftplatser.
- **Träden följer mönstret för trädvyer:** ↑/↓ flyttar, → öppnar, ← stänger, Enter väljer. Varje träd är ett Tab-stopp.
- **Dialogen** får fokus när den öppnas, stängs med Esc och lämnar tillbaka fokus. Den är en dialog för hjälpmedel (`<dialog>`) och har ett namn.
- **Statusraden är en `aria-live`-region**, så att resultat och fel läses upp. Loggen läses inte upp.
- **Fokus syns alltid.**

**Nuläge:** byggt, och kontrollerat med tangentbord i Chromium. Inte provat med skärmläsare.

## 6. Exporterade dokument

- **Dokumentet står för sig självt.** Väg, sträcka, källa, tidpunkt och förbehåll finns i dokumentet, inte bara i appen.
- **Märkt som utkast.** Titeln innehåller *draft*, och förbehållet står före uppgifterna.
- **Täckningen före detaljerna.** Läsaren ser först vad som är komplett, delvis eller saknas.
- **D2-numret är nyckeln** i D2-exporten, så att raderna går att jämföra med förordningen.
- **Export stoppas inte av en saknad bild eller ett misslyckat anrop**, men bristen ska framgå av dokumentet.
- **JSON är för andra system.** Fältnamnen är ett kontrakt som delas med WPF-appen och ändras inte utan ett beslut.
- **Vit bakgrund och utskriftsvänlig layout.**
