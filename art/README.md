# Art

Source art read by the build steps. The full art workspace (generated sources, previews, build scripts) is kept
locally in `assets/`, outside git.

- `characters/`: the people and the terminal robot. `npm --prefix app run sync-characters` packs them into
  `app/renderer/assets/characters/`. See [characters/README.md](characters/README.md).
- `app-icon/master.svg` uses the folded S from `signage/shin-azabu.svg` on a dark teal tile.
  Export it at 1024 × 1024 with transparency as `app-icon/master.png`, then run
  `python3 tools/export_app_icon.py` (Pillow) to write the PNG, ICNS and ICO files in `app/icons/`.

The character spec given to the artist is [docs/art/paper-characters-brief.md](../docs/art/paper-characters-brief.md).
