# PUPA Forma tools

Autodesk Forma extension for PUPA. Reads the buildings in the current Forma proposal and shows:

- **Facades**: facade area per building, total and by orientation (N / E / S / W), roof area, GFA, facade/GFA ratio
- **Functions**: GFA by function for the site and per building (from Forma Area metrics)
- **Floors**: area per floor, split by function where floors have units

All tables can be copied as CSV (semicolon, decimal comma) for Excel.

The extension only reads data inside Forma during the user's own session. No project data is stored here.

**Do not put client files, screenshots or exports in this repository. Code only.**

## Install in Forma (team members)

1. Open a Forma project.
2. Open the extension menu, click **Add extension**.
3. Search for the extension ID (ask Tadas).
4. Click **Add**, then **Agree**.
5. The extension appears in the left-side menu.

## Update the extension (maintainer)

1. Replace `index.html` in this repository (upload or edit, then **Commit changes**).
2. Wait 1–2 minutes for GitHub Pages to publish.
3. Close and reopen the panel in Forma. Everyone gets the new version, no reinstall needed.

## Notes

- Facade orientation assumes project +Y = north. Use "North offset" if not.
- Walls between touching buildings are counted as facade (not removed yet).
- Floor function data needs floors split into units with functions in Forma.
