# Axis Maps Cartography Guide: digest for lanka-mapper

Source: Axis Maps, *Cartography Guide*, https://www.axismaps.com/guide (CC BY-NC-SA 4.0). Every page linked from the index was read in full on 2026-11-25 (24 pages plus the index; none failed). Everything below is paraphrased; nothing is copied.

Where a rule for lanka-mapper goes beyond what the guide says (the guide has no dedicated pages on legends, no-data handling, standard-deviation classification or perceptual symbol scaling), the rule is tagged **[beyond guide]** and is based on standard cartographic practice rather than this source.

---

## 1. Page-by-page notes

### Index: Cartography Guide
https://www.axismaps.com/guide
- A short reference on map-design decision points, not a textbook. It often sets out trade-offs rather than one right answer.
- Sections: General, Geographic Data, Univariate thematic maps, Multivariate thematic maps, Web and Interactive Maps, and a Resources page.

### What is a map?
https://www.axismaps.com/guide/what-is-a-map
- A map represents a place. It is not neutral: it reflects the choices and biases of whoever made it, so readers should ask what was left out and how the data were processed.
- Cartography is as much about leaving things out as putting them in. Clarity comes from stripping away detail.
- Reference maps show where things are. Thematic maps show the spatial pattern of attributes or statistics. lanka-mapper is a thematic map.

### Visual Hierarchy
https://www.axismaps.com/guide/visual-hierarchy
- How prominent each element looks should match how important it is to the map's purpose. Whatever the eye lands on first should matter most.
- Figure and ground: important features need strong contrast with the background, especially in lightness. Low contrast slows reading.
- Size and darkness both pull the eye. On a choropleth, one end of the ramp will draw more attention, so that end should carry the notable values.
- The page layout around the map needs a hierarchy too: make the map as big as it can be and keep extra furniture small.
- "Squint test": blur the view, and the important elements should still stand out.

### Visual Variables
https://www.axismaps.com/guide/visual-variables
- Bertin's variables: position, size, shape, value (lightness), hue, orientation and texture. Later authors added saturation, arrangement, crispness, resolution and transparency.
- *Selective*: lets you pick out a group at a glance. Shape is not selective, so don't use it for thematic patterns.
- *Associative vs dissociative*: size and lightness change how visible a symbol is, so they break up any sense of "sameness". Hue does not.
- *Ordered*: size, lightness and position read as a sequence without a legend, and hue does not. Use ordered variables for ordered or numeric data, and never for unordered categories.
- *Quantitative*: only size (and position) lets readers estimate ratios, and even then only roughly. Lightness gives order but not magnitude, so readers need the legend to get values.

### Using Colors on Maps
https://www.axismaps.com/guide/using-colors-on-maps
- Colour has three dimensions (hue, lightness, saturation), and on thematic maps choosing colours follows rules more than taste.
- The type of data decides the scheme. Nominal data takes qualitative hues. Ordered or numeric data takes a sequential scheme ordered mainly by lightness. Diverging schemes are only for data with a real midpoint (zero, or a reference value such as the national average).
- Use perceptually graded schemes such as ColorBrewer so that each step looks equally different. Hand-made multi-hue ramps rarely manage this.
- Design for red-green colour blindness, which affects about 8% of men.
- Two shades of one hue suggest that the features are related or ordered. Use different hues when categories are unrelated.

### Scale and Generalization
https://www.axismaps.com/guide/scale-and-generalization
- Cartographic scale is the reverse of everyday use: "large scale" means zoomed in. Data also have a scale, and a map should not appear more detailed than its data (for example, province data should not be shown as if it were district data).
- Generalisation operators: selection, simplification, smoothing, aggregation, amalgamation, collapse, merge, refinement, exaggeration, enhancement and displacement.
- Multi-scale web maps need geometry simplified for each zoom (for example with Mapshaper), and symbols and labels should grow as you zoom in.

### Map Projections
https://www.axismaps.com/guide/map-projections
- Every flat map distorts area, form (shape), distance or direction. A projection can't preserve area, form and distance all at once.
- Density maps and choropleths should use an equal-area projection, because distorted areas make places look sparser or denser than they are.
- Distortion grows with the size of the mapped area. It hardly matters at country scale near the equator.
- Web slippy maps are usually stuck with Mercator. That is acceptable for local or national extents and not for global thematic maps.
- Set projection parameters (centre, standard lines) so the area of least distortion sits on your study area.

### Labeling and text hierarchy in cartography
https://www.axismaps.com/guide/labeling
- Labels name features. They also confirm where features are, suggest their shape and character, and can carry data. Title, source and explanatory text are basic map elements.
- Rank features by importance first, then map that ranking to type: bigger, bolder, darker or capitalised text moves a label up the hierarchy, and smaller, lighter, grey or letterspaced text moves it down.
- Conventions: point labels go preferably upper right. Centre and letterspace area labels, and use uppercase for them. Don't set labels upside down. On screen, keep labels at least about 9-10 pt.
- Use at most one sans-serif and one serif family. Choose families with several weights, and prefer sans-serif or sturdy slab serifs at small screen sizes. Large x-heights read better.
- Thematic maps need far fewer labels than reference maps. Add enough for context, spread labels evenly, and don't clutter.

### Level of Measurement
https://www.axismaps.com/guide/level-of-measurement
- Numerical data (counted or measured) drive thematic maps. Before mapping, decide whether to standardise.
- Nominal data are unordered categories, and ordinal data are ordered categories.
- Ordinal data suits a classed choropleth with a sequential scheme, or graduated symbols, with one class per category.
- Area cartograms, proportional symbols, choropleths and dot maps all need numbers behind them.

### The Basics of Data Classification
https://www.axismaps.com/guide/data-classification
- Classification groups observations into ranges. Done well, it makes the map easier to read. Done carelessly, it creates false patterns. It is one of the easiest ways to mislead with a map, on purpose or by accident.
- Aim to keep similar values together and separate dissimilar ones. External **critical values** (eligibility thresholds, targets) can override the statistically best breaks.
- Use 3-7 classes as a safe default. More classes keep more detail but are harder to tell apart. Look at the histogram for clusters and gaps.
- Equal interval suits values spread evenly across the range. Skew or outliers leave classes empty.
- Quantile puts the same count in each class, but class widths can vary wildly, and it can split near-identical values or lump very different ones. Check the histogram.
- Natural breaks (Jenks) gives breaks that suit one dataset only, so it is a poor choice for a series of maps that must be compared. Manual breaks are fine for meaningful thresholds, the mean, shared breaks across a series, or tidying up an automatic result.

### Standardizing Data
https://www.axismaps.com/guide/standardizing-data
- Totals show magnitude (how much). Standardised values (rates, ratios, densities, percentages) show relative differences once unit size is accounted for.
- **A choropleth must use only standardised data.**
- If a value is already "per km²", "per capita", a percentage or a ratio, it is already standardised.
- The usual denominators are the area of the unit (giving density) and its population (giving per capita or percent of population).

### Choropleth Maps
https://www.axismaps.com/guide/choropleth
- Choropleths are valid when the data (1) belong to enumeration units, (2) are standardised, and (3) describe a continuous surface (a value exists everywhere, and zero counts as a value). Never use them for raw counts.
- They suit things that really change at administrative borders, such as tax rates or policy. They suit diffuse phenomena that ignore borders less well.
- Alternatives for counts: proportional symbols, dot density, cartograms.
- On sequential ramps, darker conventionally means more. The colours of other layers and the stroke colour of unit borders change how fills look, so test fill and stroke together.
- Classed maps are the reliable default when readers need to pull values off the map. Unclassed maps (continuous ramp) show overall pattern with less filtering, but readers match colours to the legend poorly. They suit interactive maps where clicking or hovering returns the exact value.

### Proportional Symbols
https://www.axismaps.com/guide/proportional-symbols
- Symbol **area**, not radius or height, encodes the value. Twice the value means twice the area.
- Proportional symbols handle raw counts and rates alike, and the size of the unit doesn't bias them. Small units with big values still show up, unlike on choropleths.
- Simple compact shapes (circles, squares) are easiest to compare. Unfilled or translucent symbols reduce clashes with other layers.
- Readers consistently underestimate differences in area, and more so as the differences grow. Classed (graduated) symbols with a few clearly distinct sizes cut reading errors. A good legend helps.
- Overlap is the main hazard. Transparency helps. Moving symbols apart risks detaching them from their places.

### Dot Density Maps
https://www.axismaps.com/guide/dot-density
- One dot stands for one item or a fixed quantity. Dot maps show where things cluster and can use raw counts.
- They need an equal-area projection.
- They are poor for reading off values, so pair them with a table or numbers. Don't map at too large a scale, and put dots only where the phenomenon can occur (none in lakes).
- Tune dot value and dot size together so the sparsest areas still get a few dots and the densest just begin to merge.

### Non-Contiguous Cartograms
https://www.axismaps.com/guide/cartograms
- Scale each unit's area to its value. This is efficient and eye-catching, but more theatrical than precise.
- Every cartogram gives up shape, topology, or both. Non-contiguous cartograms keep shapes.
- They only work if readers know the true geography, so show a faint real outline underneath. Readers judge irregular areas badly, and classed sizes may help.

### Univariate Maps Versus Multivariate Maps
https://www.axismaps.com/guide/multivariate-vs-univariate
- Multivariate symbols allow direct comparison and save space, but they are harder to design and to read. Keep general audiences on single-variable maps.
- Only combine variables that are logically related, otherwise the map implies a correlation that isn't there.
- Don't map ancillary fields (IDs, codes, raw AREA). Use AREA or population as denominators, not as themes.

### Bivariate Choropleth
https://www.axismaps.com/guide/bivariate-choropleth
- A 4x4 bivariate map means 16 colours, while a single-variable map is usually capped at 8-9 classes. Colours get hard to tell apart.
- Use a scatterplot to set the classes, much as a histogram does for one variable.
- Schemes are sequential x sequential or diverging x diverging. "Darker = more" flips on a dark background, where high contrast against the background is what reads as "more".
- Diverging only with a meaningful midpoint (zero change, a 50% vote share).

### Bivariate Proportional Symbols
https://www.axismaps.com/guide/bivariate-proportional-symbols
- Size encodes one variable and fill encodes another. This is efficient for seeing how two variables relate.
- The main decision is classed vs unclassed. Fill can be sequential (ordered) or qualitative (categorical).

### Bivariate Cartograms
https://www.axismaps.com/guide/bivariate-cartograms
- Area carries one variable (for example population) and a choropleth-style fill carries another (for example life expectancy).
- Keep the real outline faintly visible so readers can compare the cartogram with the true geography.

### Value-By-Alpha Maps
https://www.axismaps.com/guide/value-by-alpha
- A second variable (often population) sets how opaque the choropleth fill is. Sparse places fade and dense places stand out, so large empty areas don't dominate.
- Numeric data only. Harder to read, because "darker = more" no longer holds.

### What is a web map?
https://www.axismaps.com/guide/what-is-a-web-map
- A web map depends on the web: HTML, CSS and JS, server data, outside APIs, live feeds.
- Slippy maps use z/x/y tiles (raster or vector) so only the visible area loads.
- Web Mercator is conformal and tiles neatly, but it distorts area. It is fine at local or national scale and not for global choropleths. Zoom level is not a constant scale.

### Map interaction
https://www.axismaps.com/guide/map-interaction
- Kinds of interaction: navigation, search and filter, information retrieval, data manipulation.
- Navigation should work the conventional ways: drag, double-click, scroll and pinch to zoom, **arrow keys to pan and +/- keys to zoom** (for accessibility). Provide a reset-extent button.
- Search: tell users what can be searched (placeholder text), give instant feedback or autocomplete, group results and show how many there are, highlight matches, and never make search the only way in.
- Filters: make it obvious when filters are active, use OR within a filter group and AND between groups, give an easy way to clear them, and **put search and filter state in the URL** so views can be shared. The legend and charts can double as filters.
- Information retrieval: hover tooltips should be short and lead with the most important fact, with more detail in a fixed panel on click. **On mobile there is no hover**: tap opens a bottom summary strip, and tapping that opens the full panel. Hint at what is interactive.
- Data manipulation: offer few overlays. Switching datasets needs symbolisation rules that cope with any distribution. Switching geographic units may need different symbols. Letting users change classification or colour scheme can break the map's message, so hide or omit it unless users are experts.

### Should a map be interactive?
https://www.axismaps.com/guide/should-a-map-be-interactive
- Interactivity costs build effort, performance and user effort, and most casual readers never interact.
- Match the complexity of the interface to how motivated users are. Give a simple front end and tuck advanced tools further in.
- Don't rely on interaction to make up for weak design. Anything essential must be visible without interaction, and **the choropleth legend must always be shown**, never hidden behind a button.
- If something looks interactive it must be. Add explicit hints such as "click for details". Keep static cartographic basics such as labels and boundaries for orientation.
- Alternatives: small multiples, animation, scrollytelling.

### Map Design Resources
https://www.axismaps.com/guide/resources
- Link lists: books (Slocum et al. *Thematic Cartography and Geovisualization*, Brewer *Designed Maps*, Monmonier *How to Lie with Maps*, Muehlenhaus *Web Cartography*), ColorBrewer, Color Oracle (colour-blindness simulator), Projection Wizard, Mapshaper, and the Penn State GEOG 486 notes on classification and symbols.
- Useful follow-up for lanka-mapper: check palettes with Color Oracle, and read Slocum on classification and proportional-symbol scaling (the guide itself doesn't go into depth on these).

---

## 2. Rules for lanka-mapper

Each rule is written as a requirement that can be checked or tested. "Measure kind" refers to `MeasureSpec.kind` in `src/types/index.ts` (`count | currency | quantity | percent | rate | index`).

### R1. When a choropleth is valid

- **R1.1** A dataset may be drawn as choropleth fill only if its `MeasureSpec.kind` is `percent`, `rate` or `index`, or if it is a mean or average of an intensive quantity (for example average household income or mean rainfall). For `count`, `currency` and `quantity` (additive totals such as population, number of schools, tourist arrivals or total GWh), the map must not fill polygons by the raw value. *Test: for every catalog dataset with `additive: true`, the default map mode is not raw-value choropleth.*
- **R1.2** For additive totals the default display is **proportional symbols at district or province centroids**, with polygons drawn as a neutral base (light fill, visible boundaries). *Test: switching to an additive dataset turns on centroid symbols and neutral polygon fill.*
- **R1.3** An additive total may instead be shown as a choropleth only after normalisation, and the denominator must suit the numerator:
  - persons, incidents, cases → **per population** (per 1,000 or per 100,000 residents, or % of population) for that region and year;
  - facilities such as schools, hospitals or police stations → **per population in the relevant group** (schools per 10,000 school-age children, if available, otherwise per 10,000 residents); per km² only when the point is spatial coverage;
  - land or physical quantities (hectares cultivated, km of road) → **per km² of land area** (or % of land area);
  - housing and amenity counts (households with electricity, piped water) → **% of households**;
  - money totals → **per capita** (or per household).
  The normalised series must use a denominator from the **same year** (or the nearest census or estimate, labelled as such). *Test: every derived rate stores its numerator id, denominator id and denominator year, and the legend or subtitle names the denominator ("per 1,000 residents").*
- **R1.4** Tourist arrivals and similar "where it happened" flows are never normalised by resident population unless the result is explicitly labelled as such (for example "arrivals per resident"). Proportional symbols are the default. [beyond guide]
- **R1.5** Land area for density must come from an equal-area calculation (geodesic area or an equal-area projection such as UTM 44N / EPSG:5235 SLD99), **not** from planar area in Web Mercator pixels. *Test: district areas used for density are within 1% of official published land areas.*
- **R1.6** Region IDs, codes and raw AREA fields are never offered as map themes (ancillary fields).

### R2. Classification method

- **R2.1** The choropleth is **classed by default**. An unclassed (continuous) ramp may be offered as an option because tooltips give exact values, but the default is classed.
- **R2.2** Method choice is driven by the data and recorded per dataset in the manifest (`classification: { method, k, breaks? }`). The fallback rule when nothing is recorded:
  - If a dataset has a meaningful threshold (a target, a poverty line, 100 for an index, 0 for change, the national value), use **manual** breaks that include that value as a break. Critical values always override statistical breaks.
  - Otherwise compute the skewness of the values being classed (see R5 for which years). If |skew| < 1 and there are no outliers beyond 3×IQR, use **equal interval** with rounded breaks.
  - If skewed or with outliers, use **natural breaks (Jenks / ckmeans)**, then round the breaks (R4).
  - Use **quantile** only when the purpose is ranking ("which quintile is my district in"). Then the legend must say it shows equal counts of regions per class, and ties must not be split across classes.
  - **Standard deviation** classes [beyond guide] only for data shown as deviation from the mean, always with a diverging scheme centred on the mean, and only with at least 15 units.
- **R2.3** With only 9 (province) or 25 (district) units:
  - Quantile with k=5 on 9 provinces leaves about 2 provinces per class, which is meaningless. **Province level must not use quantile.**
  - Every class must contain at least 1 unit for the displayed year. Empty classes are allowed only when breaks are shared across years (R5), and they still appear in the legend.
  - No break may fall between two values that differ by less than the measure's display precision (that would split identical-looking numbers).
  *Test: a table-driven test feeds a skewed 25-value set, an even 25-value set and a 9-value set, and asserts the chosen method, the number of classes and that no displayed class is empty when breaks are per-year.*
- **R2.4** Users can't change the classification method from the main UI. If it is ever exposed, it sits in an advanced or "map options" area, with a note that the map's message may change.

### R3. Number of classes

- **R3.1** District level (25 units): **k = 5** by default, allowed range 4-6.
- **R3.2** Province level (9 units): **k = 3 or 4** by default, never more than 5.
- **R3.3** k must never exceed floor(n/2), where n is the number of units with data. *Test: k ≤ floor(n/2) for every rendered map.*
- **R3.4** Diverging maps use an odd k (5 or 7) when there is a neutral middle class straddling the midpoint, or an even k when the midpoint is a break.
- **R3.5** Ordinal datasets use k = the number of categories.

### R4. Break rounding and legend labels

- **R4.1** Class breaks are rounded to "nice" numbers at a precision that fits the data range (1, 2 or 5 × 10^n steps). Breaks must never show more precision than the measure's `sourceDecimals`. *Test: every break is a multiple of the chosen nice step.*
- **R4.2** The ends of the legend are the actual data minimum and maximum, formatted with `formatValue(..., 'legend')`. The ends are not rounded outward, so readers can see the true range. [beyond guide]
- **R4.3** Legend labels never overlap or leave gaps. Use the form "10 – < 20" or "10.0 – 19.9" (to display precision), and the lowest and highest classes are closed at the data minimum and maximum. Each value must belong to exactly one class, and the label must make clear which side of a break is inclusive. *Test: for random values, the class a value is assigned to matches the label range that contains its formatted value.*
- **R4.4** The legend shows the unit and, for normalised data, the denominator ("Schools per 10,000 residents"). Percent signs and currency follow `formatValue`.
- **R4.5** The legend shows **how many regions fall in each class** for the current year (small count or bar). [beyond guide; follows the histogram advice]
- **R4.6** Quantile and standard-deviation legends name the method in a short caption. Equal interval and natural breaks don't need to.
- **R4.7** The legend is always visible (or one tap away on phones; see R10). It is never only inside a hidden "info" panel.

### R5. Keeping classes stable through animation

- **R5.1** For any dataset with `hasTime`, breaks are computed **once over the pooled values of all years** in the series (or the selected `plotYearRange`, if that drives the map). They stay fixed as the scrubber moves and during playback. A given colour must always mean the same values in every year. *Test: breaks for dataset X do not change between `applyMapYearFromSeries(1990)` and `(2020)`.*
- **R5.2** For pooled breaks, choose the method from the pooled distribution (R2.2), and allow empty classes in a given year. Show them in the legend with a count of 0.
- **R5.3** If the series has a strong trend, so that pooled breaks leave most years in one or two classes, the app may offer an explicit "classes per year" toggle. When it is on, the legend must say "classes recalculated each year", and the legend values must visibly update during playback. Off by default.
- **R5.4** Changing level (district or province) or dataset recomputes breaks. Changing year does not.
- **R5.5** The colour of a region must not tween between classes during playback. Classes snap. A short (≤150 ms) cross-fade is allowed only if it never shows a colour outside the palette. [beyond guide]

### R6. Colour schemes

- **R6.1** Sequential schemes (lightness-ordered, single-hue or perceptually graded multi-hue, for example ColorBrewer Blues, YlGnBu, or viridis-like) are the default for all non-negative magnitudes, rates, percentages, densities and averages. **Darker = more** on the light basemap. On a dark theme, keep the ramp so that "more" is the end with the most contrast against the background.
- **R6.2** Diverging schemes (for example RdBu, PuOr, BrBG) are allowed **only** when the dataset has a meaningful midpoint, declared in the manifest (`midpoint`):
  - 0 for change, growth or balance (% change, net migration, surplus or deficit);
  - 100 for base-year or parity indices (index = 100, sex ratio 100);
  - the national (Sri Lanka) value for "above or below the national average" views. In that case the legend says "vs national average (x)";
  - 50% for two-way shares.
  The midpoint must be a class break (even k) or the centre of the neutral class (odd k), and the two arms may be uneven in length. *Test: no dataset without a declared midpoint renders with a diverging palette.*
- **R6.3** Qualitative (hue-only) schemes are only for nominal data (for example dominant religion or ethnic majority). They are never used for numbers, and lightness is never used to order unordered categories.
- **R6.4** Every palette passes a red-green colour-blindness check (deuteranopia and protanopia simulation, for example with Color Oracle), and neighbouring classes stay distinguishable. Avoid red-versus-green diverging schemes. *Test: palette CIEDE2000 ΔE between adjacent classes ≥ 10 under simulated deuteranopia.* [threshold beyond guide]
- **R6.5** Fill and boundary stroke are tested together. District boundaries are thin and neutral (for example white or mid-grey at 0.5-1 px), province boundaries slightly heavier when both are shown, and both stay below the fill in visual weight.
- **R6.6** Users can't pick an arbitrary palette in the main UI (it risks putting sequential data on a diverging ramp).

### R7. No data

- **R7.1** Regions with missing, suppressed or placeholder values (the zero runs dropped by `getParseDiagnostics()`) are filled with a **neutral pattern or texture** (for example light grey diagonal hatching), never with a palette colour and never with the lowest class colour. A true 0 is data and gets a class colour. *Test: a null value never resolves to a palette colour, and 0 never resolves to the no-data style.* [beyond guide; the guide notes zero is a valid value]
- **R7.2** The legend includes a "No data" swatch whenever at least one visible region has no data, and the count of such regions.
- **R7.3** Tooltips for no-data regions say "No data for {year}" (or the reason, if known: "not published", "region did not exist"). They never show "0" or "—" without explanation.
- **R7.4** No-data regions are excluded from class-break computation, from the class counts, and from rankings, or shown at the bottom of the rankings as "no data", never ranked.
- **R7.5** When a series for a region starts later, the region shows no-data styling for earlier years during playback. It is not carried back.

### R8. Proportional symbols at centroids

- **R8.1** Circle **area** is proportional to value: `r = rMax * sqrt(value / maxValue)`. Radius must never be linear in value. *Test: doubling the value multiplies the rendered area by 2 ± 1%.*
- **R8.2** Optional perceptual (Flannery) compensation `r ∝ value^0.57` may be offered [beyond guide], but plain area scaling is the default, and whichever is used is noted in the legend.
- **R8.3** `maxValue` for a time series is the maximum over **all years** (same reason as R5), so a circle's size means the same in every year.
- **R8.4** `rMax` is chosen so that the largest symbol does not cover more than about one and a half neighbouring districts at default zoom (Colombo and Gampaha are the stress case). Symbols are translucent fill (about 60-70% opacity) with a darker outline, drawn largest first so small ones sit on top.
- **R8.5** Zero values draw no circle (or a dot marker distinct from no-data). No-data draws nothing and is explained in the tooltip.
- **R8.6** Symbol legend: 2-3 nested circles (for example max, mid, small rounded values), with value labels formatted by `formatValue(..., 'legend')`, drawn at the true rendered size for the current zoom.
- **R8.7** When the polygons carry a choropleth and the symbols carry a second variable, the two variables must be logically related, and each needs its own legend entry (bivariate). The default for counts is neutral polygons plus symbols only.
- **R8.8** Graduated (classed) symbol sizes (3-5 sizes) are an acceptable alternative where exact sizes would be misread, using the same classification rules as R2-R5.

### R9. Tooltips, labels and visual hierarchy

- **R9.1** Tooltip order: region name, then the value in the dataset's unit (formatted `'tooltip'`) and the year, then the class range or rank ("3rd of 25"), then the denominator or raw count for normalised data where available. Keep it to at most 4 lines. Longer detail goes in the region profile panel.
- **R9.2** Tooltip values are exact (never just the class midpoint), so readers can recover what classing hides.
- **R9.3** The figure-ground order, strongest to weakest, is: thematic fill and symbols, then selected or hovered region outline, then unit boundaries, then region labels, then basemap. The basemap under a choropleth is muted (light, low-saturation, no competing colours). *Check: the squint test on a screenshot shows the thematic pattern first.*
- **R9.4** Region labels on the map (when shown) are sans-serif, at least 10-11 px on screen, letterspaced and centred in their polygons, with province labels larger or uppercase above district labels. Use one UI sans family throughout, with at most one serif companion.
- **R9.5** Highlighting the selected or hovered region uses an outline (stroke weight or colour), never a fill change that could be mistaken for another class.
- **R9.6** The map title or header states what, where, when and unit, plus the denominator ("Population density, persons per km², 2012"), together with the data source and last-update text.
- **R9.7** Rankings panel: for non-additive measures, never show a total row. For additive measures, a total is allowed (already enforced by `formatValue` and `MeasureSpec.additive`).

### R10. Interaction, web and mobile

- **R10.1** Keyboard: the map container is focusable, arrow keys pan and +/- keys zoom (Leaflet `keyboard: true`), and there is a reset-extent control that returns to the whole of Sri Lanka.
- **R10.2** Dataset search placeholder text says what can be searched ("Search datasets, e.g. population, schools"). Results update as the user types, are grouped by source or category with counts, and highlight the matching text. The sidebar list stays available as a way in that does not need search.
- **R10.3** Anything that filters what is shown (year range, level, selected regions) is visible as active state and can be cleared in one action, and the whole view state is in the URL (`useUrlSync`).
- **R10.4** On touch devices nothing depends on hover. Tap a region to show a compact bottom summary (name, value, year), and tap that for the full region profile. Tooltips must not cover the tapped region or the legend.
- **R10.5** On phones the legend is shown at least in compact form (a colour bar with end values and a "No data" swatch) without any tap. Expanding it shows full class labels.
- **R10.6** Interactive affordance: hover or tap cursor change and a one-line hint ("Tap a district for details") on first load.
- **R10.7** Playback: the current year is shown large near the legend or scrubber during animation, so readers always know what time they are looking at. Playback must not reset zoom or selection.
- **R10.8** Switching between district and province level changes geometry and recomputes classes (R5.4). Province maps must not reuse district breaks.
- **R10.9** Web Mercator is acceptable for display at Sri Lanka's extent and latitude (about 6-10°N, where area distortion is small and fairly uniform), but no area-based calculation may use Mercator coordinates (see R1.5).

---

## 3. Common mistakes checklist

- [ ] Choropleth of a raw count (population, schools, arrivals) instead of a rate or symbols.
- [ ] Rate built from a denominator from a different year, or the wrong denominator (schools per km² when per child was meant).
- [ ] Density computed from Web Mercator planar area.
- [ ] Breaks recomputed every year during playback, so the same colour means different values in different frames.
- [ ] Quantile classes on 9 provinces, or quantile hiding a huge range in the top class.
- [ ] Too many classes for the number of units (k > n/2), or empty classes when breaks are per-year.
- [ ] Unrounded break labels (12.3478 – 19.0021), labels that overlap or leave gaps, or more decimals than the source publishes.
- [ ] Diverging palette with no meaningful midpoint, or a midpoint that is not on a break or class centre.
- [ ] No-data drawn as the lightest class colour, or a true zero drawn as no-data.
- [ ] Legend missing the unit, denominator, no-data swatch or year.
- [ ] Legend hidden behind a button, especially on mobile.
- [ ] Proportional circles scaled by radius, or `maxValue` taken from the current year only.
- [ ] Red-green palette, or adjacent classes that can't be told apart under colour-blindness simulation.
- [ ] Hover-only details on touch devices.
- [ ] Selection highlighted with a fill change that looks like a data class.
- [ ] Basemap colours or heavy boundaries competing with the thematic fill (fails the squint test).
- [ ] Regional "total" shown for a percentage, rate or index.
- [ ] Two unrelated variables combined in one bivariate view.

---

## 4. Pages that could not be read

None. All 24 linked guide pages and the index were retrieved and read in full.
