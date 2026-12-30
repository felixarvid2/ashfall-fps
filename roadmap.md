# Roadmap: bättre grafik

Skriven 2026-12-30, utifrån renderkoden i `src/render/` och skärmbilder från gården, Cinder Flats, Hydroponic Vaults och reläet.

**Status 2026-12-30:** etapp 0 och 1 är byggda, och etapp 2 är påbörjad på gården, Slag Fields och reläet. Bildfrekvensen är ännu inte mätt på ett riktigt grafikkort. Avsnittet "Hur det ser ut i dag" beskriver läget före arbetet.

## Kort version

Modellerna är inte det stora problemet. Vapen, fiender och rekvisita har normal- och roughness-kartor. **Marken, väggarna och plattformarna har bara en färgtextur**, och de fyller större delen av bilden. Dessutom saknas efterbehandling helt, och ljuset kommer från en generisk studiomiljö.

Mest effekt för arbetet, i ordning:

1. HDR-kedja med ambient occlusion, bloom och färggradering.
2. Riktiga material på mark och väggar.
3. Ljussättning per sektor: egen miljöbelysning, ljussonder och fler ljus.
4. Bryt upp lådformerna i banan.

De tre första kräver inga nya 3D-modeller och inga Meshy-krediter.

## Hur det ser ut i dag

| Område | Nuläge i koden | Vad det gör med bilden |
|---|---|---|
| Bandelar | `SURF` i `level.ts`: en färgtextur, fast roughness, ingen normalkarta | Platta ytor som ser målade ut, tydligast på containern i gården och reläets däck |
| Upprepning | Texturen upprepas var 2–6:e meter. Bara Cinder-askan har en shader som bryter mönstret | Synligt rutnät på väggar och golv |
| Geometri | Väggar, ramper och plattformar är rena lådor med vassa kanter | Banan läses som en prototyp trots detaljerad rekvisita |
| Miljöljus | `RoomEnvironment` (ett studiorum) används i alla sektorer | Metall speglar fel plats, och sektorerna får samma grundljus |
| Skuggor | En sol, 1536 px över 52 × 52 m. Ingen skugga inomhus | Skuggor försvinner ungefär 26 m bort, och föremål i Vaults ser ut att sväva |
| Punktljus | 3 delade ljus, inga skuggor | Lampor, eld och skott konkurrerar om samma tre platser |
| Efterbehandling | Ingen. Scenen ritas direkt till skärmen med ACES | Ingen kontaktskugga, ingen glöd runt eld och lumen, ingen gradering |
| Dimma | Jämn exponentiell dimma | Ingen djupkänsla i höjdled, hård horisont i Cinder Flats |
| Dekaler | 28 stycken med samma textur | Striden lämnar få spår |
| Inställningar | Bara render scale | Tyngre effekter går inte att stänga av på svagare datorer |
| Texturminne | Cirka 0,90 GB vid start, plus 0,13–0,34 GB per gren | Inget utrymme för fler kartor utan komprimering |

## Beslut (2026-12-30)

- **Måldator:** bärbar med RTX 5060 och 8 GB videominne. Hög är förvald nivå och ska hålla 60 fps i skärmens fulla upplösning, helst 120 fps i 1080p.
- **Stil:** smutsig, jordnära industri. Rost, sot, damm och oljefläckar, dämpade ytor och få men starka ljuskällor.

## Ramar

- **Inga händer eller armar**, varken i modeller, konceptbilder eller kortbilder.
- **De 542 permanenta Meshy-krediterna rörs inte.** Etapp 0–4 kräver ingen Meshy. Etapp 5 använder bara nya månadskrediter, efter ditt godkännande.
- **Texturer hålls på 1024 px.** Skärpan ska komma från detaljkartor och bättre material.
- **Spelbarheten går först.** Fiender, varningsringar och attacker måste synas minst lika bra som i dag. `flashIntensity` ska även styra bloom från blixtar.
- **Simuleringen ändras inte.** Allt utom kollisionsneutral dekor hör hemma i `src/render/`, så seeds och bottester ger samma resultat.
- **Artefakten ska fungera.** Högst 512 filer per version (277 används i dag), och allt måste laddas från artefaktens egna filer.

## Etapp 0: Mätning och kvalitetsnivåer (liten)

Prestanda på ett riktigt grafikkort är aldrig uppmätt. Alla körningar hittills har gjorts med mjukvarurendering, som inte säger något om bildfrekvensen.

- [x] Fasta kameralägen: gården, Slag, Cinder, tre Vaults-hallar, reläet och en stor strid. Ett skript tar samma bilder före och efter varje ändring.
- [x] Bildtidsmätare i debugvyn (F3): p50, p95, p99, GPU-tid, draw calls, trianglar.
- [x] Grafiktest i inställningsmenyn som mäter alla kameralägen, visar grafikkortets namn och ger en text att kopiera.
- [x] Grafikinställning med Låg, Medel, Hög och Ultra, plus egna reglage för skuggor, AO och bloom. Låg ska motsvara dagens utseende.
- [x] Automatisk sänkning av 3D-upplösningen när bildtiden ligger över målet. Bara testad med enhetstester.
- [ ] Utgångsmätning på din dator.

**Klart när:** det finns uppmätta tider på ett riktigt grafikkort för alla kameralägen.

**Mål:** 60 fps på Hög i skärmens fulla upplösning och 120 fps i 1080p på RTX 5060 Laptop. Medel och Låg finns kvar för svagare datorer.

**Att kontrollera:** bärbara datorer med två grafikkretsar kan låta webbläsaren köra på den integrerade. Mätningen måste därför visa vilket grafikkort som faktiskt används.

## Etapp 1: HDR-kedja (medel, störst effekt direkt)

Bygg ny fil `src/render/post.ts` och flytta de tre `render`-anropen i `index.ts` dit.

Ordning: värld → ambient occlusion → vapen → bloom → tonmappning och gradering → kantutjämning → skadeblixt.

- [x] **HalfFloat-mål med 4× MSAA.** Egna shaders använder redan `tonemapping_fragment`, som three.js stänger av vid rendering till mål, så tonmappningen hamnar bara i slutpasset.
- [x] **Ambient occlusion** i halv upplösning, före vapnet. Eget pass i stället för `GTAOPass`, som inte gav någon skugga på golv sedda från låg vinkel.
- [x] **Bloom** med hög tröskel: eld, slaggsprickor, lumen, spolar, lampor och mynningsflammor. Emissiva värden behöver kalibreras över 1,0.
- [x] **Gradering per sektor** i slutpassets shader (ingen LUT behövdes), som tonas i samma zoner som `Atmosphere`: varm rost i raffinaderiet, kall aska i Cinder, grönvitt i Vaults.
- [x] AgX valt framför ACES, med lite högre exponering och kontrast.
- [x] Svag vinjett och brus mot bandning i himlen.

**Risk:** additiva effekter blandas i linjär HDR i stället för sRGB och byter ljusstyrka. Alla effekter i `fx.ts` och `enemyFx.ts` måste ses över.

**Klart när:** rekvisita står förankrad på marken, eld och lumen glöder, och varningsringarna syns lika bra som i dag.

## Etapp 2: Material på mark och väggar (medel, störst effekt totalt)

- [ ] **Normal- och ORM-kartor** (occlusion, roughness, metalness) för alla 18 marktexturer. *5 klara: grus, plåt, betong, galler och slagg.* Börja med att räkna fram dem ur färgtexturerna med ett skript i `scripts/assets/`. Byt ut de som inte håller mot CC0-material, och dokumentera källan i `docs/ASSETS.md`.
- [ ] **Gemensam ytshader** (`surface.ts`, i bruk på grus, slagg, betong, metall, rost och transportband; aska och Vaults återstår) som ersätter `dunify` och `growLit` som separata specialfall:
  - bryter upprepningen genom att blanda två skalor med världsbrus,
  - triplanar projektion på lutande ytor,
  - detaljnormal på nära håll,
  - smuts, rost och rinnmärken efter höjd och lutning.
- [ ] **Blandade markmaterial.** Aska som driver mot väggar, slagg som går över i grus, mossa som kryper in över kakel. Styrs av en mask per sektor, så att raka materialgränser försvinner.
- [ ] **Vått och torrt.** Pölarna i Vaults finns redan. Ge dem krusningar och riktig spegling av miljöljuset, och lägg oljefläckar i gården.
- [ ] **KTX2-komprimering** av alla texturer. BC7 och ASTC tar ungefär en fjärdedel av okomprimerad RGBA, så 0,90 GB vid start bör bli runt 0,25 GB.

**Ordning:** 18 nya normalkartor och 18 ORM-kartor tar cirka 0,2 GB okomprimerat. Komprimeringen bör därför vara klar innan alla sektorer får nya kartor.

**Att lösa för KTX2:**
- `makeHueEmissive` och `makeCrackEmissive` läser pixlar i webbläsaren, vilket inte går med komprimerade texturer. Glödmaskerna måste bakas i byggsteget.
- Ett kodningsverktyg (KTX-Software) behövs i byggmiljön. Det är inte installerat.
- Avkodaren använder wasm i en worker. Testa det i artefakten innan resten konverteras.

**Klart när:** ingen av de fasta kameravyerna visar ett tydligt rutnät, och startminnet ligger under 0,4 GB.

## Etapp 3: Ljus (stor) – klar

- [x] **Miljöbelysning per sektor.** Tre kartor (raffinaderi, Cinder, Vaults) ritas en gång vid start av små procedurscener i `sectorEnv.ts` och byts i zongränsen. Gäller både världen och vapnet. Låg behåller `RoomEnvironment`.
- [x] **Studsat ljus**, men som en bakad ljusvolym i stället för `LightProbeGridWebGL`. Addonen väljer volym efter objektets mittpunkt, och våra väggar och golv är hopslagna till ett objekt per material, så den hade bara klarat en enda volym för hela banan. `scripts/assets/light-volume.mjs` räknar ut öppenhet och studsljus (sol, odlingslampor, slagg) för hela banan på cirka 10 sekunder till en fil på 0,5 MB. Kör om skriptet när lådorna i banan ändras; ett test säger till.
- [x] **Kaskadskuggor** med `SunLight` i three.js: två nivåer i stället för tre, räckvidd 110 m på Hög. `CSM` valdes bort eftersom den tar över materialens shaderkrokar. Solen står lägre och är starkare, så att ytor får en ljus och en skuggad sida.
- [x] **Skuggor inomhus.** Ett (Hög) eller två (Ultra) spotljus med skugga som följer spelaren mellan fasta platser i Vaults. Skuggan ritas om varje bild bara när fiender är nära, annars två gånger i sekunden.
- [x] **Större ljuspool:** 8 på Hög, 12 på Ultra, 3 på Låg. Explosioner och eld har förtur, vanliga lampor tonas. Antalet kan behöva sänkas när benchmarken har körts på RTX 5060.
- [x] **Höjddimma** som ligger tätare vid marken, med ljusare dimma mot solen.
- [x] **Ljusstrålar** under utvalda odlingslampor, vid strålkastarna, över slaggen och runt reläfyren.

**Klart när:** varje sektor går att känna igen på ljuset i en suddad, avfärgad skärmbild. Kontrollerat med `scripts/bench/blurcheck.mjs`: raffinaderiet, Cinder Flats och Vaults skiljer sig tydligt. Gården och slaggfälten liknar varandra, eftersom de delar himmel.

**Inte mätt:** bildtid på RTX 5060. Benchmarkrapporten skriver ut vilka ljusfunktioner som var på.

## Etapp 4: Form, himmel och effekter (stor)

**Banan**
- [ ] Fasade kanter på alla lådor, genererade i `boxGeometry`. Kanterna fångar ljus och tar bort prototypkänslan. Kollisionen är oförändrad.
- [ ] Modulära påbyggnader på stora väggar: balkar, ribbor, rör, kabelstegar, paneler och trasiga krön. Instansieras via `propBatch.ts`.
- [ ] Övergångar mellan vägg och mark: grushögar, askdrivor, rötter och skräp.
- [ ] Ytdekaler: skyltmålning, sot, läckage, däckspår.
- [ ] Längre bort: siluetter i två till tre lager och himmel med rökmoln, så att horisonten i Cinder Flats inte slutar i en rak linje.

**Strid**
- [ ] Mjuka partiklar som tonas mot djupet, och rök med animerade texturer och ljus.
- [ ] Dekaler per vapen och yta (brännmärke, hål, stänk, slagg), 128 på Hög.
- [ ] Värmedaller över ugnar, askgropar och överhettade vapen.
- [ ] Kroppar som löses upp med glöd i kanten efter dödsanimationen.

**Fiender och vapen**
- [x] Kantljus på fiender, så att de skiljer sig från bakgrunden även med mer kontrast i bilden.
- [ ] Egna gångcykler för Smelter Priest, Smelter Zealot och Scorched Miner, och varianter för hundarna.
- [ ] Vapnen får sektorns miljöljus, glödande delar som svarar på värme och laddning, och sot som byggs upp. Vapnen svävar fortfarande fritt.

**Klart när:** en förstagångstittare inte kan peka ut var banan består av lådor.

## Etapp 5: Nya modeller (kräver godkännande)

Görs sist. Bättre ljus och material lyfter alla befintliga modeller och visar vilka som faktiskt behöver bytas.

- [ ] Lista de modeller som ser sämst ut i de fasta kameravyerna efter etapp 4.
- [ ] Modulära väggar, plattformskanter och ramper för varje sektor.
- [ ] Bygg om LOD:er som renderaren avvisar: `lumen_growth`, `cable_bundle`, `damaged_radio` och flera Ashfall-föremål. Kräver inga krediter.
- [ ] Kostnadsförslag innan något genereras.

## Inte nu

- **WebGPU.** Det ger bättre tillgång till ljus i kluster, studsljus i skärmrymd och temporal kantutjämning. Alla våra `ShaderMaterial` och `onBeforeCompile`-ändringar måste däremot skrivas om i TSL. Ta upp frågan igen efter etapp 3, om ljusmängden är det som begränsar.
- **Skärmrymdsreflektioner.** Dyrt och brusigt i snabb rörelse. Pölarna klarar sig med miljökartan.
- **Rörelseoskärpa och skärpedjup under strid.** Gör det svårare att sikta.
- **2K-texturer.** Fyra gånger minnet för liten vinst jämfört med detaljnormaler.

## Kontroll efter varje etapp

1. Samma kameralägen före och efter, sida vid sida.
2. Bildtider på alla kvalitetsnivåer, jämfört med etapp 0.
3. Texturminne och laddtid.
4. En stridsbild per sektor: syns alla fiender och varningar?
5. Alla tester och en hel botkörning per gren utan konsolfel.
6. Artefakten byggs och laddar utan saknade filer.

## Rekommenderad start

Etapp 0 och 1, och sedan etapp 2 enbart på **gården**. Gården är det första spelaren ser, och den visar om riktningen håller innan resten av banan görs om.

## Att bestämma

- **Får nästa månads Meshy-krediter användas till etapp 5?**
