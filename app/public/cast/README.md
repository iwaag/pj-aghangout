# The cast export

`characters.json` (`ag.characters.v1`) and the images beside it are a pinned export from the
*characters* project of the installation this page was developed in (commit named in
`characters.json`, `source.commit`). That project is not public; the export is vendored here. aghangout reads it; `app/cast.json` maps participants to it.

- Five portraits (`characters/<id>/face.jpg`, longest side 768 px) and three room pictures
  (`rooms/*.jpg`).
- **Provenance, as the export records it:** the portraits and character texts were supplied by the
  project's owner; the Front Desk room carries an embedded C2PA record of generation with an OpenAI image
  model (2026-09-08); for the other images no model, prompt or seed was kept. This is what is known, not a
  rights analysis.
- **Terms:** the owner released these images and texts under CC0-1.0, like the rest of this
  repository.

To use other characters, replace this folder with an export of your own (same schema) and edit
`app/cast.json`; the page works without a portrait for a participant that has none.
