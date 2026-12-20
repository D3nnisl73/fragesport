# Beställning: 3D-julvärd till Frågesport (quiz.lodh.se)

Den här texten är skriven för en annan AI eller 3D-grafiker. Den beskriver exakt vilken fil som behövs, så att den går att lägga in i spelet utan kodändringar.

## Vad som ska tas fram

En **riggad 3D-människa i helfigur** som ska vara programledare ("julvärd") i ett frågesportspel på TV. Han visas i en ruta på TV:n (huvud och överkropp syns mest). Han pratar, rör munnen efter orden, blinkar, tittar runt och gestikulerar. Allt det styrs av programbiblioteket **TalkingHead** (github.com/met4citizen/TalkingHead) i webbläsaren – modellen behöver alltså inga egna animationer, men den måste ha rätt skelett och rätt ansiktsformer.

**Utseende:** man runt 45–50 år, vänlig och glad, kort gråsprängd frisyr, lätt skäggstubb. Vinröd sammetskavaj, vit skjorta med öppen krage, fickduk, mörkblå byxor, bruna skor. Gärna en tomteluva (som egen del av modellen, se nedan). Realistisk eller "Pixar-realistisk" stil – inte anime.

Använd **inte** en verklig, igenkännbar person som förlaga utan dennes tillstånd.

## Filformat (krav)

| Krav | Värde |
|---|---|
| Format | **GLB** (binär glTF 2.0), **en enda fil**, alla texturer inbäddade |
| Filnamn | `julvard.glb` |
| Storlek | helst **under 15 MB** (max 25 MB). Spelet körs ofta på en Chromecast. |
| Polygoner | helst under 60 000 trianglar totalt |
| Texturer | JPEG/PNG/WebP, 1024–2048 px. Material: glTF PBR (metallic/roughness). |
| Enheter och axlar | meter, Y uppåt, figuren tittar mot **+Z**, fötterna vid origo, ca 1,8 m lång |
| Grundpose | A-pose eller T-pose |

## Skelett (krav)

- Rotobjektet ska heta **`Armature`**.
- **Mixamo-kompatibelt skelett** med Mixamos bennamn (prefixet `mixamorig:` är tillåtet). Enklast: ladda upp modellen till Mixamo (mixamo.com) och använd deras automatiska riggning. Minst dessa ben:
  `Hips, Spine, Spine1, Spine2, Neck, Head, HeadTop_End, LeftEye, RightEye,`
  `LeftShoulder, LeftArm, LeftForeArm, LeftHand` + fingrar (`LeftHandThumb1–3, LeftHandIndex1–3, LeftHandMiddle1–3, LeftHandRing1–3, LeftHandPinky1–3`), samma för `Right…`,
  `LeftUpLeg, LeftLeg, LeftFoot, LeftToeBase`, samma för `Right…`.
- Ögonen ska vara egna objekt som roteras av benen `LeftEye` / `RightEye` (för blickriktning).
- Extra ben (t.ex. för luvans tofs eller hår) är tillåtna.

## Ansiktsformer / blend shapes (krav)

Huvudet (och tänder, tunga, ögonfransar om de är separata objekt) ska ha **shape keys / morph targets med exakt dessa namn**:

**52 ARKit-former:**
eyeBlinkLeft, eyeBlinkRight, eyeLookDownLeft, eyeLookDownRight, eyeLookInLeft, eyeLookInRight, eyeLookOutLeft, eyeLookOutRight, eyeLookUpLeft, eyeLookUpRight, eyeSquintLeft, eyeSquintRight, eyeWideLeft, eyeWideRight, jawForward, jawLeft, jawRight, jawOpen, mouthClose, mouthFunnel, mouthPucker, mouthLeft, mouthRight, mouthSmileLeft, mouthSmileRight, mouthFrownLeft, mouthFrownRight, mouthDimpleLeft, mouthDimpleRight, mouthStretchLeft, mouthStretchRight, mouthRollLower, mouthRollUpper, mouthShrugLower, mouthShrugUpper, mouthPressLeft, mouthPressRight, mouthLowerDownLeft, mouthLowerDownRight, mouthUpperUpLeft, mouthUpperUpRight, browDownLeft, browDownRight, browInnerUp, browOuterUpLeft, browOuterUpRight, cheekPuff, cheekSquintLeft, cheekSquintRight, noseSneerLeft, noseSneerRight, tongueOut

**15 Oculus-visemer (munformer för tal):**
viseme_sil, viseme_PP, viseme_FF, viseme_TH, viseme_DD, viseme_kk, viseme_CH, viseme_SS, viseme_nn, viseme_RR, viseme_aa, viseme_E, viseme_I, viseme_O, viseme_U

Utan dessa kan munnen inte röra sig och ansiktet blir stelt. Referens för hur formerna ska se ut: ARKit-dokumentationen (developer.apple.com, "ARFaceAnchor.BlendShapeLocation") och Metas "OVRLipSync viseme reference".

## Tomteluvan

Modellera luvan som ett eget objekt, **kopplat (parented) till benet `Head`**, så att den följer med när han rör huvudet. Gärna ett extra ben i tofsen så att den kan gunga.

## Rekommenderade vägar att ta fram modellen

1. **Avaturn** (avaturn.me) – skapar en realistisk avatar från foto. Välj **"Type 2"** (med ansiktsformer); den är direkt kompatibel med TalkingHead. Byt kläder i Blender om det behövs. Gratis för privat bruk.
2. **Blender + MPFB** (MakeHuman-tillägget, gratis, CC0) – parametrisk människa med rätt skelett. Lägg till ansiktsformer med tillägget **Faceit** (betalt) eller via TalkingHeads anvisningar: github.com/met4citizen/TalkingHead/tree/main/blender
3. **Microsoft Rocketbox** (MIT-licens) – färdiga människor som redan har ARKit- och visemformer, men behöver riggas om i Mixamo och få namnen omdöpta (skript finns i TalkingHead-repot under `blender/`).
4. AI-generatorer för 3D (t.ex. bild-till-3D-tjänster) ger oftast **bara en statisk modell utan ansiktsformer**. Den måste då riggas i Mixamo och få alla 67 ansiktsformer i Blender (Faceit) innan den fungerar.

## Kontroll innan leverans

Öppna filen i en glTF-visare (t.ex. gltf-viewer.donmccurdy.com) och kontrollera:
- rotobjektet heter `Armature`,
- benen `Head`, `Neck`, `LeftEye`, `RightEye`, `LeftHand` finns,
- under "Morph targets" finns `jawOpen`, `eyeBlinkLeft`, `viseme_aa`, `viseme_PP` m.fl. – totalt 67 namn,
- filen är under 25 MB.

## Leverans och test

Leverera **`julvard.glb`**. Den läggs i mappen `img/` i repot `D3nnisl73/fragesport` (via GitHub: *Add file → Upload files*). Spelet hittar den automatiskt – ingen kod behöver ändras.

Testa på `https://quiz.lodh.se/tv.html?vardtest&vard=julvard3d` på en dator i Chrome och klicka på skärmen för att gå igenom repliker och hyss. Om modellen inte går att ladda visas felet nere i rutan.

Före uppladdning kan en fil som ligger på en annan webbadress testas med `&avatar=<adress till .glb>` (servern måste tillåta CORS). `&luva=1` lägger på spelets egen tomteluva om modellen saknar en.
