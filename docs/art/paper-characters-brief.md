# Shin Azabu · Paper character art brief (for the artist)

> The characters delivered so far, their layout and their actual mask channels are described in
> [art/characters/README.md](../../art/characters/README.md). This is the original drawing spec; the delivered sets use
> `frames/` + `masks/` with R = hair and G = clothes, and each set's `character.json` is authoritative for poses and paths.

Style reference: Paper Mario. Each person is a 2D sticker with a white paper border, standing in a 3D miniature office.
Motion is **stop-motion** (whole stickers swapped frame by frame), not skeletal animation; when a person turns, the
sticker flips around its vertical axis like a sheet of paper.

## 1. What to draw for each character

One character = one set of stickers. Every frame is drawn on a **transparent canvas of the same size**, with the
centre of the feet on the same point.

| Pose | Use | Frames | Suggested fps | Loop |
|---|---|---|---|---|
| `idle` | standing by (light breathing) | 2–4 | 4 fps | yes |
| `walk` | walking | 6–8 | 10 fps | yes |
| `sit_type` | typing in a chair (working) | 2–4 | 6 fps | yes |
| `sit_idle` | sitting, gazing at the screen (idle) | 2 | 2 fps | yes |
| `sit_think` | sitting, chin in hand (optional, mixed into working) | 2 | 2 fps | yes |
| `wave` | hand raised (waiting for your approval) | 4 | 8 fps | yes |
| `cheer` | a small cheer when done | 4–6 | 10 fps | no (returns to `sit_idle`) |
| `stand_up` / `sit_down` | getting up / sitting down (optional) | 3 | 10 fps | no |

Draw every pose in **two facings**:
- `front`: three-quarter front (facing the viewer's front right, face visible)
- `back`: three-quarter back (back to the camera, facing back right, back of the head visible)

Facing left is a horizontal mirror made in code: **don't draw it**. Don't draw the chair in the `sit_*` poses (the
chair is a 3D model); draw only the person.

## 2. Image spec

- Canvas: **512 × 768 px**, transparent PNG (sRGB, straight alpha, not premultiplied).
- A standing person is about 85% of the canvas height; when sitting, the hips land near **(256, 520)** (code puts
  this point on the seat).
- Foot anchor: **(256, 740)** (standing, walking, waving and cheering all touch the floor at this point).
- **White paper border**: a pure white outline 10–14 px wide around the figure (the sticker's edge), with at least
  8 px of transparency outside it.
- Line art: thin dark lines (around #2a2230), flat colour plus one shadow tone, no gradient highlights (the scene is
  cel-shaded).
- No ground shadow (code adds an ellipse under the feet).
- **Recolouring in code**: every frame has, besides the colour image, a **mask** of the same size (`*_mask.png`) whose
  channels mark the recolourable areas:
  - R = hair, G = top / jacket, B = trousers / skirt (255 = fully in that area; edges may be anti-aliased);
  - in the colour image those areas are painted in **neutral greys** (keeping light and shade), and code multiplies
    the greys by a randomly picked hair / top colour through the mask;
  - skin, shoes, the white paper border and the line art stay out of the mask and keep their colour.
- Hair styles and outfits: draw 3–4 **bases** (different hair + outfit combinations), each with its masks; code makes
  many different people from base × hair colour × top colour × bottom colour.

## 3. File names and list

```
characters/<base id>/<pose>_<facing>_<two-digit frame>.png        e.g. characters/base_a/walk_front_03.png
characters/<base id>/<pose>_<facing>_<two-digit frame>_mask.png   e.g. characters/base_a/walk_front_03_mask.png
characters/<base id>/character.json
```

`character.json`:

```json
{
  "id": "base_a",
  "masks": true,
  "palettes": { "hair": ["#2b2430", "#6b3e2e", "#c9a26a", "#d4567a", "#3d6fb8"], "top": ["#3a68d4", "#1c9c8c", "#ff8f3a", "#e8e2d4", "#4b5266"], "bottom": ["#2b2f45", "#4a4f62", "#6c7186", "#3a4053"] },
  "canvas": [512, 768],
  "foot": [256, 740],
  "seat": [256, 520],
  "poses": {
    "idle":     { "fps": 4,  "loop": true,  "front": 3, "back": 3 },
    "walk":     { "fps": 10, "loop": true,  "front": 8, "back": 8 },
    "sit_type": { "fps": 6,  "loop": true,  "front": 4, "back": 4 },
    "sit_idle": { "fps": 2,  "loop": true,  "front": 2, "back": 2 },
    "wave":     { "fps": 8,  "loop": true,  "front": 4, "back": 4 },
    "cheer":    { "fps": 10, "loop": false, "front": 5, "back": 5, "then": "sit_idle" }
  }
}
```

The numbers are frames per facing. For a missing pose or facing, code falls back in this order: the same pose's other
facing → `idle` → the first frame.

## 4. How the code uses them (for reference)

- The sticker is a plane that always turns to face the camera around the vertical axis (Y billboard), with the foot
  anchor on the floor.
- `front` / `back` is chosen from the angle between the person's heading and the camera; left and right are mirrors.
  When the facing changes, a ~0.15 s "paper flip" plays (plane width 1 → 0 → 1).
- Stop-motion plays frame by frame at `fps`, with no interpolation between frames.
