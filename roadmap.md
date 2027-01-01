# Roadmap: bättre grafik

Skriven 2026-12-30, utifrån renderkoden i `src/render/` och skärmbilder från gården, Cinder Flats, Hydroponic Vaults och reläet.

**Status 2027-01-01:** etapp 0, 1, 3, 4 och 5 är byggda, och etapp 6–9 är förslag. Etapp 2 är delvis klar: gården, Slag Fields och reläet har fått nya material. Bildfrekvensen är ännu inte mätt på ett riktigt grafikkort. Avsnittet "Hur det ser ut i dag" beskriver läget före arbetet.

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
- **De permanenta Meshy-krediterna (445 kvar) rörs inte utan ditt ja.** Etapp 0–4 kräver ingen Meshy. Till etapp 5 fick 97 permanenta krediter användas den 30 december.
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

**Klart när:** varje sektor går att känna igen på ljuset i en suddad, avfärgad skärmbild. Kontrollerat med `scripts/bench/blurcheck.mjs`: raffinaderiet, Cinder Flats och Vaults skiljer sig tydligt. Gården och slaggfälten liknade varandra, eftersom de delade himmel; det löste etapp 4.

**Inte mätt:** bildtid på RTX 5060. Benchmarkrapporten skriver ut vilka ljusfunktioner som var på.

## Etapp 4: Form, himmel och effekter (stor) – klar

**Banan** (Medel och uppåt, Låg behåller de enkla lådorna)
- [x] **Fasade kanter** på lådornas fria kanter, upp till 6,5 cm och bara inåt (`boxForm.ts`). Skarvar och väggfötter är fortfarande skarpa. Kollisionen är oförändrad.
- [x] **Påbyggnader på väggar** (`wallKit.ts`): ribbor, balkar, trasiga krön, rör, kabelstegar, plåtar och skåp i raffinaderiet, klippblock och spontplåt i Cinder, ribbor och ledningar i Vaults. De slås ihop till ett objekt per material och kartruta i stället för att instansieras; det ger färre ritanrop än `propBatch.ts` hade gett.
- [x] **Övergångar mellan vägg och mark** (`groundDecor.ts`): låga drivor, skräp och rötter, högst 28 cm.
- [x] **Ytdekaler** (`levelDecals.ts`): linjemålning, stenciler, sot, läckage, däckspår och olja. Golvdekaler undviker faror och föremål.
- [x] **HDR-himmel** (`sky.ts`): tre CC0-foton från Poly Haven, bakade till 0,4 MB med `scripts/assets/sky.mjs`. Gården, slaggfälten, Cinder Flats och reläet har var sin himmel, och samma moln lyser upp reflektionerna. Molnen driver.
- [x] **Horisont:** silhuetter i tre lager (`skyline.ts`) och åsar på de höga askväggarna (`ridges.ts`), så att Cinder Flats inte slutar i en rak linje.
- [x] **Fristående skyltar** har ram, baksida och stolpar, eller hänger från taket i Vaults (`signFrames.ts`). Förut svävade de.

**Strid** (Medel och uppåt)
- [x] **Mjuka partiklar** som tonas mot djupet, och animerad rök med ljus från sol, himmel och eldar. Röken tunnas ut framför spårljus och varningsringar.
- [x] **Dekaler per vapen** (brännmärke, hål, stänk, slagg): 64 på Medel, 128 på Hög, 192 på Ultra, i ett enda ritanrop.
- [x] **Värmedaller** över ventiler, askgropar, slagg, ugnar, brinnande mark och ett överhettat Induction Array. Ringar på marken och området runt siktet står stilla.
- [x] **Kroppar som löses upp** med en tunn glödande kant efter dödsanimationen.

**Fiender och vapen**
- [x] Kantljus på fiender, så att de skiljer sig från bakgrunden även med mer kontrast i bilden.
- [x] **Egna gångstilar** för Smelter Priest, Smelter Zealot och Scorched Miner. Hundarna varierar i steg, storlek och hållning, och fick egen gång i etapp 5.
- [x] **Vapnen** får sektorns ljus, glöder där de är varma och sotas ner under en runda. De svävar fortfarande fritt.

**Klart när:** en förstagångstittare inte kan peka ut var banan består av lådor. Bedömt på stillbilder från alla sektorer. Det som fortfarande ser lådlikt ut är Vaults hallar sedda utifrån, över gårdsmuren, och rostcontainrarna på gården.

**Kostnad på Hög:** upp till 58 fler ritanrop och 190 000 fler trianglar per vy i stickproven.

**Inte mätt:** bildtid på RTX 5060. Det behövs en körning av benchmarken innan antalet lampor, dekaler och påbyggnader kan låsas.

## Etapp 5: Nya modeller (klar)

Görs sist. Bättre ljus och material lyfter alla befintliga modeller och visar vilka som faktiskt behöver bytas.

**Klart utan krediter**
- [x] **Alla 167 modeller är granskade** i samma ljus. Fienderna, vapnen och nästan alla egna Meshy-föremål håller. De svagaste är äldre föremål från Ashfall, listade nedan.
- [x] **Fyra av de sämsta är ersatta** av modeller som ett skript bygger (`scripts/assets/build-props.mjs`): rörställningen, kylventilen, sporboet och bränsletunnan. Sporboet är nu själva sporventilen, i stället för att gömmas inne i släta kapslar.
- [x] **Räddningskapseln** har förlorat den fastgjutna rökslingan och fyller bättre ut sin kollisionslåda.
- [x] **Egen gång och eget språng** för Slag Hound och Root Hound (`houndGait.ts`). De räknas fram ur de vargklipp som redan finns, så inga nya klipp behövdes. Tassarna följer marken.
- [x] **LOD:er som avvisades** är ombyggda, och testet `lodUv.test.ts` stoppar nya fel. Kontrollterminalen har för få trianglar för en egen LOD.
- [x] **Kanter, ramper och taklinje** (`edgeKit.ts`, Medel och uppåt): balkar och förband under plattformarna, tvärlister och sidobalkar på stålramperna, stenkanter på askdynerna, takbalkar, rör och rötter i Vaults, och containrar med korrugering och dörrar. Delas in i samma hopslagna objekt som väggpåbyggnaderna.

**Kvarvarande svaga modeller**

| Modell | Platser | Fel | Förslag | Krediter |
|---|---|---|---|---|
| `water_tanker` | 3 | kantiga hjul och tank | skript | 0 |
| `generator` | 2 | hoptryckt form | skript | 0 |
| `cargo_crate`, `barricade` | 11 + 11 | godtagbara, syns ofta | skript | 0 |
| `debris_rock`, `spore_feeder` | 8 + 4 | godtagbara | låt vara | 0 |

**Nya Meshy-modeller**
- [x] **Kranen** i slaggfälten är hel, med ben, räcken och krok. Den gamla hade lösa bitar i luften.
- [x] **Fraktskeppet** i Cinder har ett läsbart skrov med plåtar, öppen lucka och motor. Skrovet följer sin kollisionslåda och motorn sticker ut så högt att man kan gå under den.
- [x] **Landaren** är ett utbränt vrak. Insidan är mörk, så att ingen siktar genom fönster där skotten ändå stoppas.
- [x] **Räddningskapseln** ligger halvt begravd i aska och fyller sin kollisionslåda.

**Kostnad:** 108 krediter av högst 160. Efter ditt ja den 30 december togs 97 av dem från de permanenta krediterna, i stället för att vänta till den 2 januari. Texturerna är 1024 px.

**Kranens ben är skydd** sedan den 1 januari: fötter, ben och tvärbalkar stoppar skott och gående upp till 8,5 m. De lutande delarna ovanför är fortfarande öppna. Testboten klarade slaggfälten i 20 av 24 rundor, mot 21 av 24 utan benen. Dess väntplats flyttades då från mitten av kranen, där benen skymmer sikten, till framför den.

## Förslag: etapp 6–9 (inte påbörjade)

Utgår från nya bilder av alla sektorer och en genomgång av renderkoden den 1 januari. Inget av det kräver Meshy-krediter.

**Först av allt:** kör grafiktestet på RTX 5060-datorn. Etapp 6 och 9 kostar grafikkraft, och svaret avgör hur mycket som får plats.

### Etapp 6: Ytorna i Cinder Flats, Vaults och reläet (stor, syns mest)

Klarar av det som är kvar av etapp 2. Bara 6 av 18 ytmaterial använder den nya ytshadern, och det är de andra som fyller bilden i Cinder och Vaults.

- [ ] **Cinder Flats:** askans vita vågmönster upprepas över hela slätten. Byt till aska i två skalor med normalkarta, mörkare sot, grus och spår.
- [ ] **Mjuka gränser** mellan väg och aska, jord och kakel, mossa och betong. I dag är de raka streck.
- [ ] **Vaults:** normal- och roughnesskartor på jord, kakel, mossa och rötter. Väggar, tak och galler kan använda kartor som redan finns. Blöta och torra partier i stället för en jämn yta.
- [ ] **Reläets däck:** en stor tom yta med samma rostmönster om och om igen, och det är där slutstriden står. Större plåtar, slitna gångstråk, brunnar, kablar och brännmärken.

**Risk:** fler texturer i minnet. Räkna med att etapp 9:s komprimering behövs om startminnet redan är högt.

### Etapp 7: Vapen och träffar (medel, känns mest)

- [ ] **Mynningsljus på omgivningen** för karbinen, hagelvapnet, reservvapnet, Induction Array och Lumen Splicer. I dag lyser bara vapnet självt upp. Styrs av blixtreglaget.
- [ ] **Rörliga delar:** slutstycke, trumma eller spole som rör sig vid skott och omladdning, plus hylsor och förbrukade celler som faller. Modellerna är gjutna i ett stycke, så delarna byggs med skript. Inga händer.
- [ ] **Träffmärken på fiender:** glödande hål och sprickor som sitter kvar och mörknar, och olika stänk för kött, plåt och slagg.
- [ ] **Träffar i världen efter material:** gnistor på plåt, damm på betong, aska i Cinder.

### Etapp 8: Levande miljö (medel)

- [ ] **Vind:** kablar, rankor, banderoller och kranens krok gungar. Räknas i shadern.
- [ ] **Väder per sektor:** tätare askbyar i Cinder, glöd som driver över slaggen, dropp och fukt i Vaults.
- [ ] **Modellerade containrar och pelare** på gården och reläet, i stället för rostiga lådor. Byggs med skript.
- [ ] **Skriptbyggda ersättare** för tankbilen, generatorn, lastlådan och barrikaden.
- [ ] **Färgvariation i Vaults:** varma nödlampor, kall fukt och blå lumen, så att salarna inte har samma gröna ton.

### Etapp 9: Skärpa, speglingar och minne (medel)

- [ ] **KTX2-komprimering.** Texturerna tar cirka 1,0 GB vid start och 0,1–0,4 GB till per gren. Komprimerat blir det ungefär en fjärdedel.
- [ ] **Karbinen, hagelvapnet och reservvapnet till 1024 px**, som alla andra modeller. De har 2048 i dag, trots regeln om 1024, och tar cirka 200 MB ihop.
- [ ] **Mot flimmer:** dämpning av blänk i normalkartor och SMAA som tillval. I dag finns bara MSAA.
- [ ] **Speglande vatten** i Vaults på Hög och Ultra, i en låg upplösning.
- [ ] **Kontaktskuggor** för små föremål och fiendernas fötter.

**Föreslagen ordning:** mätning, 6, 7, 8, 9. Komprimeringen i 9 flyttas före 6 om mätningen visar att minnet är trångt.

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

- **Vilken etapp kommer härnäst?** Förslaget är etapp 6, med Cinder Flats först.
