# PUPA Forma tools

Autodesk Forma extension for PUPA. Two pages:

**Graphics** (view only, nothing is saved to the proposal)
- Option buildings, base buildings and vegetation: visible on/off, style Forma / Custom / Random (pastel palettes)
- Custom: face colour, all lines and outline (geometry edges only) with colour and width
- Colour by function: paint units of chosen functions (e.g. commercial, cores) on top
- Floors above: highlight everything above a chosen floor
- Distance between buildings: facades checked floor by floor, coloured by distance (gradient), distance written on facades, results per unit and floor (m2, %), copy as CSV

**Metrics**
- Facades: facade area per building, total and by orientation, roof, GFA, facade/GFA
- Functions: GFA by function for the site and per building (Forma Area metrics)
- Floors: area per floor, split by function where floors have units

Tables copy as CSV (semicolon, decimal comma) for Excel.

The extension only reads data inside Forma during the user's own session. No project data is stored here.

**Do not put client files, screenshots or exports in this repository. Code only.**

## Install in Forma (team members)

1. Open a Forma project.
2. Open the extension menu, click **Add extension**.
3. Search for the extension ID (ask Tadas).
4. Click **Add**, then **Agree**.
5. The extension appears in the left-side menu.

## Update the extension (maintainer)

1. Replace `index.html` in this repository.
2. Wait 1–2 minutes for GitHub Pages to publish (browsers may keep the old copy up to 10 minutes).
3. Close and reopen the panel in Forma. Everyone gets the new version, no reinstall needed.

## Notes

- Facade orientation assumes project +Y = north. Use "North offset" if not.
- Units and functions need floors split into units in Forma.
- While a layer uses Custom or is switched off, its buildings can't be clicked in the scene.
