# Dawn: polish notes

## Step 1: the three directions

Rendered by `node prototype/build-directions.ts` through the app's own OKLab sky, `led()` gamma and
mockbar's rasteriser (`tools/mockbar/png.mjs`, `tools/mockbar/fonts.mjs`). Open `prototype/directions.html`.

| Direction | Idea | Files |
| --- | --- | --- |
| A. Horizon | A window with water: sky, a hot line where the world ends, the sun half sunk, its light running down the water. At night the moon takes its place and the water glimmers. | `directions/horizon-front.png`, `directions/horizon-back.png` |
| B. Lancet | A church window in unlit lead: three lights, a transom, a small round light the sun burns through. The panes are jewel tones, so even the sky is filtered through glass. | `directions/lancet-front.png`, `directions/lancet-back.png` |
| C. Roomlight | No disc, no line: one body of light thrown across the whole front like a lamp on a wall, stepped falloff into dark corners. The sky is only the colour it throws. | `directions/roomlight-front.png`, `directions/roomlight-back.png` |

My recommendation: **Horizon** (see the page). The pick is the orchestrator's.

Lit share at golden hour, of 1,152 front pixels: Horizon 1048, Lancet 1152, Roomlight 1152. Dawn is the
app the 345-pixel resting limit is waived for, so a full front is allowed; Horizon leaves the dark water
unlit, which is why it is the only one under 100%.

## Step 2: Horizon, implemented

Pick: **A. Horizon**. It is the only direction where the sun's height keeps meaning on the panel all
day, it keeps the golden-hour palette as the subject instead of re-filtering it, and its floor of light
is a DESIGN.md recipe rather than an invention. Implemented in `src/render.ts` (sky compressed into rows
0–12, three stepped water rows, the sun's column, the moon's bloom), `src/day.ts` (the twinkle phase),
`src/main.ts` (the settle, the fast settle clock) and `src/back.ts` (the inset panel).

| Frame | Before | After | Why |
| --- | --- | --- | --- |
| front / sky | 16 sky rows, no horizon | Sky is rows 0–12, the horizon is a hot line, rows 13–15 are water at 14%, 9% and 5% of the sky above them | The horizon gives the sun somewhere to be, so its height means something; the reflection doubles its light without a second body |
| front / sky | The sun's glow was a 7 px falloff | A wide 3 px bloom under the tight falloff, from Roomlight | Hot at the core, soft at the edge, like light rather than a sprite |
| front / sunrise | Rows above `reveal` were `#000000`: a black card with a lit bottom edge | Those rows are the pre-dawn sky, mixed 82% toward a −8° indigo floor and stepped down | A sunrise that starts as a black rectangle reads as a broken image, not as dawn |
| front / sunrise | The disc came up in the middle over nothing | The sun's column grows on the water as the disc climbs, tapering with depth | The judge's 20 s moment has to earn its water |
| front / night | Stars were a static field, all changing at once by one factor | Each star breathes on its own phase of a ~90 s cycle, one or two at a time, never a flash | Quiet ambient motion, as the official focus screen's drifting particles are |
| front / night | The moon had no glow | A 3 px bloom around it at 20% | The moon is a light in the sky, not a sticker |
| front / every press | 2 of 7 presses drew the resting frame: both `ok` returns from the lamp | Each draws a floor of light whose reach and warmth follow the lamp level it came from | PROTOTYPE.md rule 4: every press leads to a frame that looks different |
| back / all | Text on black, no structure | The main line sits in a `#111111` panel with a `#222222` lit top edge and a shadow under it | The back is quieter and plainer than the front, but still has volume |

### Fix round (after review)

| Frame | Before | After | Why |
| --- | --- | --- | --- |
| 1-golden-front | `SUN 4 UP`, but the sun's hot pixels sat in the water band below the horizon | `sunDot`'s range now puts elevation 0 with the disc's foot on the horizon row, so +4° draws in rows 8–11 | A sun above the line must be drawn above the line; only its reflection may be below. Locked by a new test. |
| 5-preview-9s | The reflection under the rising sun was a solid rectangle | A column that narrows with depth, dims on alternate rows, shifts 1 px and gaps on alternate rows | Light on water is broken, not painted |
| water band | 14/9/5% of the sky above it: near black on the LEDs | 20/12/6% | It has to read as water at desk distance, not as a cut-off |

Screenshots: `screenshots/polish/1-golden-front.png`, `2-night-front.png`, `3-preview-0s.png`,
`4-preview-4s.png`, `5-preview-9s.png`, `6-preview-14s.png`, `7-lamp-settle.png`, `8-back.png`
(rebuilt by `node tools/polish-shots.mjs`).

## Findings from the builder's build (fixed)

| Frame | Before | After | Why |
| --- | --- | --- | --- |
| preview / start | Rows above the revealed sky are `#000000`, so the top half is black with a hard cut at `reveal` | Fixed: the pre-dawn sky fills those rows, stepped down to indigo | A sunrise that starts as a black rectangle with a glowing bottom edge reads as a broken image, not as dawn. |
| app / every press | 2 of 7 presses change nothing on the front | Fixed: both lamp exits now draw a settle whose reach and warmth follow the lamp level | PROTOTYPE.md rule 4: every press leads to a frame that looks different. |
| back / golden hour | `GOLDEN :N`, `QU:T` | Nothing: `I` is mockbar's 3x5 approximation (`###/.#./.#./.#./###`) at 9 px, which closes into a colon shape. The real `small` font is a proper I. | Checked `tools/mockbar/fonts.mjs`: the harness draws an I with top and bottom serifs and no stem at that scale. Not a Dawn bug, and `tools/` is read-only here. |
