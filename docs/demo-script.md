# Demoscript – Insight Widget (testdata)

Een demo van ongeveer 15 minuten: eerst **querying** (wat haalt de widget op en hoe), daarna **rapporten bouwen zoals in Power BI**. Alles draait op ingebouwde testdata. Er is geen verbinding met 3DEXPERIENCE nodig en niets wordt ergens naartoe gestuurd.

> De getallen hieronder zijn voorbeelden. De testdata rekent vanaf de datum van vandaag, dus "te laat" kan per dag iets verschillen.

## Voorbereiding (2 minuten)

1. Open `insight-widget-index.html` (of `dist/index.html`) met een dubbelklik. Het werkt zonder internet en zonder installatie.
2. Bovenaan staat **Offline** en "Synthetic data … read-only". Dat is je eerste boodschap: dit zijn verzonnen Issues, Change Actions en Items, met de vier relaties die we gekozen hebben.
3. Gebruik een breed scherm (1400 px of meer), dan past het bouwpaneel naast de rapporten.
4. Vink rechtsboven **Show technical details** aan: dan zie je de tabs **Datasets (advanced)** en **Explore** en de **Request inspector**. Gewone gebruikers zien die niet; laat in deel 3 eventueel zien hoe het er zonder uitziet.

## Deel 1 – Querying: wat vraagt de widget op? (4 minuten)

Tab **Explore**:

1. *Concept*: **Issue**. *Fields*: vink Name, Title, Maturity State, Priority en Owner aan.
2. **Add filter**: *Maturity State* · *is* · *Active*. Klik **Run query**.
3. Wijs naar de **Request inspector** onderaan:
   - Elke vraag aan het "platform" staat hier, met methode, pad, doel en grootte.
   - Alles is `GET`: eerst een zoekvraag (die geeft alleen id's terug), daarna één leesvraag per object. Het filter op *Active* past de widget zelf toe na het lezen.
   - Klik een regel open: je ziet precies welke vraag erheen ging en wat terugkwam.
   - "**0 rejected**": niets werd geweigerd. Een schrijfverzoek (`PUT`/`PATCH`/`DELETE`) kan de widget niet eens maken. De poort weigert het, en de code-scan laat het niet toe.
4. Klik een Issue in de resultaten aan. Rechts verschijnen de **gerelateerde objecten**: de Change Action die het oplost, en de items waartegen het gemeld is. In de inspector zie je de `GET`-vragen die dat ophaalden.

Boodschap: **dezelfde paar leesvragen** voeden straks alle rapporten, en je kunt altijd controleren wat er opgevraagd is.

## Deel 2 – De standaardrapporten (4 minuten)

Tab **Reports** → links onder **Team reports** staan zes standaardrapporten: Change Control Board, Project Management, Teamleaders, Engineers, Burn down per context en Milestone reviews.

- **Project Management.** Tegels (open en te late Issues en Change Actions), de burn down van Issues per week, aangemaakt per maand, open Issues per context en per milestone review.
  - Klik in *Open Issues per context* op een staaf. De andere visuals filteren mee, en onderaan staan de Issues erachter. Klik een rij aan voor de gerelateerde objecten. Met ✕ bij de chip wis je de selectie.
  - Bij elke visual staan **CSV / XLSX / PNG** voor export. Bij een grafiek open je **Data** voor dezelfde getallen als tabel.
- **Engineers.** Vink bovenaan bij *Owner* en *Responsible* bijvoorbeeld *Demo User 01* aan: alleen nog het eigen werk, te late datums gemarkeerd.
- **Burn down per context.** Per contexttype (DSKSystem, Design Space Reference, Manufacturing Space Reference) een lijn per context: hoeveel er week na week nog open staat. Filter op **Maturity State** om te zien wat er in die states nog te doen is. Klik een punt: de objecten die toen nog open stonden.
- **Milestone reviews.** Issues per waarde van het classificatieattribuut *Milestone Review* (PDR, CDR), met een tab per review.
- Boodschap: **Copy to my reports** maakt van elk standaardrapport een eigen versie die je vrij aanpast.

## Deel 3 – Zelf bouwen, zoals in Power BI (4 minuten)

Maak een eigen kopie (**Copy to my reports**) of klik **New board**, dan **Edit** en **Add visual**. De widget vraagt **What do you want to see?**

0. **De snelste weg**: klik *Who has overdue Issues?*. De grafiek staat er meteen. Klik **Build** erop: bij **Only include** staan **✓ Only open** en **✓ Only overdue** aan; klik **High priority** erbij en de grafiek volgt. Boodschap: wie nooit rapporten bouwt, kan dit toch.

Klik opnieuw **Add visual** en kies **Something else: build it myself**. Rechts opent het bouwpaneel; de blauwe regel bovenaan zegt wat de volgende stap is.

1. **Open Issues per owner, per prioriteit**
   - Klik *Owner* (gaat naar Group by) en *Priority* (gaat naar Split by colour).
   - Klik bij **Only include** op **Only open**.
   - De titel vult zich zelf: "Count of Issue by Owner and Priority".
2. **Wissel van type**: klik **Stacked bars**, **List** of **Cross table**. Dezelfde velden, een ander beeld.
3. **Een veld van een ander object**: zet *What do you want to report on?* op **Change Action**, typ in het zoekveld "item type" en sleep *Item › Item Type* naar **Group by**. Klik daarna *Severity* aan. In de lijst heet die groep gewoon *Item changed by the Change Action*.
4. **Te laat**: maak een **Number** en klik **Only overdue**.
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
| Hoe snel is het met echte aantallen? | Per vernieuwing maximaal 5.000 objecten. Gerelateerde velden kosten één vraag per object. Dat meten we in de platformtest. |
| Kunnen collega's mijn rapport gebruiken? | Ja: **Export** geeft één bestand, en de ander doet **Import…**. In 3DDashboard bewaart de widget het rapport bij de widget zelf. |
