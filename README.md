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
- `V`: ander toestel (propvliegtuig, A220-300, A320neo, A350-900, A380-800)
- `M`: geluid aan/uit (staat eerst uit)
- `R`: opnieuw
- `L`: luchthaven kiezen

## Met dank aan
- [CesiumJS](https://cesium.com/platform/cesiumjs/) en Cesium ion (Apache 2.0): de wereldbol, het reliëf en de satellietbeelden. De bronnen van de kaartgegevens staan onderaan in de simulator.
- Het vliegtuigmodel Cesium_Air komt uit de voorbeelden van CesiumJS (Apache 2.0).
- De Airbus-modellen zijn zelf gemaakt in Blender (`models/make_airbus.py`). De A350 is nagemeten op "A350 QTR" van paperscan (Sketchfab, CC-BY 4.0).
- 3D-gebouwen: © OpenStreetMap-bijdragers.
- Startbaangegevens: [OurAirports](https://ourairports.com/data/) (publiek domein).
- [three.js](https://threejs.org) (MIT), gebruikt voor het rekenwerk van het vliegmodel.
