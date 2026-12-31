# NFC World

Feestspel vol geheim agenten, voor een avond met NFC-kaartjes. Spelers scannen kaartjes met hun eigen telefoon en spelen in de browser. Er is geen app nodig.

- **Spelers:** scan de gamekaart, of open `/`.
- **Beheer:** open `/beheer`. Daar regel je alles. Op de computer zie je alle kaartjes en spelers naast elkaar.

## Online zetten (Cloudflare, gratis plan)

1. Maak een account op [dash.cloudflare.com](https://dash.cloudflare.com).
2. Ga naar **Workers & Pages**, kies **Create application**, dan **GitHub** en deze repository.
3. Laat de naam op `nfc-world` staan en kies **Save and Deploy**.
4. Open de Worker en ga naar **Settings**, **Variables and Secrets**, **Add**. Kies type **Secret**, naam `ADMIN_PASSWORD`, en verzin een lang wachtwoord. Kies **Deploy**.
5. Open `https://<jouw-adres>.workers.dev/beheer` in Chrome op je Android-telefoon.

Zet het wachtwoord nooit in deze repository. Zonder wachtwoord blijft de beheerpagina dicht.

De database zit in de Worker (een Durable Object met SQLite) en wordt vanzelf aangemaakt.

## Kaartjes schrijven

1. Tik in `/beheer` op **Maak de set**. Dat zijn 9 kaartjes: een gamekaart, een uitlogkaart, de kluisjes, twee geheime kaarten en vier ID-kaarten. Hoeveel gasten er komen hoef je niet te weten. Zijn er meer dan vier, dan tik je op **5 ID-kaarten erbij**, ook midden in een spel.
2. Tik op **Schrijf lege kaartjes** en volg de stappen. Schrijf met een pen op elk kaartje welk nummer het is.
3. Vul bij elke geheime kaart een raadsel over de verstopplek in.

Leegmaken kan ook, onder **Kaartjes leegmaken**:

- **Gooi inactieve kaartjes leeg** controleert elk kaartje dat je scant en wist het meteen als het niet meedoet. Loopt er een spel, dan doen alle kaartjes in de lijst mee, ook vrije ID-kaarten. Kaartjes die je uit de lijst hebt verwijderd, zijn altijd inactief. Kaartjes met iets anders erop blijven staan.
- **Maak één kaartje leeg** wist elk kaartje, na een bevestiging.

Goed om te weten:

- Schrijven werkt alleen in Chrome op Android en via https ([Web NFC](https://developer.chrome.com/docs/capabilities/nfc)). Anders kun je per kaartje de link kopiëren en met NFC Tools schrijven.
- Het webadres staat op het kaartje. Verandert het adres, dan moet je alle kaartjes opnieuw schrijven. Kies dus eerst je definitieve adres.
- **De kluisjes** horen bij de set en zijn een gewone locatie: naam, tekst en aan of uit kies je zelf. Bij een grote groep kun je bij **Locaties** een tweede plek met kluisjes maken. Iedereen houdt één kluisje, dat op beide plekken opengaat.
- **De uitlogkaart** hang je bij de deur. Wie naar huis gaat, scant hem en bevestigt. De ID-kaart komt vrij voor een ander, en het spel houdt geen rekening meer met die gast.
- Een kluiskaartje uit een oudere versie blijft werken en wordt vanzelf **De kluisjes**.
- Tik in het spel één keer op **Zet scannen aan** (Chrome op Android). Dan leest de open spelpagina de kaartjes zelf en komt er geen nieuwe tab bij. Zonder die knop, en altijd op een iPhone, opent elke scan een nieuwe tab.
- De kaartjes gaan niet op slot. Iedereen met een NFC-app kan ze overschrijven.
- Zonder kaartjes testen kan ook: open de links onder **Link en meer** op verschillende telefoons.

## Met hoeveel mensen

Spelen kan met 2 tot 60 spelers. Je stelt geen aantal in: het spel deelt alleen lijnen uit die passen bij wie er op dat moment is.

## Locaties, sporen en fiches

In `/beheer` staat het tabblad **Locaties**. Links staan ze allemaal, met een nummer: zo vaak gebruiken opdrachten die locatie. Met **Nieuwe locatie** maak je er zelf een. Een locatie is eerst alleen te lezen; met **Bewerk** pas je hem aan, en er verandert pas iets na **Bewaar**.

- **Wat kun je hier doen?** Met **Voeg iets toe** kies je uit een vast lijstje. Een speler kan er een feit over een ander, spullen, een fiche, een loper, een vermomming, een tekst of een opdracht (een lijn) krijgen. Per knop kies je de prijs en hoe vaak het mag.
- In hetzelfde lijstje staan gokken, samen scannen, inbreken in kluisjes, schrijven in het gastenboek, horen waar het druk is en vragen wie er ergens anders was. Een locatie mag er meer hebben.
- **Verwijder** haalt een locatie echt weg. Wat een speler daar nog moest doen, vervalt. Een lijn die hem nodig heeft, vraagt om een andere plek. Maak je later een locatie met dezelfde naam, dan past die er weer in.
- Een andere naam breekt geen lijn: teksten met de oude naam blijven werken.

Met 2 tot 5 spelers zijn vier of vijf locaties waarschijnlijk genoeg. Doen alleen de kluisjes mee, zonder iets anders, dan speel je zonder fiches en sporen.

Voor elke locatie geldt:

- Je scant, je ziet de codenamen van de laatste 3 bezoekers (5 vanaf 20 spelers, en minder als jullie met 2 of 3 zijn), en je komt er zelf bij.
- Je spoor wissen kost 1 fiche. Iedereen begint met 2 fiches.

Een allereerste spel begint met deze voorbeelden. Ze staan niet vast: je kunt ze allemaal aanpassen of weghalen.

| Locatie | Wat je er kunt doen |
| --- | --- |
| Bar | Voor 1 fiche een geheim kopen, of horen wie op een andere locatie was |
| Roulettetafel | Eén keer per 15 minuten een gratis fiche, of 1 fiche inzetten op rood of zwart |
| WC | Niets bijzonders: gewoon een plek waar je een spoor achterlaat, en die een lijn kan gebruiken |
| Keuken | Voor 2 fiches een loper maken, één keer per halfuur |
| Tuin | Samen binnen 2 minuten scannen: allebei 1 fiche, één keer per avond per duo |
| Schuur | Eén keer per halfuur een vermomming: je volgende spoor krijgt een valse codenaam |
| Kapstok | Eén keer per halfuur een aanwijzing over iemand |
| Balkon | Zien waar het de laatste 30 minuten druk was |
| Kluisjes | Je eigen gegevens bekijken, of in het kluisje van een ander de codenaam vinden |
| Gastenboek | Een berichtje achterlaten en die van anderen lezen. Berichtjes blijven ook na een nieuw spel staan |

Hang het kaartje van de WC naast de deur, houd dat van de keuken weg van het fornuis en leg de buitenkaartjes droog.

## Regie

Onder **Regie** staat links elk kaartje: locaties, voorwerpen, ID-kaarten en geheime kaarten. In het midden staat de telefoon van een speler, rechts staat wie er is en wat er loopt.

- Klik op een speler om die over te nemen, ook een echte gast. Je ziet dan precies wat die speler ziet.
- Klik op een kaartje om het te scannen als die speler. Klik op spullen om ze te geven of af te pakken.
- Laat een opdracht lukken of mislukken, stop een lijn, of deel met **Deel nu rond** meteen nieuwe lijnen uit.
- **Groot openen** zet de speler op de hele pagina. Op je telefoon kun je zo met echte kaartjes testen als iemand anders.

Is er nog niets, dan maakt **Zet alles klaar** alle kaartjes, een spel en vier testspelers. Begin een nieuw spel voordat je met echte gasten speelt.

## Lijnen

Een lijn is een groepje opdrachten die op elkaar aansluiten, met rollen voor verschillende spelers. Onder **Lijnen** pas je ze aan. Je ziet de kaart die de speler krijgt, en eronder staat in gewone zinnen wat er daarna gebeurt. Elke opdracht heeft een nummer en een eigen **Bewerk**, **Bewaar** en **Annuleer**, en er kunnen er meer tegelijk openstaan. Bewaar je er een, dan blijft wat je in een andere typte daar staan, nog niet bewaard. Naam, rollen en start van de lijn hebben bovenaan hun eigen **Bewerk**.

Met de pijl klap je een opdracht in tot alleen de titel. **+ Volgende opdracht** zet er een direct onder die er meteen op volgt; stond er al een vervolg, dan komt de nieuwe ertussen. Met ↑ en ↓ schuif je, en volgden de twee op elkaar, dan draait de volgorde in het spel mee. Schuiven, toevoegen en kopiëren gaat meteen in.

- **Beginnen:** een lijn weet zelf niet hoe hij begint. Een locatie, een gevonden kaart, de ID-kaart, binnenkomst, vaste tijden of een opdracht uit een andere lijn verwijst ernaar. Bij de lijn staat dan **Wordt gestart door**.
- **Terug in de lijn:** een uitkomst mag naar een eerdere opdracht verwijzen. De speler krijgt die dan opnieuw, behalve als die nog openstaat of net is weggegooid. Gaat een kring vanzelf rond, zonder dat iemand iets doet, dan houdt hij op: bij alleen lezen meteen, en bij te laat zijn na drie keer.
- **Verder in een andere lijn:** kies bij een uitkomst "begint aan een lijn". Met **Nieuwe lijn...** maak je hem meteen. Kan de volgende lijn nog niet, bijvoorbeeld door te weinig spelers, dan begint hij zodra het wel kan. Een speler doet elke lijn één keer.
- **Stories:** een story is het hele verhaal en verwijst naar lijnen. Een lijn mag in meer stories zitten. Op de storypagina staan alle lijnen onder elkaar, in de volgorde waarin ze uit elkaar volgen. Iedere speler volgt het verhaal in eigen tempo.
- **Spullen:** elk item heeft een plaatje (een emoji), een uitleg en een regel over wat je ermee kunt. Ook kies je of het te stelen is; dat vinkje doet nu nog niets, want stelen zit nog niet in het spel.
- **Teams:** een speler hoort bij één team of bij geen. Een uitkomst ("komt bij een team") of een knop op een locatie zet je erin. Teams beheer je bij **Spullen en teams**, met een naam en een uitleg. Een speler leest de uitleg alleen bij het eigen team, bij **Ik** onder **Geheime identiteit**.
- **Gebeurtenissen:** een schakelaar voor het hele feest, bijvoorbeeld een bom: nog niet gebeurd, of wel. Hij gaat om met een knop in Regie, door een uitkomst ("zet in gang") of op een vaste tijd. Er gebeurt dan meteen niets, tenzij je er een bericht, lijn of spullen bij kiest, voor iedereen, één team of wie hem aanzette. Daarna werkt hij als voorwaarde bij een locatie of start, en per uitkomst kies je **altijd**, **na** of **voor** de gebeurtenis. Een nieuw spel zet alles terug.
- **Uitroepteken:** in de lijst staat achter een lijn hoeveel je nog moet invullen, zoals een plek die niet gekozen is.
- **Voorwaarden:** bij een knop of start op een locatie, en bij de ID-kaart, kies je met **+ Voorwaarde** wanneer hij geldt: spullen, een team, of een lijn die klaar is. Bij de ID-kaart kan het ook over de ander gaan, of over hetzelfde of een ander team.
- **Opdrachten:** scannen, antwoorden of alleen lezen. Met tijd, pogingen en een grote klok als je wilt.
- **En dan:** bij lukken, mislukken of elke keuze krijgt iemand een opdracht, spullen, een briefje, een fiche of een hint.
- **In een tekst** wordt `{Doelwit}` de naam van die speler, `{codenaam Doelwit}` de codenaam, `{feit Doelwit}` iets uit de dekmantel en `{de bar}` de naam van die plek.
- **Testen:** **Geef aan** zet een opdracht meteen bij de speler op de telefoon ernaast.

Echte lijnen staan niet in deze code, want die is openbaar. Met **Laad lijnen uit een bestand** zet je ze in het spel, en met **Bewaar alles als bestand** maak je een reservekopie. Zet zo'n bestand nooit in deze repository; lokaal hoort het in `verhaal/`, die map slaat git over.

Een lijn verwijst naar een plek, niet naar een kaartje. Welk kaartje bij welke plek hoort, kies je bij **Kaartjes** onder **Plekken in de lijnen**. Een lijn die nog niet af is, begint nooit vanzelf. Pas je een lijn aan, dan verandert er niets aan wat al loopt.

## Hoe een avond loopt

Er zijn geen rondes, geen punten en geen einde. Iedereen houdt de hele avond dezelfde codenaam. Bij binnenkomst krijg je een eerste lijn. Daarna komt er elk halfuur een nieuwe, tenzij je al 4 opdrachten hebt. Hoe vaak dat gebeurt, kies je onder **Spel**.

De speler heeft onderaan drie tabbladen. **Hier** is de kaart die je net scande; die springt vanzelf open. **Missies** zijn de opdrachten. **Ik** heeft je spullen, berichten, dossier, geheime identiteit en logboek; bijna alles is ingeklapt, tegen meekijkers. Een stipje zegt dat er iets nieuws is.

Bij **Missies** ziet de speler één opdracht groot en de rest als balk. Kleur en woord zeggen hoe het ervoor staat. Een opdracht met een grote klok telt bovenaan af. Met **Gooi weg** is een opdracht mislukt, zodat de anderen verder kunnen. Oude opdrachten staan in het **Menu**. Wie twee uur niets van zich liet horen, krijgt geen nieuwe opdrachten.

Wil je napraten, tik dan onder **Spel** op **Open de dossiers om na te praten**. Lopende opdrachten vervallen dan.

## Vaste teksten

Teksten staan los van de code. In `/beheer` onder **Spel**, bij **Vaste teksten**, vul je in wie de opdrachten ondertekent, de titel, het welkom en de meldingen. Dat kan op elk moment, ook midden op de avond.

- Een nieuwe afzender geldt vanaf de volgende opdracht of het volgende bericht. Wat al ondertekend is, blijft zo.
- Bij **Kaartjes** geef je elke geheime kaart een eigen tekst, en bij **Locaties** elke locatie. Een gevonden tekst komt in het dossier van de vinder. Een geheime kaart kan ook alleen tekst bevatten, of spullen uit een lijn.
- De teksten blijven staan als je een nieuw spel begint. Maak je een veld leeg, dan komt de oude tekst terug.
- Zet het verhaal niet in deze repository, want gasten kunnen meelezen zolang die openbaar is.

## Bericht aan iedereen

In `/beheer` onder **Spel** staat **Bericht aan iedereen**. Je stuurt een hint of een eigen bericht. Dat kan meteen of op een vast tijdstip, en je kunt het om de zoveel minuten laten terugkomen. Berichten die klaarstaan blijven staan als je een nieuw spel begint. In Cloudflare hoef je niets in te stellen.

Gasten doen dit één keer:

- **Android:** tik in het spel op **Zet meldingen aan** en sta het toe.
- **iPhone (vanaf iOS 16.4):** zet het spel eerst op het beginscherm, open het daar en vul de herstelcode in. Tik dan op **Zet meldingen aan**. De stappen en de code staan in het spel. Een kaartje opent altijd Safari, ook met het spel op het beginscherm. Alleen op een iPhone meldt het spel dat, met of je bent aangemeld en of meldingen aanstaan.

Wie geen meldingen aanzet, ziet het bericht op de spelpagina. Een telefoon op stil of met Niet storen aan geeft geen geluid.

## Ontwikkelen

```sh
npm install
cp .dev.vars.example .dev.vars   # wachtwoord voor lokaal gebruik
npm run dev                      # http://localhost:8787
npm test
npm run typecheck
node demo.mjs                    # proefversie in één bestand, zonder server
```

| Map | Inhoud |
| --- | --- |
| `src/game/engine.ts` | Alle spelregels, zonder netwerk of klok |
| `src/game/lines.ts` | Lijnen: opdrachten die op elkaar aansluiten |
| `src/game/edit.ts` | Opdrachten toevoegen, kopiëren, schuiven en weghalen in een lijn |
| `src/game/starts.ts` | Wat een lijn laat beginnen, voorwaarden, teams en stories |
| `src/game/starters.ts` | De ene voorbeeldlijn en de voorbeeldlocaties |
| `src/game/tell.ts` | Vertelt een lijn na in gewone zinnen |
| `src/game/content.ts` | Codenamen, dekmantels, locaties en vaste teksten |
| `src/api.ts` | Vertaalt een verzoek naar een spelregel |
| `src/server.ts` | Inloggen en opslag |
| `src/push.ts` | Meldingen versleutelen en versturen |
| `src/client/` | Spelpagina, beheerpagina en NFC |

Onderaan elke pagina staat de versie met de commit. Verhoog bij een wijziging `version` in `package.json`.

Wachttijden staan bovenaan `engine.ts` en in `content.ts`.
