# Vliegsim

Een vluchtsimulator in je browser, boven de echte wereld: satellietbeelden, echt reliëf en 3D-gebouwen.

**Vliegen:** https://edh7355.github.io/vliegsim/

## Besturing
- `W` / `S`: gas
- `↑` / `↓`: neus omlaag / omhoog (`I` keert dit om)
- `←` / `→`: rollen
- `A` / `D`: roer, en sturen op de grond
- `B`: remmen
- `C` of `1`–`5`: camera (cockpit, achter, vrij, toren, zijkant). Vrije camera: slepen om te draaien, scrollen om te zoomen.
- `P`: pauze
- `E`: motor aan/uit
- `V`: ander toestel (propvliegtuig, A220-300, A320 Lufthansa, A350-900, A380-800, 787-8 ANA)
- `M`: geluid aan/uit (staat eerst uit)
- `R`: opnieuw
- `L`: luchthaven kiezen

## Met dank aan
- [CesiumJS](https://cesium.com/platform/cesiumjs/) en Cesium ion (Apache 2.0): de wereldbol, het reliëf en de satellietbeelden. De bronnen van de kaartgegevens staan onderaan in de simulator.
- Het vliegtuigmodel Cesium_Air komt uit de voorbeelden van CesiumJS (Apache 2.0).
- Vliegtuigmodellen van Sketchfab, alle onder [CC-BY 4.0](http://creativecommons.org/licenses/by/4.0/). Voor de sim op ware grootte gezet, gedraaid en met kleinere texturen (`models/prep_model.py`):
  - A320: "[A320-200 with cockpit (ver VIII)](https://sketchfab.com/3d-models/a320-200-with-cockpit-ver-viii-8006237df31a4b1c8fd5f692194328e9)" door [TonyWony](https://sketchfab.com/TonyWony)
  - A350: "[A350](https://sketchfab.com/3d-models/a350-cdeb75381f434353b0cbe00c9244556e)" door [manilov.ap](https://sketchfab.com/manilov.ap)
  - A380: "[Airbus A380](https://sketchfab.com/3d-models/airbus-a380-98d21f9c8104445f814cef47ef992889)" door [Brout](https://sketchfab.com/davidbroutian)
  - 787: "[Boeing-787- Dreamliner](https://sketchfab.com/3d-models/boeing-787-dreamliner-524f485c748146b7968e0dd8eb84e786)" door [themaker845](https://sketchfab.com/themaker845), lichter gemaakt (minder vlakken, zonder interieur)
  - 787-cockpit: "Boeing 787 Dreamliner Cockpit" door [ElijahPD7000](https://sketchfab.com/Eli-jah.Prince.Davies) (CC BY 4.0), opgeschoond en ingekleurd (het model had geen texturen)
  - A320-cockpit: "[A320 Cockpit 2](https://sketchfab.com/3d-models/a320-cockpit-2-5fb0c671a91042c1a9d8f2cf3e2df021)" door [davidmarton1987](https://sketchfab.com/davidmarton1987). Alleen de cockpit is eruit geknipt en gecomprimeerd (`models/A320-cockpit.glb`); onze eigen schermen staan op de zijne.
- De A220 is zelf gemaakt in Blender (`models/make_airbus.py`); de vormen zijn nagemeten op "A350 QTR" van paperscan (Sketchfab, CC-BY 4.0).
- Namen en logo's van vliegtuigbouwers en luchtvaartmaatschappijen zijn merken van hun eigenaars. Vliegsim is een hobbyproject en heeft geen band met hen.
- 3D-gebouwen: © OpenStreetMap-bijdragers.
- Startbaangegevens: [OurAirports](https://ourairports.com/data/) (publiek domein).
- [three.js](https://threejs.org) (MIT), gebruikt voor het rekenwerk van het vliegmodel.
