---
name: Lanka Mapper
description: Sri Lanka's district and provincial statistics as a painted destination board on warm paper, with the data as the only gradient on the page.
colors:
  # Light board (default). Source: src/lib/themeTokens.ts
  ground: "#f4f0e8"
  surface: "#fdfbf6"
  fill: "#ebe5d9"
  ink: "#1f1d19"
  ink-2: "#463f35"
  ink-3: "#625a4c"
  rule: "#dbd3c4"
  rule-strong: "#85796a"
  rail: "#0b3a7e"
  rail-hover: "#174a93"
  rail-rule: "#3d63a0"
  rail-ink: "#ffffff"
  rail-ink-2: "#c7d5ec"
  plate: "#ffcd00"
  plate-ink: "#0b0f14"
  plate-edge: "#8a6c00"
  warn: "#b3261e"
  warn-fill: "#fbeae8"
  link: "#0b4fb3"
  focus: "#0b4fb3"
  sea: "#dfe2de"
  boundary: "#ffffff"
  no-data: "#f0ece4"
  no-data-hatch: "#b8b0a2"
  no-data-stroke: "#8f8676"
  base-fill: "#e9e4d9"
  base-stroke: "#8f8676"
  # Night board ([data-theme='dark']). plate, plate-ink and rail-ink are unchanged.
  ground-dark: "#0f1311"
  surface-dark: "#161b18"
  fill-dark: "#222a25"
  ink-dark: "#ece6db"
  ink-2-dark: "#c5c8ba"
  ink-3-dark: "#9da491"
  rule-dark: "#2b332c"
  rule-strong-dark: "#6c7667"
  rail-dark: "#16305c"
  rail-hover-dark: "#21417a"
  rail-rule-dark: "#34507f"
  rail-ink-2-dark: "#bccbe6"
  plate-edge-dark: "#ffcd00"
  warn-dark: "#ff8f84"
  warn-fill-dark: "#3a1d22"
  link-dark: "#8fb5ff"
  focus-dark: "#8fb5ff"
  sea-dark: "#11171a"
  boundary-dark: "#0f1311"
  no-data-dark: "#1c221e"
  no-data-hatch-dark: "#4d4e4a"
  no-data-stroke-dark: "#676963"
  base-fill-dark: "#202722"
  base-stroke-dark: "#676963"
typography:
  s:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: "1rem"
  m:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.25rem"
  l:
    fontFamily: "Barlow Semi Condensed, Barlow, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: "1.375rem"
  title:
    fontFamily: "Barlow Semi Condensed, Barlow, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: "1.5rem"
  year:
    fontFamily: "Barlow Condensed, Barlow, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: "2.25rem"
    fontFeature: "'tnum', 'lnum'"
  label:
    fontFamily: "Barlow Semi Condensed, Barlow, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: "1rem"
  plate:
    fontFamily: "Barlow Condensed, Barlow, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1
    fontFeature: "'tnum', 'lnum'"
rounded:
  none: "0"
  DEFAULT: "3px"
  full: "9999px"
spacing:
  "1": "4px"
  "1.5": "6px"
  "2": "8px"
  "2.5": "10px"
  "3": "12px"
components:
  rail:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.rail-ink}"
    padding: "6px 12px"
  plate:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.plate}"
    rounded: "{rounded.DEFAULT}"
    padding: "0 0.3rem"
    height: "1.25rem"
  plate-ink:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
  plate-ink-dark:
    backgroundColor: "{colors.fill-dark}"
    textColor: "{colors.ink-dark}"
  plate-current:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.plate-ink}"
  year-plate:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.plate-ink}"
    typography: "{typography.year}"
    rounded: "{rounded.DEFAULT}"
    padding: "0 6px"
  tab:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.DEFAULT}"
    padding: "4px 12px"
  tab-hover:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.ink}"
  tab-selected:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.plate-ink}"
  option:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.DEFAULT}"
    padding: "0 8px"
    height: "30px"
  option-hover:
    backgroundColor: "{colors.rule}"
    textColor: "{colors.ink}"
  option-selected:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
  option-withheld:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-3}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.DEFAULT}"
    padding: "0 10px"
    height: "32px"
  button-secondary-hover:
    backgroundColor: "{colors.fill}"
  button-play:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.DEFAULT}"
    size: "40px"
  button-play-dark:
    backgroundColor: "{colors.fill-dark}"
    textColor: "{colors.ink-dark}"
  overlay-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.DEFAULT}"
    padding: "8px 10px"
  table-header:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    padding: "6px 12px"
  table-header-dark:
    backgroundColor: "{colors.fill-dark}"
    textColor: "{colors.ink-dark}"
---

# Design System: Lanka Mapper

## Overview

**Creative North Star: "The Destination Board"**

Lanka Mapper reads like the painted destination boards on Sri Lankan buses: cream enamel, blunt signage lettering, and flat number plates. The shell is one deep transport-blue rail over warm paper panels, hairline rules and warm black ink. The data is the only gradient on the page; everything else is flat paint.

The interface is dense and operational: a map, plots, a table and a sources view over one shared state, with an inspector on the right. Rank comes from weight, width and reversal inside a three-size type scale, and state is carried by form (solid, dashed, hatched, struck) before hue. The night theme is the same board under depot light: green-black enamel, cream paint, the same yellow plates.

**Lineage.** The app's first theme was a warm-dark data terminal: green-black ground (`#0f1311`), warm off-white ink and a terracotta accent, shared with the owner's other dashboards. The signage direction replaced its accent, type and shapes but keeps its ground. The night board uses the terminal's green-black surfaces and warm ink, and the day board uses the terminal's warm paper variant. Blue appears only where the board is painted blue (the rail, links, the focus ring), never as a tint in the neutrals. Terracotta survives as the first plot series colour, not as a shell colour.

**Key Characteristics:**
- One signage family (Barlow) in three widths; no monospace, figures tabular.
- Signal-yellow plates mark only the current or selected thing.
- Enamel red is reserved for warnings and suspect data.
- Square-ish corners (3px), hairline rules, flat surfaces; only floating overlays carry a shadow.
- Data palettes are published, colour-blind-safe schemes kept clear of the shell colours.
- Neutrals are warm in both themes (paper by day, green-black by night); blue is paint, never a tint.
- Light is the default theme; dark ships with the same roles.

## Colors

Cream enamel and warm black ink, one blue rail, one yellow signal, one red. All shell colours come from `src/lib/themeTokens.ts`, emitted as CSS custom properties (`--ground`, `--plate`, ...); Tailwind, the MUI theme and Leaflet styles read the same values. Dark values are the `-dark` keys in the frontmatter.

### Primary
- **Transport Blue** (`rail`): the top bar only (product name, dataset title, search, theme toggle). `rail-hover` and `rail-rule` are its hover fill and divider; `rail-ink` / `rail-ink-2` its text.
- **Signal Yellow** (`plate`, text `plate-ink`, rim `plate-edge`): the current or selected thing: active tab, current year, the selected region (its rank, row, legend chip and map outline), the scrubber thumb. On the map the selection is a 3px yellow outline over a 5.5px `#0b0f14` companion stroke.

### Secondary
- **Enamel Red** (`warn`, `warn-fill`): warnings, suspect values, stale-data notices and errors.
- **Link Blue** (`link`, `focus`): links, the text caret and the 2px focus ring (white on the rail).

### Neutral
- **Paper Ground** (`ground`): the page behind every panel; warm paper by day, the terminal's green-black at night.
- **Cream Enamel** (`surface`): panels, cards, menus, inputs.
- **Well** (`fill`): hover fill, the table footer band, unselected option chips, and the table header band at night.
- **Paint Ink** (`ink`, `ink-2`, `ink-3`): primary text, secondary text, tertiary text and units; warm black by day, warm off-white at night.
- **Hairline** (`rule`) and **Control Edge** (`rule-strong`): row and panel rules; control borders at 3:1 against the ground.
- **Map neutrals** (`sea`, `boundary`, `no-data*`, `base-*`): sea, region boundaries, the hatched no-data fill, and base polygons under proportional symbols. The sea is a near-neutral grey with a trace of blue-green, so the island separates from the paper without the sea reading as data; region boundaries stay pure white by day. At night the hatch is a neutral grey, not a green one, so the darkest class of the Greens ramp stays clear of it.

### Data palettes
Rules and the list of schemes kept or removed are in `docs/design/colour.md`; the code is `src/lib/mapPalette.ts`, `seriesPalette.ts`, `mapLayerPalette.ts`, `uiThemePresets.ts`.
- **Sequential** (rates, shares, magnitudes): ColorBrewer RdPu (default) or Greens, user-selectable. For k classes, the published (k+1)-class set without its palest stop, light to dark in both themes.
- **Diverging** (only with a declared midpoint): ColorBrewer BrBG, teal below, brown above, neutral `#f5f5f5` at the midpoint; same stops in both themes.
- **Categorical**: Okabe-Ito without its yellow, deep blue and black. Plot series: five hues at most (`#56b4e9 #e69f00 #009e73 #cc79a7 #d55e00` dark; darkened to 3:1 on the surface in light). Power plants add Tableau grey `#bab0ac` for "Other".
- **De-emphasis and reference**: unselected series go warm grey (`#bcb5a8` light, `#5c6459` dark), not a faded hue; the current-year marker on plots is neutral ink, dashed.
- **No data**: a hatched neutral from the theme tokens, never a palette colour.

### Named Rules
**The Yellow Plate Rule.** Signal yellow means the current or selected thing and nothing else: the current tab, the current year and the selected region. It is never decoration, never a data colour, never a call to action. A chosen option or an engaged toggle is state, not position, so it takes the white or ink plate instead.

**The Red Is Doubt Rule.** Red means a warning, a suspect value or an error. No data ramp ends in red and no ordinary control uses it. The one other red is `down`, the decrease end of the change scale (a separate, pinker token), which always carries its minus sign and sits opposite green for increases.

**The Darker Is More Rule.** Sequential ramps run light to dark on both boards, so a darker class always means more and a colour reads the same in either theme. On the night board the darkest class sits nearest the ground, so it must stay at least ΔE2000 20 from the ground, sea, boundaries and no-data fill (the published stops clear it by 25 or more). Reversing the ramp at night was tried and dropped: readers infer "lighter = more" on a dark ground only when the scale seems to fade into it (Schloss et al., 2019), and these ramps end in a saturated colour, not the ground.

**The Published Stops Rule.** Every data colour is a published stop from a colour-blind-safe scheme. Nothing is hand-mixed or interpolated, and no data colour may read as rail blue or plate yellow (tests require CIEDE2000 >= 12 from both).

**The Warm Ground Rule.** Every neutral leans warm: ground, surface, well, ink, rules and the de-emphasis greys. A cool grey or a blue-tinted neutral is a defect, because it makes the rail blue look like a tint that leaked into the page. The night board's ground and surface are the first theme's `#0f1311` and `#161b18`; keep them when adjusting anything else.

**The Brightest At Night Rule.** In the dark theme, ink-reversed elements (ink plates, the play button) recede to `fill` with a `rule-strong` edge so the yellow plate stays the brightest thing in its group.

## Typography

**Display Font:** Barlow Condensed 700 (plates and the year numeral), with Barlow fallback
**Body Font:** Barlow 400/600/700, with ui-sans-serif, system-ui, sans-serif
**Label Font:** Barlow Semi Condensed 600/700 (labels, tabs, titles)

**Character:** One signage family in three widths. Width and weight do the work that extra sizes and a second family would do elsewhere. Fonts are self-hosted from `src/app/fonts` and exposed as `--font-ui`, `--font-semi`, `--font-cond`.

### Hierarchy
- **Year** (Condensed 700, 2.25rem/2.25rem): the current-year plate on the map time card only; steps down to `title` on phones.
- **Title** (Semi Condensed 700, 1.25rem/1.5rem): the dataset title on the rail (drops to `l` on phones).
- **L** (1rem/1.375rem): the product name and panel headings, Semi Condensed 700.
- **M** (0.875rem/1.25rem): body default, table cells, controls, tabs (Semi Condensed 600, 700 when selected).
- **S** (0.75rem/1rem): captions, units, axis ticks, option chips, tooltips.
- **Label** (`.label`: Semi Condensed 600, 0.75rem, `ink-2`): section and field labels, sentence case.
- **Figures** (`.num`): tabular lining digits, never wrapped. **Units** (`.unit`): `s`, weight 400, `ink-3`, once per context.

### Named Rules
**The Three Sizes Rule.** UI text is s, m or l. `title` and `year` are the only other sizes and each has one job. Rank comes from weight, width, case and reversal, not from another size.

**The No Monospace Rule.** There is no monospace face. Columns align through tabular lining figures (`.num`).

**The Sentence Case Rule.** Labels, tabs and buttons are sentence case with zero letter-spacing. No uppercase transforms, no tracking.

## Layout

A full-viewport app shell with no page scroll (`html, body` are `overflow: hidden`); panels scroll internally. From the top: the blue rail (min-height 52px from `md`), then a 40px white row with the tabs on the left and the shared region chip and year plate on the right, then the work area. The inspector sits on the right; collapsed it stays a narrow right rail, and its width change is a 0.3s tween (ease `0.22, 1, 0.36, 1`), not a spring.

On the Map tab, overlays float over the map as cards: Top Regions top-left, the scale legend top-right, one time card bottom-centre holding the year plate, transport, loop, speed steppers and scrubber. Leaflet zoom is bottom-right.

Density is tight: card padding is 8px by 10-12px, control gaps are 4-12px, table rows are compact with hairline separators. The phone breakpoint is 767px: the rail wraps to two rows, the inspector becomes a bottom sheet over an `ink` 40% scrim, the legend collapses to a strip, the time card collapses to one row with a disclosure, and Leaflet zoom is hidden. Under `pointer: coarse` every control has a 44px minimum target. Layer order above Leaflet's panes is set by tokens `--layer-map-control` (700) through `--layer-popover` (830).

## Elevation & Depth

Flat. Panels sit on the ground separated by 1px rules, with no shadow. One shadow, `--shadow` (Tailwind `shadow-float`), exists for things that float: map overlay cards, menus, popovers, Leaflet popups and tooltips, the skip link. It is a short two-layer drop shadow, paired with a 1px border.

The map has one raised thing: the hovered region lifts as a flat sheet, 4px straight up with a 1.5px edge and the float shadow, carrying its own rivers, names and plants. It never scales or tilts, so its shape stays true and it does not cover or darken its neighbours. Its footprint underneath is painted `sea` (the bed), so no second copy of the region shows; every class colour is tested clear of `sea`, so a sliver of bed can never read as a class. The rest of the map softens (a half-pixel blur and slight desaturation after a 450ms dwell) only when three or more context layers are drawn (rivers, basins, plants, grid) and the lifted region is at least 120px across; reduced motion never softens. The names on the sheet are the ones already drawn on the region, in the same places: rising never moves a name or adds one.

### Shadow Vocabulary
- **Float, light** (`box-shadow: 0 1px 2px rgba(34, 32, 28, 0.14), 0 4px 12px rgba(34, 32, 28, 0.10)`): overlays over the map and menus.
- **Float, dark** (`box-shadow: 0 1px 2px rgba(0, 0, 0, 0.45), 0 4px 14px rgba(0, 0, 0, 0.35)`): the same role on the night board.

### Named Rules
**The Flat Paint Rule.** Surfaces are opaque and flat: no glass, no backdrop blur, no glow, no decorative gradients. The map's dwell soften is focus on a crowded map, not a surface treatment, and never applies to panels. The only gradients on the page are data: the choropleth classes, the colour-scheme swatch, and the no-data hatch.

## Shapes

Square-ish. One radius, 3px (`--radius`, Tailwind `rounded`, MUI `shape.borderRadius: 3`), on every control, card, plate, swatch and tooltip. The radius scale is `none`, the 3px default and `full` only; `full` is for round data marks (series dots, plant symbols, ranking dots), never for buttons or chips. Borders are 1px: `rule` around panels and between rows, `rule-strong` on controls, `ink` on white plates, hovered controls and the map tooltip. Sliders are a 4px square-ended rail with a 14px square thumb.

Form carries state before hue: dashed strokes for compared series and approximate sites, a dashed border with struck-through text for withheld options, hatching for no data, a dashed zero plate for classes empty this year.

## Components

### Number plates (signature)
Flat plates mark position and sequence: rank, year, class counts. `.plate` is 1.25rem tall, min-width 1.5rem, Condensed 700 at `m`, tabular, with a 1px `ink` border on `surface`. `.plate-ink` reverses it (ink ground; recedes to `fill` at night). `.plate-current` is the yellow plate with a `plate-edge` rim. In a ranked list the selected row gets the yellow plate and the rest are ink plates; in the table only the selected rank is plated. The year plate on the time card is the same idea at `year` size and is the largest numeral on the page.

### Rail
`rail` background, white Semi Condensed 700 product name and dataset title, `rail-ink-2` for the measure subtitle and source. Icon buttons are 32px, `rail-ink-2`, with `rail-hover` on hover. Focus rings on the rail are white.

### Tabs
Plain Semi Condensed 600 text in `ink-2`, 4px 12px padding, no underline indicator. Hover: `fill` background, `ink` text. Active tab: yellow plate, weight 700, `plate-edge` border.

### Option chips (lens switch, section switches)
A radiogroup of 30px chips at `s`. Unselected: `fill` background, weight 600, `ink-2`. Hover: `rule` background. Selected: a white plate (`.option-on`: `surface`, 1px `ink` edge, weight 700), so yellow stays for the current tab, year and region. Withheld: `surface`, dashed `rule-strong` border, struck-through `ink-3` text, with the reason as its description.

### Buttons
- **Secondary (default):** `surface`, 1px `rule-strong`, weight 600 at `m`, min-height 32px. Hover: `ink` border and `fill`. Active: `rule`.
- **Transport (icon):** 34px square, same treatment. An engaged toggle (loop on, a pinned region) is ink-reversed (`.toggle-on`); at night it is the well with an `ink` edge.
- **Play:** 40px, ink-reversed (`ink` background, `ground` icon); recedes to `fill` at night.
- **Stepper:** a bordered group of minus, tabular value, plus (playback speed). Steppers are preferred over dropdowns for small ordered ranges.
- All transitions are 150ms ease on background, border and text colour.

### Cards / overlays
`surface`, 1px `rule`, 3px radius, `shadow-float` when floating over the map, 8px by 10px padding. Heading in Semi Condensed 700 at `m` with the unit beside it at `s`. The rail names the dataset, so a card heads with what it shows (the plotted measure and years, the regions reported), never the dataset title again.

### Map legend
Rows run highest class first: a 20 by 14px swatch, the class range in tabular figures, and the number of regions in that class on a white plate. Classes empty this year stay, with the swatch at its exact map colour (a faded swatch would read as a lighter class) and the zero on a dashed plate (`.plate-empty`). No data is a hatched swatch. Symbol maps show nested circles at rendered size.

### Table
An ink-reversed sticky header band (`.table-head`: `ink` ground, `ground` lettering, `rule` for unsorted labels; the well at night), a sticky footer band in `fill`, rows separated by `rule`, row hover `fill`. Figures right-aligned in `.num`. The selected region's rank sits on a yellow plate.

### Charts
Up to five coloured series, 2px lines; selected or hovered 3px; compared 2.25px dashed `6 3`; de-emphasised 1.25px grey. Grid is horizontal only, dotted `2 4`. The current year is a dashed neutral-ink reference line. Suspect points are ringed in `warn`. Names always sit beside the colour. Every chart is drawn the same way: d3 computes scales, ticks and paths (`src/components/charts`), React renders the SVG, and colours come from the theme tokens and palette modules. On a canvas under 360px wide the line chart drops its direct end labels and the legend chips carry names and values.

### Inputs
MUI outlined fields: `rule-strong` outline, `ink` on hover, `focus` when focused. Tooltips are ink-reversed at `s`. Menus and popovers take the 1px `rule` border and the float shadow.

### Warnings
A `warn` icon or `warn` text beside the affected value; alert blocks use a `warn` border or a 2px `warn` left rule. Red text is always paired with an icon or words.

## Do's and Don'ts

### Do:
- **Do** keep every neutral warm, and keep the night ground and surface at the first theme's green-black.
- **Do** take every shell colour from `src/lib/themeTokens.ts` via its CSS variable or Tailwind name; add a token there before using a new colour.
- **Do** put the yellow plate on the one current or selected thing in a group, and leave the others their own colour.
- **Do** set figures in `.num` and show the unit once per context in `.unit`.
- **Do** use the 3px radius on every control and container.
- **Do** carry state by form first: dashed, hatched, struck, outlined.
- **Do** run sequential ramps light to dark in both themes: darker means more.
- **Do** keep names beside every data colour in chips, legends and tooltips.
- **Do** keep map time controls together in one bottom card, with steppers for speed.

### Don't:
- **Don't** use signal yellow for anything that is not current or selected.
- **Don't** use red for anything but warnings, suspect data and errors, and don't offer a data ramp that ends in red, shell blue or yellow.
- **Don't** add a text size outside s, m, l, title and year.
- **Don't** use a monospace face, uppercase transforms or letter-spacing.
- **Don't** use glass, backdrop blur, glow, or gradients on shell surfaces.
- **Don't** round buttons, chips or cards beyond 3px; `full` is for data dots only.
- **Don't** hand-mix or interpolate a data colour, or fade a hue to de-emphasise a series; use the grey.
- **Don't** put a shadow on a panel that is not floating.
- **Don't** introduce a cool or blue-tinted grey, and don't bring terracotta back as a shell colour; it is a series colour.
- **Don't** blur the map on hover unless three or more context layers are on.
- **Don't** scale, tilt or glow the lifted region, and don't give it a heavier shadow than `shadow-float`.
