# All European Wechselwerk – sammanfattning och kravunderlag

[English version](kravunderlag-wechselwerk.en.md)

**Status:** första utkast (2026-12-22), framtaget ur den befintliga koden. Kraven är inte granskade. Principerna bakom dem står i [designprinciper.md](designprinciper.md).

All European Wechselwerk hittar den kortaste järnvägsvägen mellan två driftplatser i ERA:s öppna infrastrukturregister (RINF). Den visar vägen på karta och tidslinje och exporterar utkast till route book.

## 1. Modellsyn och avgränsning

Järnvägsnätet är en graf. Driftplatser (*operational points*) är noder och linjesträckor (*sections of line*) är kanter med längd i kilometer. Kortast betyder **minsta summan av registrerade sträcklängder**.

Resultatet säger inte att ett visst tåg kan eller får köra vägen. Sökningen tar inte hänsyn till:

- spårvidd, elsystem, lastprofil, axellast eller tågskyddssystem
- körriktning, växlar eller om tåget måste vända
- hastighet, restid, kapacitet eller tidtabell
- banarbeten, avstängningar och tillfälliga hastighetsnedsättningar

Appen är inte ett system för tågföring. En exporterad route book är ett utkast som måste kompletteras och granskas innan den används i drift.

## 2. Användare och behov

Rollerna är antaganden som ska bekräftas (avsnitt 7).

| Roll | Behov |
|---|---|
| Den som tar fram route books hos ett järnvägsföretag | Ett strukturerat utkast, och en lista över vad som måste begäras från infrastrukturförvaltaren |
| Den som arbetar med infrastrukturdata | Se vad RINF innehåller för en verklig väg, och var data saknas eller är motsägelsefulla |
| Den intresserade | Se hur två platser i Europa hänger ihop på järnväg |

## 3. Beslut i nuvarande lösning

1. **Statisk webbapp.** Allt körs i webbläsaren och publiceras på GitHub Pages. Ingen inloggning och ingen egen server.
2. **Publicerad cache.** RINF-data ligger som JSON i `AllEuropeanWechselwerk/Data` och delas med WPF-appen. Ett GitHub Actions-flöde uppdaterar den varje vecka.
3. **Egen uppdatering i webbläsaren.** *Refresh from ERA* sparar i webbläsaren (IndexedDB) på den publicerade sidan. *Use published cache* går tillbaka.
4. **Gränsövergångar.** Driftplatser som delar referensgränspunkt länkas med avståndet noll, så att en väg kan gå mellan länder.
5. **Samma namn i samma land är ett val.** Sökningen använder den av driftplatserna som ger kortast väg.
6. **Kartan följer verkliga spår** genom OpenRailRouting. ERA:s avstånd gäller; kartlinjen är en illustration.
7. **Saknade koordinater** söks i ordning: samma namn i ERA, OpenStreetMap-stationer vid spåret, namnsökning och till sist interpolering. Källan visas.
8. **Två exporter.** Word för läsning och redigering. JSON och HTML efter TSI OPE, bilaga D2.
9. **WPF-appen ligger kvar** som ursprung och referens. Kraven här gäller webbappen.

## 4. Krav i Gherkin

Ett krav är en mening med ett id. Scenarierna under visar att det håller. Id:t behålls även om texten ändras, och läggs först i testets namn när ett test skrivs eller uppdateras.

| Märkning | Betydelse |
|---|---|
| `@tested` | Byggt, och minst ett befintligt enhetstest täcker kärnan i scenariot |
| `@built` | Byggt enligt koden, utan automatiskt test |
| `@later` | Inte byggt |

### WW-PICK: välja start och mål

**Användaren väljer start och mål genom att öppna ett land och välja en driftplats.**

```gherkin
Feature: Välja start och mål
  @WW-PICK-1 @built
  Scenario: Välja en driftplats
    Given data är laddade
    When användaren öppnar ett land i trädet From och klickar på en driftplats
    Then driftplatsen och landskoden visas efter From
    And driftplatsen är markerad i trädet

  @WW-PICK-2 @built
  Scenario: Ett land åt gången är öppet i varje träd
    Given ett land är öppet i trädet
    When användaren öppnar ett annat land i samma träd
    Then det första landet stängs

  @WW-PICK-3 @built
  Scenario: Sökning kräver både start och mål
    Given bara start är vald
    Then Find shortest route är inaktiv

  @WW-PICK-4 @tested
  Scenario: Hitta en driftplats genom att skriva
    When användaren skriver minst två tecken i trädets sökfält
    Then visas driftplatser i alla länder vars namn innehåller texten
    And sökningen skiljer inte på stora och små bokstäver eller accenter

  @WW-PICK-5 @built
  Scenario: Byta håll
    Given start och mål är valda
    When användaren byter plats på dem
    Then start är det tidigare målet och mål den tidigare starten
```

### WW-ROUTE: hitta kortaste vägen

**Appen visar den väg som har minst sammanlagd registrerad sträcklängd, eller säger att ingen väg finns.**

```gherkin
Feature: Kortaste vägen
  @WW-ROUTE-1 @tested
  Scenario: Kortaste vägen väljs
    Given det finns flera vägar mellan start och mål
    When användaren söker
    Then visas vägen med minst summa av sträcklängderna

  @WW-ROUTE-2 @tested
  Scenario: Vägen går över en landsgräns
    Given två länder har var sin driftplats med samma referensgränspunkt
    When användaren söker mellan länderna
    Then kan vägen gå genom gränspunkten
    And övergången mellan de två driftplatserna är 0 km

  @WW-ROUTE-3 @tested
  Scenario: Flera driftplatser med samma namn
    Given det valda namnet motsvarar flera driftplatser i landet
    When användaren söker
    Then används den som ger kortast väg

  @WW-ROUTE-4 @built
  Scenario: Ingen väg finns
    Given start och mål inte hänger ihop i ERA:s data
    When användaren söker
    Then säger statusraden att ingen sammanhängande väg hittades
    And ingen väg visas

  @WW-ROUTE-5 @built
  Scenario: Avgränsningen är synlig vid resultatet
    When en väg visas
    Then framgår det att den är kortast i avstånd och inte är kontrollerad mot ett visst tåg

  @WW-ROUTE-6 @later
  Scenario: Vägen går genom en vald driftplats
    Given användaren har valt en via-punkt
    When användaren söker
    Then går vägen genom via-punkten
```

### WW-MAP: kartan

**Kartan visar vägen längs verkliga spår och skiljer säkra lägen från osäkra.**

```gherkin
Feature: Kartan
  @WW-MAP-1 @built
  Scenario: Vägen följer spåret
    Given spårtjänsten hittar en väg mellan punkterna
    When en väg visas
    Then ritas en linje längs spåren mellan start och mål

  @WW-MAP-2 @built
  Scenario: Ingen rak linje som ersättning
    Given en del av vägen inte kan följas på spår
    When vägen ritas
    Then ritas ingen linje för den delen
    And en notis på kartan anger mellan vilka platser linjen saknas

  @WW-MAP-3 @built
  Scenario: Ungefärligt läge anges
    Given en driftplats saknar koordinater i ERA
    When den placeras på kartan
    Then säger verktygstipset hur läget togs fram eller att det är ungefärligt

  @WW-MAP-4 @built
  Scenario: Orimlig koordinat används inte
    Given en driftplats har en koordinat som inte är förenlig med avstånden längs vägen
    When vägen ritas
    Then används koordinaten inte för att rita linjen
    And punkten markeras med en förklaring

  @WW-MAP-5 @built
  Scenario: En ny sökning ersätter den gamla
    Given en väg håller på att ritas
    When en ny väg hittas
    Then avbryts den första ritningen
    And bara den nya vägen visas

  @WW-MAP-6 @built
  Scenario: Förklaring till kartans tecken
    When en väg visas
    Then finns en förklaring till linjen och de olika punkterna
    And tecknen går att skilja åt i gråskala
```

### WW-TIME: tidslinje och detaljer

**Tidslinjen visar vägens driftplatser i ordning, och varje driftplats leder till allt RINF har om den.**

```gherkin
Feature: Tidslinje och detaljer
  @WW-TIME-1 @built
  Scenario: Driftplatserna visas i ordning
    When en väg visas
    Then visar tidslinjen varje driftplats med namn, spår och avstånd från start

  @WW-TIME-2 @tested
  Scenario: Spåret genom driftplatsen
    Given samma spår finns på sträckan före och efter driftplatsen
    Then anges det spåret
    But finns inget gemensamt spår anges ankomst- och avgångsspår

  @WW-TIME-3 @built
  Scenario: Öppna detaljer
    Given ERA går att nå
    When användaren klickar på en driftplats i tidslinjen eller på kartan
    Then visas alla registrerade egenskaper och värden för den

  @WW-TIME-4 @built
  Scenario: Detaljerna kan inte hämtas
    Given ERA inte går att nå
    When användaren öppnar detaljerna
    Then säger dialogen att de inte kunde hämtas och varför
```

### WW-WORD: route book i Word

**Word-exporten är ett utkast som går att läsa och redigera utan appen.**

```gherkin
Feature: Route book i Word
  @WW-WORD-1 @built
  Scenario: Innehållet
    Given en väg visas
    When användaren väljer Export Route Book (Word)
    Then laddas en .docx ner
    And den har sammanfattning, karta, linjediagram, driftplatser med spår, datatillgång och data per driftplats

  @WW-WORD-2 @built
  Scenario: Märkt som utkast
    When dokumentet öppnas
    Then innehåller titeln "draft"
    And källa, tidpunkt och förbehållet om infrastrukturförvaltarens ansvar framgår

  @WW-WORD-3 @built
  Scenario: Kartbilden saknas
    Given kartan inte kan fångas som bild
    When användaren exporterar
    Then skapas dokumentet ändå
    And det säger att kartbilden inte är tillgänglig
```

### WW-D2: route book enligt bilaga D2

**D2-exporten ordnar RINF-data efter raderna i TSI OPE, bilaga D2, och redovisar täckningen för varje rad.**

```gherkin
Feature: Route book enligt bilaga D2
  @WW-D2-1 @tested
  Scenario: Två filer med samma innehåll
    Given en väg visas
    When användaren väljer Export D2 Route Book
    Then laddas en JSON-fil och en HTML-fil ner

  @WW-D2-2 @tested
  Scenario: Täckning per rad
    When exporten är klar
    Then har varje D2-rad i katalogen status complete, partial, missing eller not fetched
    And raderna i HTML-filen står i D2-ordning

  @WW-D2-3 @tested
  Scenario: JSON-formatet är stabilt
    When JSON-filen skapas
    Then har fälten samma namn som i WPF-appens export

  @WW-D2-4 @later
  Scenario: Element hämtas
    Given RINF har signaler, plattformar eller tunnlar på vägen
    When användaren exporterar
    Then finns deras D2-värden i dokumentet
    And raderna har inte längre status not fetched

  @WW-D2-5 @later
  Scenario: Kvalitetsnivå per värde
    When exporten är klar
    Then har varje värde nivån rinf, derived eller approximate
```

### WW-DATA: data, uppdatering och bortfall

**Sökningen fungerar med den publicerade cachen, och ett bortfall redovisas som ett bortfall.**

```gherkin
Feature: Data, uppdatering och bortfall
  @WW-DATA-1 @tested
  Scenario: Sökning utan kontakt med ERA
    Given cachen är laddad
    And ERA inte går att nå
    When användaren söker
    Then visas den kortaste vägen med namn från cachen

  @WW-DATA-2 @built
  Scenario: Uppdatera i webbläsaren
    Given användaren är på den publicerade sidan och ERA går att nå
    When användaren väljer Refresh from ERA
    Then visas förloppet
    And resultatet sparas i den här webbläsaren
    And Use published cache visas

  @WW-DATA-3 @tested
  Scenario: Uppdateringen misslyckas
    Given ERA inte går att nå
    When användaren väljer Refresh from ERA
    Then säger felet att ERA inte kunde nås och vad som fortfarande fungerar

  @WW-DATA-4 @tested
  Scenario: Hämtningsfel är inte saknade data
    Given data för en driftplats eller sträcka inte kunde hämtas
    When användaren exporterar till Word eller D2
    Then redovisas uppgifterna som "could not be fetched"
    And de räknas inte som missing eller Not registered

  @WW-DATA-5 @later
  Scenario: Datans ålder framgår
    When en väg visas eller exporteras
    Then framgår det när RINF-cachen hämtades från ERA
```

### WW-A11Y: tillgänglighet

**Huvudflödet går att genomföra med bara tangentbord, och ingen uppgift bärs enbart av färg.**

```gherkin
Feature: Tillgänglighet
  @WW-A11Y-1 @built
  Scenario: Huvudflödet med tangentbord
    When användaren väljer start och mål, söker, öppnar en driftplats och exporterar
    Then går varje steg att utföra utan mus
    And det syns hela tiden var fokus är

  @WW-A11Y-2 @built
  Scenario: Dialogen
    Given detaljdialogen är öppen
    When användaren trycker Esc
    Then stängs dialogen
    And fokus går tillbaka till det som öppnade den

  @WW-A11Y-3 @built
  Scenario: Status läses upp
    When en sökning blir klar eller misslyckas
    Then läser en skärmläsare upp statusraden

  @WW-A11Y-4 @built
  Scenario: Kontrast
    Then har text minst 4,5:1 och komponenters gränser minst 3:1 mot bakgrunden
    And det gäller i både ljust och mörkt tema

  @WW-A11Y-5 @tested
  Scenario: Ljust och mörkt tema
    Given användaren har inte valt tema
    When appen öppnas
    Then följer temat systemets inställning
    And användaren kan byta tema med en knapp, och valet finns kvar nästa gång

  @WW-A11Y-6 @built
  Scenario: Exporten är ljus i mörkt tema
    Given appen visas i mörkt tema
    When användaren exporterar till Word
    Then är kartbilden i dokumentet ljus
```

## 5. Övriga krav

| Id | Krav | Status |
|---|---|---|
| WW-NFR-1 | Den byggda appen består av statiska filer och fungerar i en undermapp, som på GitHub Pages. | Byggt |
| WW-NFR-2 | Appen kräver inga konton eller API-nycklar. | Byggt |
| WW-NFR-3 | Tester och typkontroll ska gå igenom före publicering. | Byggt (`pages.yml`) |
| WW-NFR-4 | Källor och licenser anges: ERA RINF, Esri, OpenStreetMap, OpenRailRouting och Matdata (D2-mappningen). | Delvis: kartkällorna står på kartan, Matdata bara i koden |
| WW-NFR-5 | Användaren kan se vilka uppgifter som skickas till externa tjänster. | Inte byggt |
| WW-NFR-6 | Gränser för laddningstid och söktid. | Värden saknas; mät först |

**Externa tjänster (WW-NFR-5).** Webbläsaren anropar dem direkt:

| Tjänst | Används till | Skickas |
|---|---|---|
| ERA SPARQL | Detaljer, spår, koordinater, uppdatering | Driftplatsernas identiteter |
| Nominatim, Photon | Platssökning | Driftplatsernas namn och sökområde |
| Overpass | Stationer vid spåret | Namn och koordinater |
| OpenRailRouting | Väg längs spår | Koordinater |
| Esri | Kartbilder | Kartutsnitt |

## 6. Det som inte ingår

- Kontroll av om ett visst fordon får eller kan köra vägen.
- Tidtabell, restid, kapacitet och biljetter.
- Tillfälliga ändringar, som banarbeten.
- Redigering av RINF-data.
- Ny utveckling av WPF-appen.

## 7. Öppna frågor

- **Användare:** stämmer rollerna i avsnitt 2, och vilken är viktigast?
- **Prioritet:** `WW-ROUTE-6`, `WW-D2-4`, `WW-D2-5`, `WW-DATA-5` och `WW-NFR-5` återstår. Vilket är viktigast?
- **D2-omfattning:** vilka elementrader behövs först i `WW-D2-4`?
- **JSON:** ska filen få ett versionsnummer och en `$comment` som beskriver formatet? Det ändrar kontraktet med WPF-appen.
- **WPF-appen:** ska den underhållas, frysas eller tas bort? `Data/` måste i så fall ligga kvar eller flyttas.
- **`excluded-sections.json`** finns i `Data/`, men ingen kod hänvisar till filen. Vad är den till för?

## 8. Referenser att verifiera

Hänvisningarna är hämtade från koden och mallen och är inte kontrollerade mot källan.

- Kommissionens genomförandeförordning (EU) 2019/773 (TSI OPE), 4.2.1.2.2 och bilaga D2, med ändring (EU) 2023/1693.
- ERA:s ontologi och RINF Knowledge Graph.
- [Matdata-eu/rinf-routebook](https://github.com/Matdata-eu/rinf-routebook), `docs/tsi-ope-d2.md` – mappning från ERA-egenskap till D2-rad.
- [`RouteBook_Template_D2.md`](../RouteBook_Template_D2.md) – mallen i det här repot.
- WCAG 2.2, nivå AA.
- WAI-ARIA Authoring Practices – trädvy och dialog.
