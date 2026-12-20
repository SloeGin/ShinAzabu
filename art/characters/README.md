# Characters

Source frames for the people and the terminal robot. `npm --prefix app run sync-characters` packs them into
`app/renderer/assets/characters/` (one atlas and one mask atlas per character); the app only loads the packed output.
Re-run it after changing anything here.

## Layout

    catalog.json                the walking people, in the order the app picks bodies
    casual/short/               paper_worker
    casual/bob/                 paper_worker_female
    suit/short/                 suit_short
    suit/ponytail/              suit_ponytail
    robot/catalog.json          the terminal robot, kept out of the walking pool
    robot/terminal/             paper_robot

Each character folder holds `character.json`, `frames/` and `masks/`. Images are found through `character.json`
(`frame` and `recolor.mask`, both `{pose}_{facing}_{frame:02}.png`); frame numbers start at 01. IDs are stable: the
app stores them. A folder can move if its catalog `path` follows; an ID never changes.

## People

- Canvas 512×768, transparent RGBA, straight alpha. Foot anchor (256, 740), seat anchor (256, 520).
- Poses, frames per facing: idle 2, walk 6, sit_type 4, sit_idle 2, sit_think 2, wave 4, cheer 4 (48 frames).
  Played at the fps / loop / then in `character.json`, never interpolated.
- Two facings, `front` (three-quarter front, facing right) and `back` (three-quarter back, facing right); left is
  a horizontal mirror. Sitting frames have no chair: the chair is part of the 3D scene.
- Optional `walkFit.front` and `walkFit.back` in the catalog give [collar row, hem row, extra length] in
  source pixels. The packer lengthens short jackets for that facing and applies the same mapping to the
  recolour mask. All six frames share one adjustment to keep their individual poses. Omit the entry if
  replacement walk art already matches the idle jacket.
- Recolour: frames are neutral grey where they recolour. Masks: R = hair, G = clothes (jacket, and trousers on the
  suits), B unused; skin, shoes and the white paper border keep their colour. Masks are linear data, not sRGB.

## Terminal robot

- Same canvas and foot anchor; it is stationary (no walking, no sitting) and about 60% of a person's height, which is
  already in the art: draw it at the same canvas scale.
- Poses: idle 2 frames at 4 fps, type 4 frames at 8 fps, both looping.
- Mask: G only, marking the lens, the antenna lamp and the shell's accent strip, which take the terminal's accent
  colour. It is named `clothes` in `character.json` so the shared loader reads it; R and B are zero.

The full art workspace (generated sources, previews, build scripts) is kept locally in `assets/`, outside git.
