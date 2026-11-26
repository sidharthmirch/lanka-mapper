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
| **Shift+click pins** a region on the map, table, Top Regions list or plot. A plain click still selects. | Compare a few named regions (retrieve value × n, then compare). | Direct action on the marks. Selection is multiple and toggles; plain click replaces; *Clear* empties. Reaction: the pinned outline on the map and pinned series in the plot. Spread: every view. | The first-load map hint, the row tooltip in the table, the inspector's empty-state line, and the table footer. | It replaces selecting one region after another and remembering the numbers. Eyes beat memory (L6B). |
| **Compare N** widens the inspector to put the selection and the pins side by side. | Compare regions across this dataset and its topic. | Indirect toggle. The reaction is a juxtaposed table (L6B), and the width change is a tween so the reader can follow it (L7A). | The button appears in the inspector header once two regions are in play, labelled with the count. | One shared row per measure puts the values on a common, aligned scale. The row's highest value is shaded, which is a preservative highlight (L7A). Unpinning happens in place. |

## Moving between datasets

| Interaction | Task | Loop | Found by | Worth it because |
| --- | --- | --- | --- | --- |
| **Topic switcher**: previous and next arrows plus a list, under the dataset picker. | Browse related indicators while keeping one question in mind ("what about power?"). | Indirect. Constrained navigation through one topic (L8A). The selected and pinned regions carry over (spread). | It sits directly under the picker and names the topic and position, for example "Energy and power 2 of 6". | A search for each sibling is human-powered search (L8A limits). Topics come from dataset names, not upstream categories, which are uneven. |
| **More in topic** in the region profile and the compare view. | Find where one region stands on every related dataset (retrieve value and rank). | Details on demand (L7A). Each row is also a link that switches the dataset with the region still selected. | It is the next section down in the profile. | It answers "is this region high on everything in this topic?" in one look. An old year is marked in the warning colour. |
| **Filters** for latest data, reporting level, topic and source. | Filter the catalogue (Amar) down to what is current or relevant. | Indirect widget. Faceted counts show what each choice leaves before it is picked, which narrows the gulf of evaluation (L8A). Spread: search, the inspector's list and Random dataset. | A labelled button beside search. When a filter is on, the button turns to the plate colour and shows a count, the search placeholder says "filtered", and the picker says what is filtered, with a link to clear it. | Filtering hides things (L8A), so the filter state is never invisible. "2025 or later" on the map currently leaves nothing, and the count says so before anyone clicks. |
| **Data ends** flag beside the year. | Judge whether the numbers are current enough to use (L3B provenance; L12A: the end year is a claim). | No interaction. Hover or focus shows the reason (details on demand). | It is always visible in the context row on every tab, and only when a dataset is overdue. | Most of the catalogue looks live because the feeds are re-fetched daily. The flag separates fetched from updated. |

## Reading the map in context

| Interaction | Task | Loop | Found by | Worth it because |
| --- | --- | --- | --- | --- |
| **Layers panel** on the map for rivers, basins, plants, grid and the generation mix. | Reconfigure which context sits under the data (L8A: reconfigure, encode). | An indirect, labelled widget beside what it changes. Opening it docks under the legend and never covers it. | A layers button on the map with the number of layers on, a button on the collapsed rail, and a row in the inspector's Layers section. | The inspector keeps the data encoding (shading, colour scheme, circles). The panel holds context, so the two jobs stop competing for one list. |
| **No camera jump.** Opening the panel, turning plants on, or popping out the generation mix leaves the view where it was. | Keep the reader's place while changing context. | The view is navigated only by the reader or by Reset framing (L8A: constrained, user-driven navigation). | Not applicable: nothing changes. | A view that refits whenever a panel opens breaks the reader's mental map (L7A change tracking). The island is still fitted around the permanent overlays. |
| **Plants bring the grid.** Turning plants on also turns the grid on, and the grid switch stays independent. If the grid came on only because of the plants, turning plants off turns it off too. | Relate generation to the lines that carry it (connect). | One action, two layers. Undoing it fully restores the earlier state. | The plants switch says so: "Turns the grid on with them." | Plants without the grid answer "where are plants?" but not "how is power moved?". The coupling only sets a default and never locks the grid on. |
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
