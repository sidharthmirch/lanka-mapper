---
version: 1
slug: "src-app-homepage-tsx"
primary_target: "src/app/HomePage.tsx"
related_targets: []
---

# Surface brief: Lanka Mapper app shell (Map, Plots, Table, Sources, inspector)

Scope: the whole working app at `/`. Visitor mode: Operate.
Audience and job: a student, journalist or researcher comparing Sri Lanka's districts and
provinces on a published statistic, at a laptop in daylight, sometimes on a phone.
Constraints: PRODUCT.md, AGENTS.md owner preferences, the cartography and DSCI 320 rule sets.
Decided unattended on 2026-11-25 (owner away, asked not to be consulted); no decision page ran.

## Direction contract

THESIS: A public reference that reads like the painted destination boards on Sri Lankan
buses: white enamel, blunt signage lettering, and bold number plates, with the data as the
only gradient on the page. It refuses the dark "data terminal" dashboard (near-black, one warm
accent, tracked mono caps) and its opposite, the cream editorial page with a serif.

AMENDED 2026-11-30 (owner's request: the jump from the previous theme was too large, work
some of it back in while keeping this direction). The neutrals now come from the previous
theme: warm paper ground and warm black ink by day, its green-black ground and warm off-white
ink at night. The signage (blue rail, yellow plates, Barlow, 3px corners, no monospace) is
unchanged. This is the terminal's ground under the board's paint, not a return to the terminal
and not the cream editorial page: there is still no serif and no terracotta in the shell.
Where the lines below say "white enamel", "cool cast" or "blue-black", read cream enamel,
warm cast and green-black.

OWN-WORLD: White enamel ground with a cool cast, blue-black paint ink, one deep transport-blue
shell rail, signal-yellow plates with black numerals for the thing currently selected (year,
rank, active tab), enamel red kept for warnings only. One signage family in three widths;
no monospace anywhere; figures tabular. Hairline black rules, square-ish corners (3px),
no glass, no glow. Night theme is the same board under depot light: blue-black enamel, white
paint, the same yellow plates.

STORY: The reader sees what is mapped and in what unit before anything else, trusts that a
darker region means a higher rate, and can move to the plot or table without the numbers
changing meaning.

FIRST VIEWPORT: Blue rail across the top carrying the product name, dataset title with its
measure subtitle, and search. Tabs below it as plain signage text, the active one on a yellow
plate. Map fills the work area; legend top-right, Top Regions top-left with yellow rank plates,
one time card bottom-centre with the year as the largest numeral on the page. Inspector on the
right. Primary action: dataset search in the rail.

Signature move: the number plate. Rank, current year and class counts sit on flat plates
(yellow for current, white-on-ink for the rest), set in the condensed width.

Raises: from the timetable rack, rank by weight, case and reversal inside a three-size type
scale, not by more sizes. From the emission-line plate, state is carried by form (solid,
dashed, hatched, struck) before hue. From the transit diagram, labels keep one fixed size and
the selected item is the brightest thing in its group while the others keep their colour.

FORM: candidate 6 of 7 on the grounded list (bus destination boards); seed:de1ff8a0e51d2440.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- Trilingual region names (Sinhala, Tamil, English), the boards' other signature, need a
  verified name table; proposed, not built.
- Whether the owner wants palette parity with artifacts.mirch.me restored.
