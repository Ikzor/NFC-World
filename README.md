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

1. Kies in `/beheer` het aantal spelers en tik op **Maak de set** (5 spelers is 9 kaartjes).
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

## Testen met één telefoon

1. Begin in `/beheer` onder **Spel** een spel en tik op **Test met één telefoon**.
2. Meld jezelf aan: kies bovenaan bij **Doe alsof je scant** de gamekaart, en daarna een vrije pas.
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
| `src/game/content.ts` | Codenamen en dekmantels |
| `src/server.ts` | API en opslag |
| `src/client/` | Spelpagina, beheerpagina en NFC |

Onderaan elke pagina staat de versie met de commit. Verhoog bij een wijziging `version` in `package.json`.

Punten staan bovenaan `engine.ts`. Rondeduur en hinttijd kies je in de beheerpagina.
