# Interactions and the tasks they serve

Every interaction added in November 2026, checked against the course rules in
`dsci320-principles.md`. For each one: the task it serves (L4A: an action on a
target), the interaction loop (L7A: action → selection → reaction → spread),
and L8A's three questions (which task, will users find it, is it worth the
time and space). Anything that failed the third question was left out; those
are listed at the end.

## Comparing regions

| Interaction | Task | Loop | Found by | Worth it because |
| --- | --- | --- | --- | --- |
| **Shift+click pins** a region on the map, table, Top Regions list or plot. A plain click still selects. On the map every pin gets a dashed ink outline over a light companion line, and the newest pin is the heaviest and darkest, stepping down to the oldest (six at most). Shift+drag and Shift+double-click do not zoom. | Compare a few named regions (retrieve value × n, then compare). | Direct action on the marks. Selection is multiple and toggles; plain click replaces; *Clear* empties. Reaction: the pinned outline on the map and pinned series in the plot. Spread: every view. | The first-load map hint, the row tooltip in the table, the inspector's empty-state line, and the table footer. | It replaces selecting one region after another and remembering the numbers. Eyes beat memory (L6B). |
| **Compare N** widens the inspector to put the selection and the pins side by side. | Compare regions across this dataset and its topic. | Indirect toggle. The reaction is a juxtaposed table (L6B), and the width change is a tween so the reader can follow it (L7A). | The button appears in the inspector header once two regions are in play, labelled with the count. | One shared row per measure puts the values on a common, aligned scale. The row's highest value is shaded, which is a preservative highlight (L7A). Unpinning happens in place. |

## Moving between datasets

| Interaction | Task | Loop | Found by | Worth it because |
| --- | --- | --- | --- | --- |
| **Topic switcher**: previous and next arrows plus a list, under the dataset picker. | Browse related indicators while keeping one question in mind ("what about power?"). | Indirect. Constrained navigation through one topic (L8A). The selected and pinned regions carry over (spread). | It sits directly under the picker and names the topic and position, for example "Energy and power 2 of 6". | A search for each sibling is human-powered search (L8A limits). Topics come from dataset names, not upstream categories, which are uneven. |
| **More in topic** in the region profile and the compare view. | Find where one region stands on every related dataset (retrieve value and rank). | Details on demand (L7A). Each row is also a link that switches the dataset with the region still selected. | It is the next section down in the profile. | It answers "is this region high on everything in this topic?" in one look. An old year is marked in the warning colour. |
| **Filters** for latest data, reporting level, topic and source. | Filter the catalogue (Amar) down to what is current or relevant. | Indirect widget. Faceted counts show what each choice leaves before it is picked, which narrows the gulf of evaluation (L8A). Spread: search, the inspector's list and Random dataset. | A labelled button beside search. When a filter is on, the button turns to the plate colour and shows a count, the search placeholder says "filtered", and the picker says what is filtered, with a link to clear it. | Filtering hides things (L8A), so the filter state is never invisible. "2025 or later" on the map currently leaves nothing, and the count says so before anyone clicks. |
| **Data ends** flag beside the year. | Judge whether the numbers are current enough to use (L3B provenance; L12A: the end year is a claim). | No interaction. Hover or focus shows the reason (details on demand). | It is always visible in the context row on every tab, and only when a dataset is overdue. | Most of the catalogue looks live because the feeds are re-fetched daily. The flag separates fetched from updated. |

## Moving through time

| Interaction | Task | Loop | Found by | Worth it because |
| --- | --- | --- | --- | --- |
| **Year scrubber in the table**, the same rail as the map's time card, beside previous and next steps. | Compare how the ranking moves over many years (L8A: navigate, in time). | Direct drag on a rail with one stop per data year. The table's columns keep their widths and decimals across years, so the eye tracks the change, not the layout (L7A change tracking). | It sits under the table header, where the year dropdown was. Only shown for three or more years; two years are one step apart. | A census series with 15 years took up to 14 clicks or a long native list. The rail matches the map, so one control is learned once. |
| **The year plate opens a year list**, on the map's time card and in the table. | Jump to a known year (retrieve value: "what was it in 1981?"). | Click the yellow plate; the list opens with the current year focused; arrow keys and Enter pick, Escape closes. Disabled while playback runs, like the steps. | A caret on the plate and the button's name ("Year 1981. Choose a year"). | Dragging to one year among many is fiddly on a narrow rail. The plate already holds the year, so the list costs no new space. |

## Measuring change

| Interaction | Task | Loop | Found by | Worth it because |
| --- | --- | --- | --- | --- |
| **Change from** a chosen base year: previous observation (the default) or any earlier data year, shared by the table's change column, the region profile, the map tooltip and the indexed plot's base, and kept in the URL (`base=`). | Compare change over a chosen span ("since 1871", "since the 1981 census") rather than since whatever came before (L8A: derive). | Indirect select beside each place change is read; every view follows. A region without a value in the base year shows a dash; a base no region has falls back to the previous observation. | In the table's year row, under the profile's change row, beside the indexed plot's base. The map tooltip adds "+87 since 1981" only when a base is chosen. | A change figure means nothing without its period, so every heading names the base year. One shared setting keeps the views agreeing. |

## Reading the map in context

| Interaction | Task | Loop | Found by | Worth it because |
| --- | --- | --- | --- | --- |
| **Layers panel** on the map for rivers, basins, plants, grid and the generation mix. | Reconfigure which context sits under the data (L8A: reconfigure, encode). | An indirect, labelled widget beside what it changes. Opening it docks under the legend and never covers it. | A layers button on the map with the number of layers on, a button on the collapsed rail, and a row in the inspector's Layers section. | The inspector keeps the data encoding (shading, colour scheme, circles). The panel holds context, so the two jobs stop competing for one list. |
| **Hover lifts the region.** The hovered region rises 4px as one flat sheet carrying its rivers, basins, grid, plants and circle: a thin light edge and the float shadow, with no scale or tilt. Its footprint underneath is painted the sea colour, so the original never shows as a second copy. Plants on the region rise with it at once, and moving onto a plant or circle keeps the region lifted. **A click holds the lift:** the clicked region stays up while the pointer moves to its plants and names or to other regions (which lift beside it), until a click lands on the sea or on another region. A selected region keeps its yellow outline, a pinned one its dashed outline. After 300 ms the names of the longest river stretches on it (up to four) and the basins named inside it come into focus on the sheet. When three or more context layers are on (rivers, basins, plants, grid), after 450 ms every other layer, names included, softens alike (slight blur and desaturation) and stays soft while the cursor moves between regions; with fewer layers nothing softens. | Locate the region under the cursor and read its value and what crosses it (L7A: highlight, focus plus context). | A copy in its own layer above every island layer (`src/lib/mapPanes.ts`); the originals are never redrawn or reordered and stay interactive below it. The blur eases in over half a second and out in a fifth, so short passes never flash; touch screens skip it (no hover to end). Reduced motion: a static 4px rise, no tilt, no fades. | Every hover on the map, and a hover in the rankings, table or plot (no blur for those). | The first version raised the region's own polygon, which painted over rivers and the selection outline. The second left the lines and names behind; the region now carries everything drawn on it. |
| **No camera jump.** Opening the panel, turning plants on, or popping out the generation mix leaves the view where it was. | Keep the reader's place while changing context. | The view is navigated only by the reader or by Reset framing (L8A: constrained, user-driven navigation). | Not applicable: nothing changes. | A view that refits whenever a panel opens breaks the reader's mental map (L7A change tracking). The island is still fitted around the permanent overlays. |
| **Plants bring the grid.** Turning plants on also turns the grid on, and the grid switch stays independent. If the grid came on only because of the plants, turning plants off turns it off too. | Relate generation to the lines that carry it (connect). | One action, two layers. Undoing it fully restores the earlier state. | The plants switch says so: "Turns the grid on with them." | Plants without the grid answer "where are plants?" but not "how is power moved?". The coupling only sets a default and never locks the grid on. |
| **Parts of each line layer** as switches: main rivers, tributaries, streams; the 12 largest basins, the next 18, smaller basins; 220 kV, 132 kV and lower-voltage grid lines; names for rivers and basins. | Reduce the context to what the question needs (L8A reduce: filter), for example only the main rivers over a district map. | Indirect switches under the layer's own switch; the map redraws at once. Basin names never appear for a hidden border. | The parts appear under the layer while it is on, one row each, smaller than the layer's switch. | A segmented choice beside a switch read as two kinds of control for one job (feedback, 2026-11-25). Independent switches also allow "tributaries only". |
| **Plant types** as chips with counts, acting as both the legend and the filter. | Filter plants by type and read what each colour means. | Direct labelling (L9A): one control is the key. Counts and MW shown update as types are toggled. | The chips appear under the plants switch while plants are on. | A separate legend plus a separate filter list would double the space for one idea. |
| **Click a plant** for details and its Global Energy Monitor wiki page. Hover still shows name and capacity. | Look up one plant's owner, units and status. | Details on demand on a click, so it works on touch (L7A: hover fails on touchscreens). | The hover tooltip ends with "Click for details". | GEM keeps per-plant history that our data does not. 91 of 252 plants link to their page; the rest link to a wiki search. |
| **Generation mix docks** in the layers panel and can be popped out to float. | Read the national mix next to the plants it comes from. | Starts docked. Pop out or dock it again on request. | It sits under its own switch in the panel. | Floating by default made the map jump and covered the island's north. |

## Encodings that remove the need for interaction

These are not interactions. They are listed because each one replaced an
interaction we would otherwise have needed (L8B: run the design backwards,
encoding before interaction).

- **Rivers by importance.** Main stems are drawn bold with a halo and labelled along the channel. Named tributaries are thinner. Unnamed streams appear only from zoom 9. Line width is a magnitude channel for importance (L2B). At island scale this removes the noise of 3,000 equal-weight segments, with no need for a toggle.
- **Basin names by size.** At island scale only the largest basins are named, and more appear on zooming in. Label density follows scale, so labels never need a toggle to stay readable. A toggle is still offered for readers who want the plain map.
- **Diverging change colour** in the table, the profile and the compare view. Green marks an increase, red a decrease and grey no change. Full colour is set at the column's 90th percentile, so one outlier does not grey out the rest (L9B: diverging scale around a meaningful midpoint). The +/− sign stays, so red-green colour blindness loses nothing.
- **Province grouping** in district tables. Sorting by the Province column groups districts under a subtotal (or a mean, for rates) and each group can be collapsed. This is aggregation (L8A reduce) without leaving the table.
- **"#" for rank** everywhere: #1 is the highest value.

## Considered and left out

- **Hover to preview a related dataset on the map.** It would serve the same task as the topic switcher, at the cost of a full reload on every hover and a broken gulf of evaluation (what am I looking at?).
- **Keyboard shortcuts for the next and previous dataset.** Users would not find them (L8A presence), and the arrows are one click away.
- **Auto-switching to the newest dataset in a topic.** It would change what the reader is looking at without being asked.
