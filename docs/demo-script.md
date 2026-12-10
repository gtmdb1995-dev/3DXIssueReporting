# Demoscript – Insight Widget (testdata)

Een demo van ongeveer 15 minuten: eerst **querying** (wat haalt de widget op en hoe), daarna **rapporten bouwen zoals in Power BI**. Alles draait op ingebouwde testdata. Er is geen verbinding met 3DEXPERIENCE nodig en niets wordt ergens naartoe gestuurd.

> De getallen hieronder zijn voorbeelden. De testdata rekent vanaf de datum van vandaag, dus "te laat" kan per dag iets verschillen.

## Voorbereiding (2 minuten)

1. Open `insight-widget-index.html` (of `dist/index.html`) met een dubbelklik. Het werkt zonder internet en zonder installatie.
2. Bovenaan staat **Offline** en "Synthetic data … read-only". Dat is je eerste boodschap: dit zijn verzonnen Issues, Change Actions en Items, met de vier relaties die we gekozen hebben.
3. Gebruik een breed scherm (1400 px of meer), dan past het bouwpaneel naast de rapporten.

## Deel 1 – Querying: wat vraagt de widget op? (4 minuten)

Tab **Explore**:

1. *Concept*: **Issue**. *Fields*: vink Name, Title, Maturity State, Priority en Owner aan.
2. **Add filter**: *Maturity State* · *is* · *Active*. Klik **Run query**.
3. Wijs naar de **Request inspector** onderaan:
   - Elke vraag aan het "platform" staat hier, met methode, pad, doel en grootte.
   - Een zoekvraag is een `POST` naar het zoek-endpoint (de zoekindex), het enige dat als *read-only* is goedgekeurd. De widget leest alleen geïndexeerde gegevens. Alleen het schema en classificatie-attributen die niet geïndexeerd zijn, worden met een `GET` gelezen.
   - Klik een regel open: je ziet precies welke vraag erheen ging en wat terugkwam.
   - "**0 rejected**": niets werd geweigerd. Een schrijfverzoek (`PUT`/`PATCH`/`DELETE`) kan de widget niet eens maken. De poort weigert het, en de code-scan laat het niet toe.
4. Klik een Issue in de resultaten aan. Rechts verschijnen de **gerelateerde objecten**: de Change Action die het oplost, en de items waartegen het gemeld is. In de inspector zie je de zoekvragen ("linked to") die dat ophaalden: één per relatie, via de zoekindex.

Boodschap: **dezelfde paar leesvragen** voeden straks alle rapporten, en je kunt altijd controleren wat er opgevraagd is.

## Deel 2 – Het kant-en-klare demorapport (4 minuten)

Tab **Reports** → **Demo report**.

- **Tab Issues.** Vier tegels, bijvoorbeeld 110 open Issues, waarvan 30 te laat, 50 open Change Actions en 62 open Issues zonder Change Action. Verder een gestapelde staaf (status × prioriteit), een lijn (aangemaakt per maand) en de lijst met te late Issues.
  - Klik in de staafgrafiek op **Active**. De tegels en de lijst filteren mee, en onderaan staan de Issues erachter. Klik een rij aan voor de gerelateerde objecten. Met ✕ bij de chip wis je de selectie.
  - Filter bovenaan op **Owner**, bijvoorbeeld *Demo User 01*: alles volgt.
  - Bij elke visual staan **CSV / XLSX / PNG** voor export. Bij een staaf open je **Data** voor dezelfde getallen als tabel.
- **Tab Change Actions.** Status × ernst, een donut "open Change Actions per type item dat ze raken" (een veld twee stappen verder) en de werkvoorraad per verantwoordelijke.
- **Tab Relations.** Een matrix (prioriteit van het Issue × status van de Change Action die het oplost), de totale massa van de geraakte items, en een tabel Issue → Change Action → Item.
  - Benoem: een Change Action met een document en een part telt **één keer onder elk**, en het totaal telt elk item één keer.

## Deel 3 – Zelf bouwen, zoals in Power BI (4 minuten)

Nog steeds in het demorapport: klik **Edit**, dan **Add visual**. Rechts opent het bouwpaneel.

1. **Open Issues per owner, per prioriteit**
   - Klik *Owner* (gaat naar X-axis) en *Priority* (gaat naar Legend).
   - Sleep *Maturity State* naar **Filters on this visual** → *is not one of* → vink **Closed** aan.
   - De titel vult zich zelf: "Count of Issue by Owner and Priority".
2. **Wissel van type**: klik **Stacked**, **Table** of **Matrix**. Dezelfde velden, een ander beeld.
3. **Een veld van een ander object**: zet *Count objects of* op **Change Action**, typ in het zoekveld "item type" en sleep *Item › Item Type* naar de X-axis. Klik daarna *Severity* aan.
4. **Te laat**: maak een KPI en sleep *Due Date* naar de filters (*is before today*). Voeg *Maturity State is not one of Closed* toe.
5. Klik **Done**, dan **View**, dan **Save**. Met **Export** gaat het hele rapport als één bestand mee naar een collega, die het met **Import…** opent.

Boodschap: **geen formules, geen datasets nodig.** Voor speciale berekeningen (zoals "dagen open") is er nog **Datasets (advanced)**. Zo'n dataset kies je daarna als basis van een rapport, en de berekende velden staan dan gewoon in de lijst.

## Afsluiting (1 minuut)

- Read-only: de inspector toont "0 rejected" en het bestand doet geen enkele netwerkvraag. De security-documentatie (`npm run security-package`) laat per controle de code en de test zien.
- Hetzelfde bestand bestaat als widget voor 3DDashboard (`widget.html`). De echte verbinding staat nog uit, totdat de adressen op de testserver geverifieerd zijn.
- Volgende stap: de platformtest op de testserver, met echte namen van statussen en velden.

## Vragen die kunnen komen

| Vraag | Antwoord |
| --- | --- |
| Is dit echte data? | Nee. Alles is verzonnen en wordt in de code gegenereerd. Echte data komt pas na de platformtest. |
| Kan het iets kapotmaken in 3DEXPERIENCE? | Nee. Het kan alleen lezen. Schrijven is op drie plekken geblokkeerd: de poort, het transport en een code-scan in CI. Het enige dat de widget bewaart, zijn de eigen rapporten, als widget-instellingen. |
| Hoe snel is het met echte aantallen? | Per vernieuwing maximaal 5.000 objecten. Gerelateerde velden worden via de zoekindex opgehaald, 100 objecten per zoekvraag; het hele demorapport kost zo 22 zoekvragen. Alleen classificatie-attributen die niet geïndexeerd zijn kosten een databasevraag per object (maximaal 500 per vernieuwing). Dat meten we in de platformtest. |
| Kunnen collega's mijn rapport gebruiken? | Ja: **Export** geeft één bestand, en de ander doet **Import…**. In 3DDashboard bewaart de widget het rapport bij de widget zelf. |
