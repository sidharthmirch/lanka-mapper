# Colour

Rules for every colour in Lanka Mapper: shell tokens and data palettes. Rule ids refer to
[dsci320-principles.md](dsci320-principles.md) (D) and
[../cartography/axis-maps-digest.md](../cartography/axis-maps-digest.md) (R).

## Shell

Colour tokens live in `src/lib/themeTokens.ts`, the single source. The root layout
inlines them as CSS custom properties, and the MUI theme, the Leaflet styles and the
tests read the same values.

| Role | Light | Dark | Meaning |
|---|---|---|---|
| `rail` | `#0b3a7e` | `#16305c` | Top bar (product, dataset, search) |
| `plate` / `plate-ink` | `#ffcd00` / `#0b0f14` | same | The current or selected thing: active tab, current year, selected rank, selected option, map selection outline |
| `warn` | `#b3261e` | `#ff8f84` | Warnings, suspect values, errors only |
| `link` / `focus` | `#0b4fb3` | `#8fb5ff` | Links and focus rings |

Light is the default theme, on warm paper (`#f4f0e8`). Dark uses the same roles on the
first theme's green-black ground (`#0f1311`). Every neutral is warm in both themes; blue
appears only in the rail, links and the focus ring (DESIGN.md, the Warm Ground Rule). The
theme toggle sits on the rail; the choice is persisted and applied before first paint.
Text contrast is AA or better in both themes; `mapPalette.test.ts` checks each pair.

D31: the rail blue and the plate yellow mean only what is listed above. No data colour
may be read as either; the tests require CIEDE2000 ≥ 12 from both under normal vision,
and for categorical hues also under simulated vision.

## Data palettes

The type of palette follows the data (D24, R6.1–R6.3). Every scheme is published and
colour-blind safe (D26, D28). Nothing is hand-mixed or interpolated.

- **Sequential** (ordered magnitudes, rates, shares): ColorBrewer, user-selectable in
  the inspector under Layers → Colour scheme. For k classes the scheme's published
  (k+1)-class set is used without its palest stop, so class 1 stays clear of the map
  ground and the no-data hatch (R7.1). Both themes run light → dark, so a darker class
  always means more and a colour reads the same in either theme. On the dark ground the
  darkest class is held at least ΔE2000 20 from the ground, sea, boundaries and no-data
  fill; the published stops clear it by 25 or more. A reversed night ramp (lighter =
  more) was dropped on 2026-11-25: readers infer "lighter = more" on a dark background
  only when the scale appears to fade into it (Schloss et al., 2019, IEEE TVCG 25(1)),
  and these ramps end in a saturated colour rather than the ground; more saturated
  colours also read as more (Schoenlein, Sidibe & Schloss, 2026).
- **Diverging**: only for a measure with a declared midpoint (classification sides,
  R6.2). ColorBrewer BrBG, published stops, with teal below and brown above, and the
  published neutral `#f5f5f5` at the midpoint. When the arms are unequal, the
  symmetric set for the longer arm is used, so equal steps from the midpoint have
  equal lightness. Teal and brown separate on the blue–yellow axis (no red–green, D28).
  The same stops are used in both themes.
- **Categorical** (nominal data):
  - Plot series: Okabe–Ito, at most five hues (D4).
  - Power-plant types: Okabe–Ito plus Tableau 10 grey, six classes.

  Both drop Okabe–Ito yellow and deep blue (the plate and rail colours) and black (the
  ink colour).

  A series or category keeps the same colour in every view. Names always appear
  beside the colour in chips, legends and tooltips, so no information rests on hue
  alone (D27).
- **No data**: a hatched neutral from the theme tokens, never a palette colour (R7.1).

### Plants on the shaded map

Plant circles sit on the class colours, and two plant hues share a family with a
class: biomass (#cc79a7) with RdPu (ΔE2000 8.4 for normal vision, 1.5 under
protanopia) and wind (#009e73) with Greens (8.6; 1.4 under tritanopia). Measured
on 2026-11-25 against every ColorBrewer sequential we could offer: only Purples
clears all six plant colours, and it fails the ground and no-data margins below,
so the schemes stay. Instead every plant has a two-part rim, a halo in the page
colour and an ink keyline (`PLANT_RIM`); on any class one of the two stands
clear of the fill by at least 20, and `mapLayerPalette.test.ts` checks it. A
plant is told apart from the region by the rim and from other plants by hue
(the plant pairs keep their own margins).

### Schemes kept and removed

| Scheme | Status | Reason |
|---|---|---|
| ColorBrewer RdPu | Kept, default in both themes | Colour-blind safe; far from rail blue and plate yellow |
| ColorBrewer Greens | Kept | Colour-blind safe; far from shell colours |
| ColorBrewer BrBG | Kept (diverging only) | Colour-blind safe; neutral midpoint |
| Okabe–Ito (subset) | Kept (categorical) | Designed for colour-vision deficiency |
| Terracotta, Sage, Amber, Slate, Oxblood | Removed | Hand-built ramps (D26) |
| Hand-respaced Plum and Green (interim) | Removed | Replaced by the published RdPu and Greens |
| Accent tone pickers (four accents × bold/soft) | Removed | They re-skinned the shell; not a data option |
| Teal ↔ amber diverging pair | Removed | Hand-built; amber collided with plate yellow |
| Blues, YlGnBu, PuBu, GnBu, viridis, cividis | Not offered | Their blue or yellow ends collide with the shell colours (D31) |
| YlOrRd, OrRd, Reds | Not offered | Their red ends read as the warning colour (D31, D32) |

### Tests

Each rule above has a table-driven test that fails when the rule is broken.

`src/lib/mapPalette.test.ts`:
- Every class colour is a published stop.
- Lightness is monotonic in both themes for every scheme with k = 2 to 6.
- Adjacent classes are separable for normal vision (CIEDE2000 ≥ 7) and under deuteranope,
  protanope and tritanope simulation (≥ 5).
- Class 1 is clear of the ground, the sea and the no-data fill and hatch.
- Class colours are clear of the shell colours.
- Diverging arms separate on the blue–yellow axis and are symmetric in lightness, and
  the midpoint class is the neutral.
- Shell text contrast meets AA.

`src/lib/seriesPalette.test.ts` and `src/lib/mapLayerPalette.test.ts`: pairwise
distance under all four kinds of vision, and distance from the shell colours.
