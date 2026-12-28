# NFC World

Feestspel vol geheim agenten, voor een avond met NFC-kaartjes. Spelers scannen kaartjes met hun eigen telefoon en spelen in de browser. Er is geen app nodig.

- **Spelers:** scan de gamekaart, of open `/`.
- **Beheer:** open `/beheer`. Daar maak en schrijf je kaartjes en stuur je iedereen een ping. Je ziet er geen codenamen, dus je kunt zelf meespelen.

## Online zetten (Cloudflare, gratis plan)

1. Maak een account op [dash.cloudflare.com](https://dash.cloudflare.com).
2. Ga naar **Workers & Pages**, kies **Create application**, dan **GitHub** en deze repository.
3. Laat de naam op `nfc-world` staan en kies **Save and Deploy**.
4. Open de Worker en ga naar **Settings**, **Variables and Secrets**, **Add**. Kies type **Secret**, naam `ADMIN_PASSWORD`, en verzin een lang wachtwoord. Kies **Deploy**.
5. Open `https://<jouw-adres>.workers.dev/beheer` in Chrome op je Android-telefoon.

Zet het wachtwoord nooit in deze repository. Zonder wachtwoord blijft de beheerpagina dicht.

De database zit in de Worker (een Durable Object met SQLite) en wordt vanzelf aangemaakt.

## Kaartjes schrijven

1. Tik in `/beheer` op **Maak de set**. Dat zijn 9 kaartjes: een gamekaart, een uitlogkaart, de kluisjes, twee geheime kaarten en vier passen. Hoeveel gasten er komen hoef je niet te weten. Zijn er meer dan vier, dan tik je op **5 passen erbij**, ook midden in een spel.
2. Tik op **Schrijf lege kaartjes** en volg de stappen. Schrijf met een pen op elk kaartje welk nummer het is.
3. Vul bij elke geheime kaart een raadsel over de verstopplek in.

Leegmaken kan ook, onder **Kaartjes leegmaken**:

- **Gooi inactieve kaartjes leeg** controleert elk kaartje dat je scant en wist het meteen als het niet meedoet. Loopt er een spel, dan doen alle kaartjes in de lijst mee, ook vrije passen. Kaartjes die je uit de lijst hebt verwijderd, zijn altijd inactief. Kaartjes met iets anders erop blijven staan.
- **Maak één kaartje leeg** wist elk kaartje, na een bevestiging.

Goed om te weten:

- Schrijven werkt alleen in Chrome op Android en via https ([Web NFC](https://developer.chrome.com/docs/capabilities/nfc)). Anders kun je per kaartje de link kopiëren en met NFC Tools schrijven.
- Het webadres staat op het kaartje. Verandert het adres, dan moet je alle kaartjes opnieuw schrijven. Kies dus eerst je definitieve adres.
- **De kluisjes** horen bij de set en zijn een gewone locatie: naam, tekst en aan of uit kies je zelf. Bij een grote groep kun je onder **Eigen locatie toevoegen** een tweede plek met kluisjes maken. Iedereen houdt één kluisje, dat op beide plekken opengaat.
- **De uitlogkaart** hang je bij de deur. Wie naar huis gaat, scant hem en bevestigt. De pas komt vrij voor een ander, en het spel houdt geen rekening meer met die gast.
- Een kluiskaartje uit een oudere versie blijft werken en wordt vanzelf **De kluisjes**.
- Tik in het spel één keer op **Zet scannen aan** (Chrome op Android). Dan leest de open spelpagina de kaartjes zelf en komt er geen nieuwe tab bij. Zonder die knop, en altijd op een iPhone, opent elke scan een nieuwe tab.
- De kaartjes gaan niet op slot. Iedereen met een NFC-app kan ze overschrijven.
- Zonder kaartjes testen kan ook: open de links onder **Link en meer** op verschillende telefoons.

## Met hoeveel mensen

Spelen kan met 2 tot 60 spelers. Je stelt geen aantal in: missies, bezoekerslijsten en events kijken steeds naar wie er op dat moment is. Met 2 of 3 mensen is het een duel in plaats van een feest:

- Met 2 spelers krijg je geen missie **Leg contact**, want er is maar één ander. Je breekt in om de codenaam van de ander te vinden.
- **Breng een toost uit** komt pas vanaf 4 spelers.
- Maak locaties en vul raadsels in bij de geheime kaarten. Zonder die twee is er na de eerste missieping weinig nieuws te doen.

## Locaties, sporen en fiches

Tik in `/beheer` onder **Locaties** op **Maak de 9 locaties** en schrijf de nieuwe kaartjes. Per locatie kies je naam, soort en of die meedoet. Met 2 tot 5 spelers zijn vier of vijf locaties waarschijnlijk genoeg. Doen alleen de kluisjes mee, dan speel je zonder fiches en sporen.

Voor elke locatie geldt:

- Je scant, je ziet de codenamen van de laatste 3 bezoekers (5 vanaf 20 spelers, en minder als jullie met 2 of 3 zijn), en je komt er zelf bij.
- Je spoor wissen kost 1 fiche. Iedereen begint met 2 fiches.

| Locatie | Wat je er kunt doen |
| --- | --- |
| Bar | Voor 1 fiche een geheim kopen, of horen wie op een andere locatie was |
| Roulettetafel | Eén keer per 15 minuten een gratis fiche, of 1 fiche inzetten op rood of zwart |
| WC | Het laatste briefje lezen, en één keer per halfuur zelf een briefje achterlaten |
| Keuken | Voor 2 fiches een loper maken, één keer per halfuur |
| Tuin | Samen binnen 2 minuten scannen: allebei 1 fiche, één keer per avond per duo |
| Schuur | Eén keer per halfuur een vermomming: je volgende spoor krijgt een valse codenaam |
| Kapstok | Eén keer per halfuur een aanwijzing over iemand |
| Balkon | Zien waar het de laatste 30 minuten druk was |
| Kluisjes | Je eigen gegevens bekijken, of in het kluisje van een ander de codenaam vinden |
| Gastenboek | Een berichtje achterlaten en die van anderen lezen. Het speelt niet mee: geen missies, sporen of fiches. Berichtjes blijven ook na een nieuw spel staan |

Hang het kaartje van de WC naast de deur, houd dat van de keuken weg van het fornuis en leg de buitenkaartjes droog.

## Hoe een avond loopt

Er zijn geen rondes, geen punten en geen einde. Zodra je een spel begint, is alles te ontdekken. Iedereen houdt de hele avond dezelfde codenaam.

De balk van een missie laat met kleur en een woord zien hoe die ervoor staat: geel is nieuw (de eerste 10 minuten), blauw is bezig, paars is even wachten op een ander of op de klok, rood is bijna te laat (alleen bij events, de laatste 2 minuten), groen is klaar en grijs is weggegooid. Tik op de balk om de missie in te klappen.

Met **Gooi weg** verdwijnt een missie zonder straf. In het **Menu** staan weggegooide en afgeronde missies, en met **Toch doen** haal je er een terug. Een weggegooide opdracht uit een event gaat naar een andere speler en komt niet terug.

Een missie blijft staan tot hij klaar is of tot je hem weggooit. Een gelukte missie geeft een fiche en een nieuwe aanwijzing. Wat iemand al vond voordat de missie kwam, telt meteen mee. Wie later komt, krijgt direct een missie als er al een missieping was.

Wil je napraten, tik dan in `/beheer` op **Open de dossiers om na te praten**. Geplande pings vervallen dan. Scannen kan gewoon nog.

## Het verhaal

Het verhaal staat los van de code. In `/beheer` onder **Verhaal** vul je in wie de missies ondertekent, en alle vaste zinnen, vragen en woordenlijstjes. Dat kan op elk moment, ook midden op de avond.

- Een nieuwe afzender geldt vanaf de volgende missie of het volgende bericht. Wat al ondertekend is, blijft zo.
- Bij **Kaartjes** geef je elke geheime kaart en elke locatie een eigen tekst. Een gevonden tekst komt in het dossier van de vinder. Een geheime kaart kan ook alleen tekst bevatten, zonder hint of loper.
- Het verhaal blijft staan als je een nieuw spel begint. Maak je een veld leeg, dan komt de oude tekst terug.
- Zet het verhaal niet in deze repository, want gasten kunnen meelezen zolang die openbaar is.

## Events

Een event is een korte reeks opdrachten die op elkaar aansluiten. Speler 1 krijgt bijvoorbeeld de opdracht om op de bar te letten, en een minuut later moet speler 2 daar iets afleveren. In `/beheer` onder **Events** schrijf je ze zelf, of je begint met **Zet voorbeelden klaar**. Ze werken vanaf 2 spelers, tenzij er een hoger aantal bij staat.

1. Tik op **Start**. Het spel kiest de spelers, en wie nog weinig te doen kreeg gaat voor.
2. **Naar een plek gaan** is gelukt zodra de speler het kaartje op die plek scant, binnen de tijd.
3. **Opletten** is gelukt als de speler een naam doorgeeft van iemand die daar in die tijd scande. Dat mag één keer, tot 5 minuten na afloop.
4. Wie iets aflevert zonder dat de oplettende speler de goede naam doorgeeft, krijgt een extra fiche.

Je hebt alleen kaartjes bij de locaties nodig. Een echt voorwerp mag, maar het spel controleert het niet. Een stap kan een tijd na de vorige beginnen, of pas als de vorige gelukt is. Mislukt die, dan vervalt de rest.

Je events blijven staan als je een nieuw spel begint. Pas je een event aan, dan verandert er niets aan wat al loopt.

## Ping iedereen

In `/beheer` onder **Spel** staat **Ping iedereen**. Je stuurt een missie, een hint of een eigen bericht. Dat kan meteen of op een vast tijdstip, en je kunt het om de zoveel minuten laten terugkomen. Pings die klaarstaan blijven staan als je een nieuw spel begint. In Cloudflare hoef je niets in te stellen.

Gasten doen dit één keer:

- **Android:** tik in het spel op **Zet meldingen aan** en sta het toe.
- **iPhone (vanaf iOS 16.4):** zet het spel eerst op het beginscherm, open het daar en vul de herstelcode in. Tik dan op **Zet meldingen aan**. De stappen en de code staan in het spel. Een kaartje opent altijd Safari, ook met het spel op het beginscherm. Alleen op een iPhone meldt het spel dat, met of je bent aangemeld en of meldingen aanstaan.

Wie geen meldingen aanzet, ziet het bericht op de spelpagina. Een telefoon op stil of met Niet storen aan geeft geen geluid.

## Testen met één telefoon

1. Begin in `/beheer` onder **Spel** een spel en tik op **Test met één telefoon**.
2. Voeg je later locaties toe, tik dan opnieuw op die knop. Meld jezelf aan: kies bovenaan bij **Doe alsof je scant** de gamekaart, en daarna een vrije pas.
3. Stuur in `/beheer` een missie naar iedereen en ga terug naar de spelpagina.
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
| `src/game/events.ts` | Events: opdrachten die op elkaar aansluiten |
| `src/game/content.ts` | Codenamen, dekmantels, locaties en voorbeeldevents |
| `src/server.ts` | API en opslag |
| `src/push.ts` | Meldingen versleutelen en versturen |
| `src/client/` | Spelpagina, beheerpagina en NFC |

Onderaan elke pagina staat de versie met de commit. Verhoog bij een wijziging `version` in `package.json`.

Wachttijden staan bovenaan `engine.ts` en in `content.ts`. Na hoeveel minuten een missie een extra hint geeft, kies je in de beheerpagina.
