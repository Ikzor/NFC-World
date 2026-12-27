# NFC World

Feestspel vol geheim agenten, voor een avond met NFC-kaartjes. Spelers scannen kaartjes met hun eigen telefoon en spelen in de browser. Er is geen app nodig.

- **Spelers:** scan de gamekaart, of open `/`.
- **Beheer:** open `/beheer`. Daar maak en schrijf je kaartjes en start je de rondes. Je ziet er geen codenamen, dus je kunt zelf meespelen.

## Online zetten (Cloudflare, gratis plan)

1. Maak een account op [dash.cloudflare.com](https://dash.cloudflare.com).
2. Ga naar **Workers & Pages**, kies **Create application**, dan **GitHub** en deze repository.
3. Laat de naam op `nfc-world` staan en kies **Save and Deploy**.
4. Open de Worker en ga naar **Settings**, **Variables and Secrets**, **Add**. Kies type **Secret**, naam `ADMIN_PASSWORD`, en verzin een lang wachtwoord. Kies **Deploy**.
5. Open `https://<jouw-adres>.workers.dev/beheer` in Chrome op je Android-telefoon.

Zet het wachtwoord nooit in deze repository. Zonder wachtwoord blijft de beheerpagina dicht.

De database zit in de Worker (een Durable Object met SQLite) en wordt vanzelf aangemaakt.

## Kaartjes schrijven

1. Kies in `/beheer` het aantal spelers en tik op **Maak de set** (2 spelers is 6 kaartjes, 5 spelers is 9).
2. Tik op **Schrijf lege kaartjes** en volg de stappen. Schrijf met een pen op elk kaartje welk nummer het is.
3. Vul bij elke geheime kaart een raadsel over de verstopplek in.

Leegmaken kan ook, onder **Kaartjes leegmaken**:

- **Gooi inactieve kaartjes leeg** controleert elk kaartje dat je scant en wist het meteen als het niet meedoet. Loopt er een spel, dan doen alle kaartjes in de lijst mee, ook vrije passen. Kaartjes die je uit de lijst hebt verwijderd, zijn altijd inactief. Kaartjes met iets anders erop blijven staan.
- **Maak één kaartje leeg** wist elk kaartje, na een bevestiging.

Goed om te weten:

- Schrijven werkt alleen in Chrome op Android en via https ([Web NFC](https://developer.chrome.com/docs/capabilities/nfc)). Anders kun je per kaartje de link kopiëren en met NFC Tools schrijven.
- Het webadres staat op het kaartje. Verandert het adres, dan moet je alle kaartjes opnieuw schrijven. Kies dus eerst je definitieve adres.
- Er is één algemene kluis. Leg die op een vaste plek. Bij meer dan 20 spelers maakt de set er een extra bij; elke kluiskaart opent dezelfde kluis.
- Tik in het spel één keer op **Zet scannen aan** (Chrome op Android). Dan leest de open spelpagina de kaartjes zelf en komt er geen nieuwe tab bij. Zonder die knop, en altijd op een iPhone, opent elke scan een nieuwe tab.
- De kaartjes gaan niet op slot. Iedereen met een NFC-app kan ze overschrijven.
- Zonder kaartjes testen kan ook: open de links onder **Link en meer** op verschillende telefoons.

## Met hoeveel mensen

Spelen kan met 2 tot 60 spelers. Met 2 of 3 mensen is het een duel in plaats van een feest:

- Met 2 spelers krijg je geen opdracht **Leg contact**, want er is maar één ander. Je breekt in om de codenaam van de ander te vinden.
- **Breng een toost uit** komt pas vanaf 4 spelers.
- Maak locaties en vul raadsels in bij de geheime kaarten. Zonder die twee krijgt iedereen elke ronde bijna dezelfde opdracht.

## Locaties, sporen en fiches

Tik in `/beheer` onder **Locaties** op **Maak de 8 locaties** en schrijf de nieuwe kaartjes. Per locatie kies je naam, soort en of die meedoet. Met 2 tot 5 spelers zijn vier of vijf locaties waarschijnlijk genoeg. Doet er geen enkele mee, dan speel je zonder fiches en sporen.

Voor elke locatie en de kluis geldt:

- Je scant, je ziet de codenamen van de laatste 3 bezoekers (5 vanaf 20 spelers, en minder als jullie met 2 of 3 zijn), en je komt er zelf bij.
- Je spoor wissen kost 1 fiche. Iedereen begint met 2 fiches.

| Locatie | Wat je er kunt doen |
| --- | --- |
| Bar | Voor 1 fiche een geheim kopen, of horen wie op een andere locatie was |
| Roulettetafel | Eén keer per 15 minuten een gratis fiche, of 1 fiche inzetten op rood of zwart |
| WC | Het laatste briefje lezen, en één keer per ronde zelf een briefje achterlaten |
| Keuken | Voor 2 fiches een loper maken, één keer per ronde |
| Tuin | Samen binnen 2 minuten scannen: allebei 1 fiche, één keer per ronde per duo |
| Schuur | Eén keer per ronde een vermomming: je volgende spoor krijgt een valse codenaam |
| Kapstok | Eén keer per ronde een aanwijzing over iemand |
| Balkon | Zien waar het de laatste 30 minuten druk was |

Hang het kaartje van de WC naast de deur, houd dat van de keuken weg van het fornuis en leg de buitenkaartjes droog.

## Berichten aan iedereen

In `/beheer` onder **Spel** staat **Bericht aan iedereen**. Je stuurt het meteen, of zet het klaar voor een vast tijdstip. Berichten die klaarstaan blijven staan als je een nieuw spel begint. In Cloudflare hoef je niets in te stellen.

Gasten doen dit één keer:

- **Android:** tik in het spel op **Zet meldingen aan** en sta het toe.
- **iPhone (vanaf iOS 16.4):** zet het spel eerst op het beginscherm, open het daar en vul de herstelcode in. Tik dan op **Zet meldingen aan**. De stappen en de code staan in het spel.

Wie geen meldingen aanzet, ziet het bericht op de spelpagina. Een telefoon op stil of met Niet storen aan geeft geen geluid.

## Testen met één telefoon

1. Begin in `/beheer` onder **Spel** een spel en tik op **Test met één telefoon**.
2. Voeg je later locaties toe, tik dan opnieuw op die knop. Meld jezelf aan: kies bovenaan bij **Doe alsof je scant** de gamekaart, en daarna een vrije pas.
3. Start in `/beheer` ronde 1 en ga terug naar de spelpagina.
4. Wissel bovenaan van speler. Scannen kan met echte kaartjes of met de keuzelijst.

## Ontwikkelen

```sh
npm install
cp .dev.vars.example .dev.vars   # wachtwoord voor lokaal gebruik
npm run dev                      # http://localhost:8787
npm test
npm run typecheck
```

| Map | Inhoud |
| --- | --- |
| `src/game/engine.ts` | Alle spelregels, zonder netwerk of klok |
| `src/game/content.ts` | Codenamen, dekmantels en locaties |
| `src/server.ts` | API en opslag |
| `src/push.ts` | Meldingen versleutelen en versturen |
| `src/client/` | Spelpagina, beheerpagina en NFC |

Onderaan elke pagina staat de versie met de commit. Verhoog bij een wijziging `version` in `package.json`.

Punten staan bovenaan `engine.ts`. Rondeduur en hinttijd kies je in de beheerpagina.
