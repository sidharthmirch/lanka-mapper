# DSCI 320 design principles

Source: the owner's own DSCI 320 (UBC, *Visualization for Data Science*) course materials in Google Drive, folder `dsci 320` → `Lectures`, read 2026-11-25. Everything here is paraphrased. No slide text is copied beyond a few words, and no figures are reproduced. Where a topic is not in the lectures, this file says **not covered** rather than filling the gap from general knowledge.

Lecture codes used throughout:

| Code | Lecture |
|---|---|
| L01 | Prologue |
| L2A | Viz grammar |
| L2B | Effective encodings |
| L3A | Categorical charts and critique |
| L3B | EDA I |
| L4A, L4B | Viz zoo and task abstraction, parts 1 and 2 |
| L5A | Evidence selection |
| L5B | Missingness |
| L6B | Multiview |
| L7A | Interaction I |
| L7B | Programming interaction |
| L8A | Interaction II |
| L8B | Interaction III |
| L9A | Perception |
| L9B | Colour and maps |
| L11A | Narrative viz |
| L11B | Design tips |
| L12A | Ethics |
| N8 | Owner's W08 notes |
| N23 | Owner's Nov 23 lecture notes |

---

## 1. Inventory

### 1.1 Files read

All files were read as text through the Drive connector (`read_file_content`). Nothing was downloaded or modified.

| Code | Lecture title (from slides) | Drive file name | Covers |
|---|---|---|---|
| L01 | The Prologue: the case for visualization | `W01 - Prologue.pdf` | Why vision (high bandwidth, parallel, preattentive); vis definition; context gives data meaning; Anscombe; human in the loop; task vs design/theory; intro to marks and channels; vis across the data-science pipeline |
| L2A | Viz grammar: marks, channels, data types | `W02 - Viz Grammar - Marks, Channels, Data Types.pdf` | Items, attributes, keys; dataset types; nominal/ordinal/quantitative/temporal; marks and channels; a three-question deconstruction; Altair type suffixes |
| L2B | Effective encodings and channel properties | `W02 - Effective Encodings and Channel Properties.pdf` | Data vs conceptual model; interval vs ratio (bars need a true zero); cardinality and discriminability step counts; marks constrain channels; expressiveness and effectiveness; magnitude and identity channel rankings; critique vocabulary |
| (L2B alt) | same | `W02 - Effective Encodings and Channel Properties (alt version, was lec2B).pdf` | Text identical to L2B; any differences are image-only |
| L3A | From encodings to judgement | `W03 - Categorical Charts and Critiquing Them.pdf` | Hue cannot carry order; mark dimensionality (pie and rose are 1D); aligned vs unaligned vs length judgements; bar variants (regular/grouped/stacked/normalized) and the question each answers; a four-step critique; rose-chart critique |
| (L3A alt) | same | `W03 - Categorical Charts and Critiquing Them (alt version, was lec3A).pdf` | Text identical to L3A |
| L3B | EDA I: initial data analysis | `W03 - EDA I - Stage 1 and 2.pdf` | Always plot; structure/quality/distribution profile; missingness as a question; provenance; four sources of limits (concept, coverage, resolution, meaning); truncated histogram tails |
| L4A | Viz zoo and task abstraction (1) | `W04 - Viz Zoo and Task Abstraction (Part 1).pdf` | Nested model; task = action on target; Amar's 10 tasks; the task sets which attribute gets position; filter vs extremum vs anomaly; show coverage context |
| L4B | Viz zoo and task abstraction (2) | `W04 - Viz Zoo and Task Abstraction (Part 2).pdf` | Idiom catalogue with the Amar tasks each makes easy or hard; types of EDA; variable roles |
| L5A | EDA II: evidence selection | `W05 - EDA II - Evidence Selection.pdf` | When a question earns a chart vs a number or short table; a single winner hides the pattern; numbers vs pictures; show n; answerability; histogram bin width |
| L5B | EDA III: missingness | `W05 - EDA III - Missingness.pdf` | Four quality checks (missing, impossible, placeholder, meaning); co-missingness; compare shares, not counts; group size; five actions for a flag; complete-case bias; checking associations |
| L6B | Multiview | `W06 - Multiview.pdf` | Eyes beat memory; Baldonado rules; juxtapose/partition/superimpose; shared vs independent axes; layering limits; linked views (encoding × data × navigation); link direction; small multiples; costs; fewer than five views; consistency |
| L7A | Interaction I | `W07 - Interaction I.pdf` | Composition and scale sharing; sketching; action → selection → reaction → spread; selection semantics and the empty state; highlight vs filter vs details on demand vs navigate; highlight techniques and their trade-offs; animated transitions |
| L7B | Programming interaction | `W07 - Programming Interaction.pdf` | Define/Add/Use; point vs interval selections; nearest-point hover; empty-selection semantics; highlight with encoding, filter with transform; cross-filtering |
| L8A | Interaction II: what makes an interaction good | `W08 - Interaction II.pdf` | Meaningful vs simple interactions; gulfs of execution and evaluation; presence, flow, spread, activation; 0.1 s / 1 s / 10 s responsiveness; user intents; constrained vs unconstrained navigation; limits of interaction; animation vs small multiples; reduce (filter, aggregate) |
| L8B | Interaction III: human–information discourse | `W08 - Interaction III.pdf` | Repeats L8A, plus scrollytelling vs martini glass, audience definition, and a unified critique/design procedure |
| N8 | Owner's notes | `W08 - User Interaction Analysis (my notes).md` | The owner's application of the L8A rubric to two published visualizations (embedded screenshot not viewable) |
| L9A | Graphical perception | `W09 - Perception for Design.pdf` | Stevens' power law; bars beat pies; common-scale alignment; Weber's law (give a reference); popout vs conjunction search; inattentional and change blindness; separable vs integral pairs; Gestalt; labels follow grouping (direct labelling) |
| L9B | Colour and maps | `W09 - Color and Maps.pdf` | Colour as luminance/saturation/hue; relative judgement; luminance carries edges and text; 6–12 categorical colours; rainbow critique; categorical/sequential/diverging/cyclic; colour × size; saturation/luminance/transparency are integral; colour-vision deficiency; projections; when to use a map; choropleth, area bias, normalization; symbol maps, cartograms, dot density |
| L11A | Telling stories with data | `W11 - Narrative Viz.pdf` | Finding titles; the job of title/subtitle/annotation/caption; words win over the chart; author- vs reader-driven; scrollytelling and martini glass; users rarely find interactions; a default view that teaches; transitions; framing; text accessibility (FYI) |
| L11B | Design principles, and when they bend | `W11 - Design Tips.pdf` | Five C's (Clarity, Comparison, Convention, Composition, Consistency): data-ink, chartjunk evidence, dual axes, index when units differ, no unjustified 3D, sensory vs arbitrary encodings, Few's dashboard definition and pitfalls, lead with the finding, same field same look, one colour one meaning |
| L12A | Honest by design | `W12 - Ethical Viz and Data Loopholes.pdf` | Measure choice; misleading vs wrong; framing titles; truncated axes (bars from zero, lines on a stated range); dual-axis trick; the start year is a claim; projection; data feminism (context, power, labour); privacy; missing datasets; self-audit |
| N23 | Owner's notes from the 23 Nov lecture | `Nov23 Lecture.md` (in `dsci 320`, not in `Lectures`) | The owner's five-C's critique of a two-view spending/GDP dashboard (embedded screenshot not viewable) |

### 1.2 Not read, unreadable, or missing

- **Image-only content.** Every PDF's figures, example charts, ranking graphics, colour swatches, demo GIFs and redesign answer slides came through only as captions or surrounding text. Rules that depend on a figure's content are marked as image-only or left out.
  - The full Munzner ranking figure in L9A is image-only. The text version is in L2B.
  - The specific misleading-chart tricks in L12A are image-only.
  - The rose redesign answers in L3A are image-only.
- **Embedded screenshots** in both of the owner's notes files point to a local Mac path and could not be viewed.
- **No W10 lecture exists** in the `Lectures` folder. The sequence goes W09 → W11.
  - A search for `W10`, `lec10` and `Lecture 10` found two `lecture10.pdf` files from 2024 and 2025, in folders named `slides` and `lectures` outside `dsci 320`.
  - Judgement call: these belong to other courses and were not used.
- **W06 has only lecture "6B"** (multiview). No 6A deck is in the folder.
- **Not lectures, so not used as rule sources:**
  - `dsci-320-notebooks/` (class2A, class2A_extends, class5A_B, class5A_B_extends, quiz5_practice notebooks)
  - `class7B.ipynb`, `tutorials/`, `project/`, `Proj/`, `dsci320-repo-template/`, `flashcards/`
  - `ALTAIR_TUTORING.md`, `DESIGN.md`, `PRODUCT.md`
  - hidden tool folders (`.claude`, `.impeccable`, `.code-review-graph`)
  - Judgement call: the brief asked for lectures. The class notebooks are lab companions to the decks above, and the decks already carry their design content.

---

## 2. Per-lecture principles (paraphrased)

### L01: Prologue
- Vision is a high-bandwidth, parallel channel, so a good picture gives an overview no table or text can.
- A visualization exists to help a person do a task more effectively. It is external cognition that replaces mental work with perception.
- On its own, data has no meaning. Context and relationships give it meaning, and visualization supplies that frame.
- Summary statistics can be identical for very different data (Anscombe), so always look.
- Keep a human in the loop when questions are ill-specified or when users need to verify or trust an automated answer.
- Design starts from the task (what the reader must find out). How it is built follows evidence about perception.
- A chart is marks plus channels. Channels differ in what kind of information, and how much, they can carry.

### L2A: Viz grammar
- Data type is a modelling choice made for the question, not the storage type. A year can be temporal, ordinal or quantitative. A numeric code (a postal code) is nominal.
- Know the key: in panel data the key is region plus year, not region.
- Four attribute types, defined by the comparisons they allow:
  - nominal: equal / not equal
  - ordinal: adds order
  - quantitative: arithmetic
  - temporal: quantitative with a calendar
- Deconstruct any chart with three questions:
  1. What is the mark?
  2. Which channels vary?
  3. How many attributes are encoded?
- State types explicitly rather than trusting a tool's guess.

### L2B: Effective encodings and channel properties
- **Interval vs ratio.** A bar encodes distance from zero, so bar length is valid only for ratio data (true zero). Interval data (°C, calendar years) belongs on position: a dot, not a bar.
- **Cardinality vs discriminability.** Each channel supports only a limited number of distinguishable steps:
  - line width about 4
  - hue about 5–8 (one slide says about 10)
  - shape about 5
  - position very many

  Put high-cardinality attributes on position and low-cardinality attributes on colour.
- **Marks constrain channels.** Points leave size and shape free. Lines leave width. Interlocking areas (polygons) leave only colour. That is why choropleths use colour: it is what remains, not the best channel.
- **Expressiveness.** The encoding shows all of the attribute's structure and nothing more. Ordered data goes on magnitude channels, categories on identity channels.
- **Effectiveness.** The most important attribute (set by the task) gets the most accurate channel available.
- **Magnitude ranking**, best to worst:
  1. position on a common scale
  2. position on an unaligned scale
  3. length
  4. tilt/angle
  5. area
  6. depth
  7. luminance
  8. saturation
  9. curvature
  10. volume
- **Identity ranking**, best to worst: spatial region, hue, motion, shape.
- A symptom of a failed encoding: the chart has to print its values in text to be read.
- **Sort order.** Sorting by value makes position carry rank as well as identity. Alphabetical order is neutral. An arbitrary order the reader may take as meaningful says something the data does not.
- **Critique on theory, not taste.** Every redesign names what it gives up. Four grounds for a critique:
  - type mismatch
  - channel property (too many levels, too little accuracy)
  - low-ranked channel
  - task fit
- A cyclic attribute (month) suits angular position.

### L3A: Categorical charts and critique
- Hue has no order. Ordered attributes (an income group) need one hue stepped in luminance or saturation, light to dark in data order.
- Classify a mark by the spatial freedoms it uses. Pies and roses are 1D marks: angle or radius carries the value.
- Accuracy depends on alignment, distractors, distance and a common scale. Aligned judgements are the most accurate, then unaligned, then bare length.
- Bar variants answer different questions:
  - plain bars: compare categories
  - grouped bars: within and between groups
  - stacked bars: totals plus rough parts. Only the bottom segment is aligned.
  - normalized stacked bars: proportions only, with no totals

  Choosing one means choosing what to make hard.
- **Critique in a fixed order**, for each data-carrying channel:
  1. inferred attribute and type
  2. discriminability
  3. expressiveness
  4. effectiveness

  Name the fault, its cost to the reader, and what the fix gives up.
- Encoding a value on radius while drawing an area inflates large values (area grows with radius squared).

### L3B: EDA I
- Never rely on summary statistics alone. Plot.
- Profile every attribute:
  - type
  - meaning
  - cardinality or range
  - percent missing, as both count and share
- "Complete" does not mean "correct". Look for impossible values and odd tails.
- Missingness can be invisible under one grouping and strong under another. One clean check is not proof.
- Dropping missing rows can shift results a lot.
- A histogram that cuts off its tail must say what lies outside the axis.
- Ask where the data came from: who collected it, why, what, how, when. Data has four kinds of limit:
  - concept: a proxy vs the real thing
  - coverage: who is in and who never was
  - resolution: whether it was recorded at the right grain
  - meaning: whether the value means what it seems to

  Scope claims to the coverage.
- Phantom zeros (zero stored where the value was not recorded) and heaping are failures of meaning or resolution.

### L4A: Viz zoo and task abstraction (1)
- **Nested model.** Domain → abstraction (what and why) → idiom (how). An error upstream cascades: a well-made chart for the wrong task is still wrong.
- **Task = action on target.** Write the task pair before choosing a chart.
- **Amar's ten tasks:** retrieve value, filter, compute derived value, find extremum, sort, determine range, characterize distribution, find anomalies, cluster, correlate. Trends over time count as correlate. Comparison is a meta-operation above the ten.
- Perception fixes the channel ranking, and the task sets the priority. The attributes the task names get position.
- What each task wants on screen:
  - filter: a visible threshold
  - find extremum: sorted, aligned position
  - find anomalies: the surrounding pattern, so the break is visible
- Keep coverage visible. If an attribute exists for only some items or years, say so on the chart.
- Tool defaults bias which questions get asked.

### L4B: Viz zoo and task abstraction (2)
- Read any idiom by its channels, position first. What each idiom makes easy and hard:

  | Idiom | Easy | Hard |
  |---|---|---|
  | Line chart (asserts that x is ordered) | correlate over time, find extremum | retrieve exact value, distribution |
  | Bar chart | sort, find extremum, retrieve value | distribution, anomalies |
  | Histogram | distribution, range | retrieve value |
  | Stacked bar | totals | middle segments |
  | Bubble chart | find extremum on the area attribute | retrieve value or sort by area |
  | Layered densities | distribution shape | counts (densities hide them) |

- Numerical summaries and graphical views are both legitimate EDA.
- A variable's role (outcome vs explanatory) is a claim about the question, not a property of the data.

### L5A: Evidence selection
- **Not every question earns a chart.** A number, a name or a short table is often the better answer. A chart earns its place when:
  - many values must be compared at once
  - a relationship matters more than exact numbers
  - the shape is unknown and could surprise
- A single winner hides the pattern. Three rewrites make a question chart-worthy:
  - show the whole ranking, not only the top
  - add a second attribute (time, place)
  - ask what stands out
- Numbers catch single values, and pictures catch shape. Neither catches what was never recorded.
- **Pair every chart with its count**, and every summary with a look at its distribution. Show n behind aggregates: a sharp drop resting on 9 vs 7 items is not a trend.
- Answerability depends on what a field actually means. Read the data dictionary.
- Histogram bin width changes what is visible. Try more than one width, and don't trust tool defaults.

### L5B: Missingness
- **Four checks for every attribute:**
  - missing
  - impossible
  - placeholder or heaped
  - means what you think
- Check the domain rule before calling values heaped.
- Tools miscount in both directions. Placeholder strings count as data, and blanks get dropped silently. Verify that counts add up to the row total.
- Charts may drop blanks silently on numeric fields and show "null" on categorical ones.
- Same share missing does not mean the same rows. Check co-missingness.
- Compare shares, not counts. Ask whether a difference is big enough, and whether the group is big enough (13 of 41 is fragile).
- **Reporting missingness:** say how much, where, and the likely cause with evidence. If no pattern was found, say what was checked, and don't claim "at random".
- **Five actions for a flag:**
  - drop all incomplete rows
  - drop rows missing the target attributes only
  - set bad values to NA but keep the row
  - narrow the question
  - keep "not recorded" as its own category

  Imputation is not used in the course.
- Complete-case analysis can bias subgroups heavily. A feasibility caveat must name the rows it applies to.
- Before trusting an association, check three things:
  - whether it is made of blanks
  - whether it holds within groups
  - whether it is true by definition or by a recording rule

### L6B: Multiview
- **Eyes beat memory.** Comparing side-by-side views is easier than comparing against a remembered frame. Animation forces memory comparison; animated transitions are the safe exception.
- **Baldonado rules.** Add views for diversity, complementarity or decomposition, and weigh the costs: learning, memory, comparison, context switching.
- Three ways to facet:
  - juxtapose: views side by side
  - partition: one view per group
  - superimpose: layers in one frame

  The first partition decides which comparison is easy.
- **Shared vs independent axes.** A shared y compares magnitudes. An independent y compares shapes only. Small groups look flat on a shared y. If tiny groups are omitted, say so.
- **Layers.** Two layers are easy, three need care. The foreground gets strong contrast, the background is desaturated. Layered lines: a few dozen at most.
- **Linked views** are characterised by what they share: encoding, data (all, a subset, none) and navigation.
  - Linked highlighting shows how a group in one view spreads out in another.
  - Bidirectional links are almost always better than one-way links.
- Small multiples: same encoding, one slice per panel. Interactive small multiples highlight the same item in every panel.
- **Consistency.** The same attribute gets the same scale and colours in every view. Most designs use fewer than five views.
- Prefer highlight over filter. Aggregate before shipping data to the chart.

### L7A: Interaction I
- **The interaction loop:** action → selection → reaction → spread (self-contained or propagated).
  - Actions are direct (on the marks) or indirect (widgets, legends).
  - Hover is quick but does not work on touchscreens.
- **Selection semantics** must be designed explicitly:
  - empty
  - single (replace)
  - multiple (add)
  - toggle
  - clear
  - interval

  Decide what the user sees when nothing is selected yet.
- **Reaction types:**
  - highlight: restyle, keep everything on screen
  - filter: remove what doesn't match
  - details on demand
  - navigate through values (stepping through years)
  - navigate the viewpoint (pan and zoom)
- **Highlight or filter.** Highlight when the selection must be seen against the rest. Filter when another view should summarise only the selection.
- **Highlight techniques:**
  - Colour change is destructive: it replaces existing colour coding.
  - Outline, stroke width and opacity are preservative.
  - Match the technique to the mark: outlines for large marks, size or colour for small ones, stroke or dash for lines, fade the rest when there are many items.
  - Bring selected marks to the front.
  - A highlight needs enough contrast to pop out.
- Avoid motion as a highlight within a single view.
- Animated transitions between states help users track items. Stage them to reduce load.
- Widgets afford and self-document when labelled, but they cost screen space.
- Sketch many alternatives before polishing one.

### L7B: Programming interaction
- Every interaction is defined, attached to the view the user acts on, and used in an encoding or a filter. A selection is a true/false test per row.
- **Empty-selection default.** If an empty selection matches everything, everything looks selected at first. Usually set it to match nothing.
- Hover with a nearest-point trigger so users don't have to land exactly on a mark.
- Highlight with conditional encoding, and filter with a filter transform. Cross-filter a different view from the one being brushed.
- Check that the trigger is the one intended (a "hover" defined as a click silently does nothing on hover).

### L8A: Interaction II
- **Meaningful vs simple.** A meaningful interaction serves a specific analytic task. Blanket pan/zoom and default tooltips are simple, not meaningful.
- **Gulf of execution** ("how do I?") is narrowed by affordance and **presence**: make interactions explicit with labels, cues or a cursor change. An unadvertised brush is implicit.
- **Gulf of evaluation** ("what happened?") is narrowed by clear feedback, and by continuous reactions that let the user follow the change.
- **Activation:** usually immediate.
- **Responsiveness:**
  - about 0.1 s for hover and drag feedback
  - about 1 s for a click's linked update
  - about 10 s for heavy work, which needs a progress indicator

  Added latency of half a second reduced exploration.
- **User intents:** select, filter, reconfigure (sort, rebaseline), encode (switch idiom), navigate.
- **Navigation.** Constrained navigation (zoom to a picked region) is easier to follow than free camera movement.
- **Limits of interaction:** it costs time and attention; users may not do what was planned; it can turn into human-powered search; remembering past states costs memory; controls take space; hidden features go undiscovered.
- **Three questions to justify an interaction:**
  1. Which task does it serve?
  2. Will users find it?
  3. Is it worth the time and space?
- **Animation vs small multiples.** Animation suits storytelling and two-state transitions. For many states with changes everywhere, use small multiples (for analysis they were more accurate than animation).
- Linking an overview to a detail view made browsing 30–80% faster.
- **Reduce.** Filtering is easy to understand but puts things out of sight and out of mind. Aggregation shows the whole at once but can hide differing distributions.

### L8B: Interaction III
- **Martini glass:** the finding stated in a heading, the chart, a caption, then a dashboard. The chart makes its point before any interaction, then hands over control.
- **Scrollytelling** suits findings that unfold in steps.
- Define the audience as a role you could name. Domain knowledge and chart literacy are separate. Say whether the reader will decide or make sense of something.
- **Unified procedure:**
  1. For every data channel, run the four critique questions.
  2. For every interaction, run the action/selection/reaction rubric.
  3. Confirm each interaction is meaningful.

  To design, run it in reverse: task and data → channel → interaction only where a task needs it.

### N8: owner's W08 notes
- The owner applied the rubric to a tabbed bubble view.
- Takeaway: keeping each mark's identity and size constant across animated view changes lets users track it.
- A hover tooltip was classified as direct, implicit, discrete, self-contained and immediate.

### L9A: Graphical perception
- **Stevens' power law.** Length is read about linearly. Area and brightness are underestimated. Saturation is exaggerated.
- Position beat angle about 2:1, so bars beat pies.
- **Alignment.** A common baseline is position on a common scale. Small multiples are unaligned position. Stacked upper segments are bare length.
- **Weber's law.** Small differences between large values are hard to see. Give the eye a reference: a baseline, frame or gridlines.
- Perceived lightness depends on surroundings.
- **Popout.** A target differing in one feature is found in parallel, regardless of how many distractors there are. A conjunction of features does not pop out. Highlight with a single channel.
- **Inattentional and change blindness.** Unattended changes, especially across an interruption, are missed. Highlight what changed, and put compared things side by side.
- **Separability.** Position + hue is fully separable. Size + hue interferes some. Width + height is integral. Use separable pairs when each attribute must be read alone.
- **Gestalt grouping:** enclosure, connection, proximity, similarity, plus continuity, closure, symmetry, figure/ground and common fate.
- **Labels are marks.** Group a label with its mark by proximity or connection. Direct labels beat legends, because a legend forces eye travel and memory.
- Critique levels: one channel (accuracy, discriminability, popout); a pair of channels on one mark (separability); the whole view (grouping).

### L9B: Colour and maps
- **Colour is three channels:**
  - luminance and saturation are ordered but rank low for magnitude
  - hue is unordered and good for identity
- Colour is judged relatively.
- Luminance carries edges, fine detail and text. Labels, thin lines and small marks need luminance contrast with their background.
- **Discriminable colours are few.** Categorical palettes hold about 6–12 colours, including background and highlight. Ordered maps hold far fewer steps than a continuous ramp suggests.
- **Rainbow is a poor default:** no agreed order, perceptually nonlinear, uncontrolled luminance, and false edges.
- **Match the map to the attribute type:**
  - categorical: distinct equal-emphasis hues
  - sequential: a luminance ramp
  - diverging: a neutral midpoint with saturated ends, only for a meaningful midpoint
  - cyclic
- **Six questions before choosing a colour map:**
  - segmented or continuous?
  - sequential, diverging or cyclic?
  - how many hues?
  - perceptually linear?
  - luminance-ordered?
  - colour-blind safe?
- **Colour and size interact.** Use saturated colours for small regions and muted ones for large regions. Use 3–4 steps for small separated regions and more for large contiguous ones.
- Saturation, luminance and transparency are integral. Never encode two attributes on them in the same mark.
- **Colour-vision deficiency.** About 8% of men and 0.5% of women have red-green deficiency.
  - Never encode by hue alone.
  - Blue/orange is safe.
  - Simulate the palette.
  - Highlights must pop out on a channel everyone can see.
  - Fix a red/green diverging map with blue–white–orange.
- Use research-based palette tools. Never hand-build a palette.
- **Maps:**
  - Every projection distorts something. Mercator inflates area at high latitude; this matters at country and world scale, much less at city scale.
  - A map is a chain of choices, and the user sees only the last.
  - Use a map only when "where" is part of the question. Otherwise it is a slower bar chart.
  - Geometry and table join on a key, and mismatched keys leave blank regions.
- **Choropleth:**
  - regions coloured with a sequential, segmented map
  - one variable at a time
  - always normalized: a rate, not a count. A map that looks like population probably is population.
  - classes and the colour map both change the story
  - best when regions are of similar size
  - shows the overall pattern, not exact values, because colour is a weak magnitude channel
  - area bias: big, sparse regions dominate
- **Alternatives:**
  - proportional symbols, which remove area bias but overlap and have their area underestimated
  - grid cartograms
  - contiguous cartograms
  - dot density
- **Not covered:** classification methods (quantile, equal interval, Jenks). The slides only say that classes change the story and must be chosen with care.

### L11A: Narrative viz
- **Finding titles.** A title should state what happened, not the topic, and should work if it is the only thing read. Use finding verbs.
- Write the finding as a sentence. If you can't, the chart isn't ready.
- **Each kind of text has a job:**
  - heading: the finding
  - title: this chart's part of the finding
  - subtitle: what is measured
  - annotation: a value or context at a mark
  - caption: evidence, context the chart can't show, and n when items are omitted
- **Words win.** People remember the title more than the chart. The caption must stress what the chart also shows.
- **Text in a story chart interprets; text in a dashboard orients.** A dashboard's text asks a question to chase and tells users what they can do, rather than handing them insights.
- **Author-driven vs reader-driven is a dial.** Martini glass and scrollytelling each have requirements: no scrolljacking, text never covers what it describes, the stem stands alone.
- **Users rarely find interactions.** First clicks came 22–52 seconds in. Put the point in the default view and the depth behind interaction.
- **Make the default view teach:**
  - a stimulating default (open on the relevant period)
  - a tacit tutorial (link pre-applied, selection shown, others dimmed)
  - an invitation (an inspection question plus a visible control)
- Six transition types between charts. Connect chapters by stating a relationship (complicates, extends, qualifies).
- Every story choice is a frame. State what it leaves out.
- **FYI on accessibility:** four levels of text description. Ask what the text would need to say without the chart.

### L11B: Design tips (five C's)
- **Foundation:** the most important attribute goes on the strongest channel.
- **Clarity:**
  - Keep the data-ink ratio high: lighten or remove borders, fills, heavy grids and decoration.
  - Remove redundant ink (dots on every line point, legends that repeat the axes).
  - A light grid that aids reading earns its place.
  - Direct-label line ends, and add one annotation on the finding.
  - Chartjunk evidence is mixed: embellish *with* the data, not around it.
- **Comparison:**
  - Dual axes are designer-chosen and break the common scale. Share an axis, or index (a base period = 100), or use aligned panels.
  - Compare side by side (eyes beat memory); for analysis, small multiples beat animation.
  - No unjustified 3D.
- **Convention:**
  - Prefer sensory encodings (longer means more) over arbitrary ones (legend colour codes).
  - Respect shared conventions: higher and darker mean more.
  - Check what colours mean culturally to the audience.
- **Composition (Few):**
  - A dashboard shows the most important information, on one screen, readable at a glance.
  - Pitfalls: exceeding one screen, too little context, too much precision.
  - Each view must show something the others don't (parsimony).
  - Lead with the finding: the main view goes first and largest.
  - Exploratory dashboards may use tabs if each screen works on its own.
- **Consistency:**
  - The same field keeps the same scale, order, format, name and colours everywhere.
  - Different fields get different hues.
  - One colour means one thing in every view: grey first, then a single highlight colour.
  - Baldonado for linked views: self-evidence, consistency, attention management.
  - Break consistency only on purpose, and label the break.

### N23: owner's 23 Nov notes
The owner's critique of a two-view dashboard applied the five C's:
- adjust money for inflation (a measure choice)
- red used for positive breaks convention
- the two x-axes ran in opposite directions
- background fills, tick lines and emoji in titles were unnecessary
- redundant trailing zeros in axis labels
- missing inspection question and view titles
- inconsistent colour keys and axis names ("FY" vs "Year") across the views

### L12A: Ethics ("Honest by design")
- **The measure chooses the story.** Absolute vs share-of-GDP can reverse a trend. When another measure changes the answer, show it or name it.
- **Misleading is not wrong.** Every number can be accurate while the takeaway is false.
- **Framing.** The title claims only what the chart shows. Readers follow titles and rarely notice slant.
- **Scaling:**
  - Bars start at zero.
  - Lines may use a fitted range if it is stated and justified.
  - Neither "every line from zero" nor "lines never need zero" is right.
  - Dual axes let the designer choose where lines cross.
  - The start year is a claim: state the time window.
- **Projecting.** Choose the distortion the task can live with, and say so.
- **Recording (data feminism):**
  - Consider context: ask what each number really counts.
  - Examine power: who collected it, for whom, who is missing.
  - Make labour visible: credit the data's producers.
- **Privacy.** Aggregated is not the same as private. Ask whether anyone could be identified or harmed.
- **Missing datasets.** Some data are absent for reasons: no incentive, hard to count, cost, or someone benefits.
- **Self-audit questions:**
  - Which measure did you choose, and what would the other one say?
  - Does the title claim more than the chart shows?
  - Where does the axis start, which years did you pick, and why?
  - What does your projection or choice of regions hide?
  - Who collected the data, for whom, and who is missing?
  - Could publishing harm anyone in the data?

---

## 3. Consolidated rule set (D1–D89)

Each rule is a testable requirement, tagged with its source lecture(s).

### 3.1 Marks and channels; expressiveness and effectiveness

- **D1** Every data-carrying channel in every view is documented with its attribute, its type (N/O/Q/T) and its cardinality. *[L2A, L2B, L3A]*
- **D2** Expressiveness: an ordered or quantitative attribute is never encoded on hue or shape alone, and a nominal attribute is never encoded on luminance, saturation, size or length. *[L2B, L3A, L4A, L9B]*
- **D3** Effectiveness: the attribute the view's primary task targets is on position on a common scale. Where geometry has already used position (choropleth), the view is paired with a position-based view of the same attribute. *[L2B, L4A, L9B, L11B]*
- **D4** A channel's distinct values do not exceed its usable steps: hue ≤ about 6–12 categorical colours (including background and highlight), line width ≤ 4, shape ≤ 5, ordered colour classes few (3–4 for small separated regions). Otherwise move the attribute to position, or group or label directly. *[L2B, L9B, L11B]*
- **D5** Bar or length encodings are used only for ratio attributes with a true zero. Interval attributes (years, °C, indices with an arbitrary zero) use position marks, such as dots or lines. *[L2B, L12A]*
- **D6** Size encodes a quantity by area, not radius. Area encodings are not used where precise comparison is the task, because area is underestimated. *[L3A, L9A, L9B]*
- **D7** No angle or pie encodings for comparisons where a bar would do. *[L2B, L9A]*
- **D8** No unjustified 3D or depth encoding. *[L11B]*
- **D9** Two attributes on the same mark use a separable pair (position + hue is best). Never put one attribute on saturation and another on luminance or transparency of the same mark. *[L9A, L9B]*
- **D10** If a view must print its values as text to be readable, its encoding is reworked. Labels and annotations supplement the encoding; they do not replace it. *[L2B]*
- **D11** Row order is deliberate. Sort by value when rank matters, and use a neutral order (alphabetical or geographic) otherwise. Never use an arbitrary order that implies meaning. *[L2B, L4A]*

### 3.2 Data and task abstraction (what–why–how)

- **D12** Each view states its task pair (Amar action + target) in the design docs, and its idiom is one that makes that task easy. *[L4A, L4B, L8B]*
- **D13** Attribute types follow the question, not the storage type. Numeric codes are nominal, and years are temporal or ordinal as the task needs. *[L2A, L2B]*
- **D14** The key of every row is explicit (region + year for panel data). Joins between geometry and tables are checked for key mismatches, which would leave blank regions. *[L2A, L9B]*
- **D15** A view built to find an extremum shows sorted, aligned position. One built to find anomalies shows the surrounding pattern. One built to filter shows the threshold. *[L4A]*
- **D16** The audience is defined as a nameable role, with its domain knowledge, chart literacy and purpose (decide vs make sense). *[L8B]*

### 3.3 Chart type per data type and task

- **D17** Use a line chart only when x is ordered (time). Lines between observations must not imply data that doesn't exist: use straight segments, and leave gaps where values are missing. *[L4B, L5B]*
- **D18** A distribution task uses a histogram or density with a deliberately chosen bin width, checked at a second width. Tool defaults are not trusted. *[L5A]*
- **D19** Use stacked bars only when totals are the task. Normalized stacks only when proportions are the task, and they say that totals are hidden. *[L3A, L4B]*
- **D20** Use a map only when "where" is part of the question. Otherwise the same data is offered as a ranked bar chart or table. *[L9B]*
- **D21** A single winner is never the only answer shown. Show the whole ranking, or a second attribute (time or place). *[L5A]*

### 3.4 Tables, and when a table beats a chart

- **D22** When the answer is a single value, a name, or a few values to look up, give a number or a short table rather than a chart. A chart is used when many values are compared at once, when the relationship matters more than exact values, or when the shape is unknown. *[L5A]*
- **D23** A small cross-tab is acceptable evidence when it exposes a pattern that a single answer hides. *[L5A]*
- **Not covered:** table typography, alignment and number-column conventions.

### 3.5 Colour

- **D24** Categorical data uses distinct, equal-emphasis hues from a research-based palette. Ordered data uses a luminance-ordered sequential ramp (darker = more). A diverging scheme is used only when there is a meaningful midpoint, which is neutral. Cyclic data uses a cyclic map. *[L9B, L3A]*
- **D25** No rainbow colour maps for ordered data. *[L9B]*
- **D26** No palette is hand-built. Palettes come from ColorBrewer, viridis-class, HCL or Vega schemes, or are validated against one. *[L9B]*
- **D27** No information is carried by hue alone. A redundant luminance difference, shape, label or pattern must exist. *[L9B]*
- **D28** Every palette passes deuteranope, protanope and tritanope simulation, and red/green diverging pairs are avoided (blue/orange is preferred). *[L9B]*
- **D29** Text, thin lines and small marks have clear luminance contrast with their background. *[L9B]*
- **D30** Saturation is matched to area: muted fills for large regions, saturated fills for small marks. *[L9B]*
- **D31** One colour means one thing across every view, including the highlight or accent colour. Grey is the default and a single highlight colour marks the finding or selection. *[L11B, L6B]*
- **D32** Colour meaning follows convention for the audience (darker = more; red is not used for "good" without reason). Cultural meanings are checked. *[L11B, N23]*

### 3.6 Perception

- **D33** A highlight, selection or alert pops out on a single channel. It never relies on a conjunction of channels. *[L9A]*
- **D34** Values to be compared share an aligned baseline wherever possible. Stacked or unaligned comparisons are avoided for the primary task. *[L3A, L9A]*
- **D35** Small differences between large values get a visual reference: a baseline, gridlines, a reference line (such as the national value) or a frame. *[L9A]*
- **D36** Related marks are grouped by proximity, enclosure or connection. Labels sit next to, or are connected to, the mark they name. *[L9A]*
- **D37** Where marks can be labelled directly (line ends, selected items), they are, instead of relying on a separate legend. *[L9A, L11B]*
- **D38** Changes between states, such as a year step or a dataset switch, are made visible: what changed is highlighted, or shown side by side. They are never left to the user's memory across a redraw. *[L9A, L6B]*

### 3.7 Axes, scales, baselines

- **D39** Bars and any length encoding start at zero. *[L2B, L12A]*
- **D40** A line chart may use a fitted y-range, but only when the range is visible and the chart says why. A truncated range is never used for bars. *[L12A]*
- **D41** No dual y-axes. Series with different units are indexed to a stated base or shown in aligned panels. *[L11B, L12A]*
- **D42** The time window is a claim: it is stated (subtitle or label), and the default start year is justified rather than chosen for effect. *[L12A]*
- **D43** Small multiples declare whether their axes are shared (to compare magnitude) or independent (to compare shape), and this is labelled. *[L6B]*
- **D44** Axis direction and format are consistent across views (time runs left to right everywhere; same year format). *[L11B, N23]*
- **D45** A histogram or axis that clips data says what lies outside it. *[L3B]*
- **Not covered:** log scales (they appear only as a wrong answer in an L3B quiz), and aspect ratio or banking.

### 3.8 Labelling, titles, annotations, legends

- **D46** Every view has a title, a subtitle stating the measure (what, unit, denominator), and a caption or note giving evidence, context and n where items are omitted. *[L11A, L12A]*
- **D47** Story and explanatory views use finding titles. Exploratory dashboard views use topic titles plus an inspection question that orients the user. *[L11A, L11B]*
- **D48** A title never claims more than the view shows. *[L12A]*
- **D49** Annotations sit at the mark they describe, and give a value or context there. *[L11A]*
- **D50** Prefer direct labels. When a legend is needed, put it next to the data it explains. *[L9A, L11B]*
- **D51** Labels carry no more precision than needed, with no redundant trailing zeros. *[L11B (Few's pitfall), N23]*

### 3.9 Data-ink, chartjunk, clutter

- **D52** Non-data ink is removed or lightened: borders, background fills, heavy gridlines and decoration. Light gridlines stay where they help reading. *[L11B]*
- **D53** No redundant data ink: no dots on dense lines, and no legend that duplicates axis labels. *[L11B]*
- **D54** Decoration, if any, is made of the data itself. No emoji or icons that carry no data. *[L11B, N23]*

### 3.10 Small multiples, faceting, juxtaposition and superposition

- **D55** Multiple views are added only for diversity, complementarity or decomposition. Each view shows something the others don't. *[L6B, L11B]*
- **D56** Keep the number of simultaneously visible views small (fewer than five as a working ceiling). *[L6B, L7A]*
- **D57** The same attribute uses the same scale, order, format, name and colours in every view. Any deliberate break is labelled. *[L6B, L11B]*
- **D58** Superimposed lines are limited to a few dozen at most. Selected lines are foregrounded and the rest de-emphasized. *[L6B]*
- **D59** For comparisons across many states, such as many years with changes everywhere, a small-multiple or side-by-side view is offered. Animation is not the only means. *[L6B, L8A, L11B]*
- **D60** Tiny groups omitted from a view are named, with their counts. *[L6B]*

### 3.11 Interaction

- **D61** Every interaction is documented as action (direct or indirect) → selection type → reaction → spread, and each serves a named task. Interactions that serve no task are removed. *[L7A, L8A, L8B]*
- **D62** The empty-selection state is designed: what each view shows before any selection. It never makes everything look selected. *[L7A, L7B]*
- **D63** The selection semantics are explicit and consistent across views (replace vs add vs toggle vs clear), and there is a one-step clear. *[L7A]*
- **D64** Highlighting preserves existing colour coding (outline, stroke width, opacity) unless colour is free. The selected mark is drawn on top. *[L7A]*
- **D65** Highlight when the selection must be seen in context, and filter when a linked view should summarise only the selection. The choice is deliberate per link. *[L7A, L7B, L6B]*
- **D66** Linked views propagate selection in both directions where feasible. *[L6B]*
- **D67** Hover-based linked highlighting uses nearest-mark targeting, so the pointer doesn't need to hit tiny marks exactly. *[L7B]*
- **D68** Interactions are discoverable: an explicit label, hint, cursor change or visible control. A brush or click target with no cue fails. *[L8A, L11A]*
- **D69** Feedback timing: hover and drag feedback within about 0.1 s, a linked update after a click within about 1 s, and a progress indicator for anything longer (about 10 s). *[L8A]*
- **D70** The default view makes its point with no interaction. Depth sits behind interaction. *[L11A]*
- **D71** Viewpoint navigation offers a constrained option, such as zoom-to-region or reset extent, alongside free pan and zoom. *[L8A]*
- **D72** Animated transitions keep each mark's identity, and they are used to help users track change between two states. Motion is not used as a highlight in a single view. *[L7A, L8A, N8]*
- **D73** Hover-only features have a tap or click equivalent, because hover fails on touchscreens. *[L7A]*
- **D74** Filters show their active state, so that what is hidden is not out of mind. *[L8A]*
- **Not covered:** "overview first, zoom and filter, details on demand" by name, semantic zoom, and focus+context. Details on demand appears only as a reaction type.

### 3.12 Maps and geospatial

- **D75** A choropleth shows a normalized value (rate, share, per capita, per area). Raw counts are never shown as polygon fill. If the map resembles population, check it. *[L9B, L12A]*
- **D76** A choropleth uses a sequential, segmented (classed) colour map and one variable at a time. *[L9B]*
- **D77** Area bias is mitigated: large regions get muted colours, and a non-area view (ranked bars, symbols or cartogram) sits alongside. *[L9B]*
- **D78** Counts are mapped as proportional symbols or dot density, accepting overlap. Symbol area is what encodes the value. *[L9B]*
- **D79** The projection's distortion is acceptable for the task and is stated where it matters. *[L9B, L12A]*
- **D80** Changes to classes, or to the colour map, are treated as changes to the story. The classing is fixed and disclosed. *[L9B]*
- **Not covered:** specific classification methods and class counts.

### 3.13 Time series

Rules D17, D40, D42, D44, D58 and D59 apply. In addition:

- **D81** An irregularly sampled series is drawn on true time spacing, with an observation marker on every sampled point. *[L2B (interval data on position), L4B, L5A (n behind aggregates)]*

### 3.14 Uncertainty and missing data

- **D82** Missing, placeholder and impossible values are distinguished from real values. A missing value is never drawn as zero. Phantom zeros are flagged. *[L3B, L5B]*
- **D83** Missingness is reported per view: how much, where and why. "Not recorded" is kept as an explicit category where relevant. No unsupported "missing at random" claim is made. *[L3B, L5B]*
- **D84** Aggregates show their n. An aggregate based on a small group is flagged. Comparisons use shares, not counts. *[L5A, L5B]*
- **D85** Coverage limits are visible on the view: which regions or years have data. *[L3B, L4A]*
- **Not covered:** uncertainty visualization (intervals, error bars, error ensembles).

### 3.15 Deception and ethics

- **D86** Where another measure would reverse the message (count vs rate, nominal vs real money, absolute vs share), the alternative is shown or named. *[L12A, N23]*
- **D87** Data provenance is shown: the producer, what each number really counts, and credit for the people who collected it. *[L3B, L12A]*
- **D88** Before publishing fine-grained data, check whether anyone in it could be identified or harmed. *[L12A]*

### 3.16 Accessibility

Rules D27, D28 and D29 apply. In addition:

- **D89** Each view has a text equivalent that would make sense without the chart, at the level of the finding, not only its encoding. *[L11A (FYI)]*
- **Not covered:** keyboard operation, screen-reader semantics and motion sensitivity.
