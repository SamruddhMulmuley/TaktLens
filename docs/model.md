# Capacity model and design decisions

TaktLens uses a **deterministic, steady-state capacity model** for one product flowing through sequential stations during one shift. It estimates what the line _can_ make. It does not forecast what a real shift _will_ make.

## Formulas

All durations are converted to seconds internally.

| #   | Quantity                | Formula                                                 | Notes                                                         |
| --- | ----------------------- | ------------------------------------------------------- | ------------------------------------------------------------- |
| 1   | Net production time     | shift − scheduled breaks − other planned non-production | Each planned loss is deducted once                            |
| 2   | Takt time               | net seconds ÷ demand                                    | Unavailable when demand = 0; capacity is still calculated     |
| 3   | Effective station cycle | single-resource cycle ÷ parallel resources              | Default is 1 resource                                         |
| 3   | Station capacity        | net seconds ÷ single-resource cycle × resources         | Kept unrounded for comparison; rounded **down** for reporting |
| 4   | Line capacity           | min(station capacities)                                 | In a sequential line, the slowest station sets the pace       |
| 5   | Demand gap              | line capacity (whole units) − demand                    | Negative = shortfall, positive = spare capacity               |

### Worked example (seeded demo)

- Shift 480 min − breaks 30 min − other planned 30 min = **420 min = 25,200 s**
- Takt = 25,200 s ÷ 360 units = **70 s/unit**
- Assembly = 25,200 s ÷ 84 s = **300 units**. This is the minimum, so it is the constraint.
- Gap = 300 − 360 = **−60** (shortfall)

## Time study → standard time

Each station can carry a stopwatch study: one reading per observed cycle, in seconds.

| Quantity                                     | Formula                                                  | Demo (Assembly)             |
| -------------------------------------------- | -------------------------------------------------------- | --------------------------- |
| Mean observed time                           | Σ used readings ÷ n                                      | 750 ÷ 10 = 75 s             |
| Normal time (NT)                             | mean × performance rating                                | 75 × 100% = 75 s            |
| Standard time (ST), allowance on normal time | NT × (1 + A)                                             | 75 × 1.12 = 84 s            |
| Standard time, allowance as share of shift   | NT ÷ (1 − A)                                             | —                           |
| Readings needed                              | n′ = (t · s ÷ (e · x̄))², t with n − 1 degrees of freedom | (2.262 × 1.155 ÷ 3.75)² → 1 |

- **Abnormal readings** are flagged when they fall outside Tukey fences (Q1 − 1.5·IQR, Q3 + 1.5·IQR), computed over all readings, once there are at least four. Flags are advice, not automatic: the analyst decides whether a cycle had a foreign element (exclude it) or is normal variation (keep it). In the demo, Assembly's 92 s cycle, where the operator dropped a fastener, is flagged and excluded. Including it raises the standard time to 85.7 s and cuts line capacity to 294.
- **Sample size** uses Student's t rather than z, because studies are usually small. Beyond 30 degrees of freedom it falls back to z. Since t depends on n, n′ is an estimate to re-check as readings are added. The demo's Pack study has only 5 noisy readings and needs about 29.
- **Standard time is applied explicitly.** The study never overwrites a cycle time silently. The analyst clicks _Use … s as cycle time_, rounded to 0.1 s, after seeing the effect on line capacity. Line Setup shows whether each cycle time matches its study.
- **Allowances and planned losses.** The PF&D allowance covers personal needs, fatigue and unavoidable delays inside the cycle. Don't also deduct those delays as planned non-production time.
- Time studies are kept through CSV imports (matched by station ID) and scenario snapshots. They are left out of share links to keep links short.

## Line balancing

A station's job can be broken into **work elements**: a time, a type (value-added, necessary non-value-added, waste), the elements that must be finished first, and the station it's assigned to. The balance is measured against takt by default, or against a custom cycle-time limit.

| Quantity                     | Formula                                   | Demo: current → proposed |
| ---------------------------- | ----------------------------------------- | ------------------------ |
| Total work content           | Σ element times                           | 336 s                    |
| Theoretical minimum stations | ⌈Σt ÷ takt⌉                               | ⌈336 ÷ 70⌉ = 5           |
| Balance efficiency           | Σt ÷ (stations × slowest station)         | 80% → 96%                |
| Balance delay                | 1 − efficiency                            | 20% → 4%                 |
| Smoothness index             | √Σ(slowest station − station time)²       | 43.8 → 9.1               |
| Positional weight (RPW)      | element time + time of all its successors | E1: 296 s                |

- **Ranked positional weight** (Helgeson & Birnie) sorts elements by positional weight. It then fills one station at a time with the highest-ranked element whose predecessors are already placed and that still fits under the limit. Ties go to the longer element, then to list order. It is a heuristic: fast and explainable, but not guaranteed optimal.
- **Applying a balance** keeps the line's stations in order, with their names, IDs, resources and time studies. Each station's cycle time becomes its new work content, rounded to 0.1 s. Extra stations are added as needed, and stations left empty are removed. The confirm dialog lists every change and the capacity effect.
- **Element times are single-operator times.** Stations with parallel resources keep their resources, so capacity still divides cycle time by resources.
- **Cycle time and work content can disagree.** For example, an element time is edited, or a cycle time comes from a time study. The view flags the gap, and _Use work content as cycle times_ resolves it. Capacity Analysis always uses the cycle times.
- **Moving one element** (dragging a Yamazumi block) is refused if it would put work before one of its predecessors, or strand a successor at an earlier station. A station whose cycle time equalled its work content before the move is updated to its new work content, so capacity responds at once; cycle times that came from elsewhere (e.g. a time study) are left alone, and the mismatch banner reports the difference.
- An element longer than the limit can't be balanced. The message says to split it or add a parallel resource.
- Work elements are kept in scenario snapshots. Like time studies, they are left out of share links.

## Targets: what it would take

| Quantity                               | Formula                                               | Demo (baseline)               |
| -------------------------------------- | ----------------------------------------------------- | ----------------------------- |
| Target cycle per station               | takt × resources                                      | 70 s                          |
| Reduction needed                       | max(0, cycle − target)                                | Assembly 14 s, Inspection 2 s |
| Parallel resources needed              | ⌈cycle ÷ takt⌉                                        | Assembly 2                    |
| Extra minutes at the constraint's pace | (demand × slowest effective cycle − net seconds) ÷ 60 | 84 min                        |

The reductions are listed together because fixing only the worst station moves the constraint to the next one. In the demo, cutting Assembly alone leaves the line 10 units short because Inspection becomes the constraint.

## Improvement path

The path is a list of complete line states: the baseline, then each chosen scenario in order. Steps are never added together. Each step's change compares it with the step before. A scenario should therefore include the earlier changes it builds on, the way Scenario B includes Scenario A's fixture.

## Simulation

The capacity figures above are deterministic. The Simulation tab asks what happens when cycle times vary.

- **Line model.** A serial line with a buffer of B places between each pair of stations. The first station never waits for material and the last is never blocked. A finished part stays at its station, blocking it, until there is room downstream.
- **Recursion.** For part n at station i: start = max(departure from station i−1, departure of part n−1 from station i); completion = start + cycle; departure = max(completion, departure of part n−B−1 from station i+1).
- **Cycle times** are lognormal with mean = cycle time ÷ parallel resources and coefficient of variation CV. A station's CV comes from its time study while its cycle time still matches the study's standard time; otherwise a default applies (10% unless changed), and any station can be overridden.
- **Steady state.** Each run warms the line up before measuring one shift of net production time, so the shift starts with work in progress. 500 runs are drawn from a seeded generator, so results repeat exactly until you ask for new random shifts.
- **Breakdowns.** A station with MTBF and MTTR fails after an exponential amount of running time (mean MTBF) and is repaired in an exponential time (mean MTTR). Failures happen only while it is working, so a blocked or starved station doesn't wear. Its inherent availability is MTBF ÷ (MTBF + MTTR).
- **Scrap.** Each part a station finishes is scrapped with the station's scrap rate. A scrapped part leaves the line at once, so it never needs room downstream.
- **Random streams.** Cycle times, breakdowns and scrap each draw from their own seeded stream. Adding a loss therefore leaves the cycle times unchanged, and runs with and without it compare like for like.
- **Outputs.** Good units per shift (mean, P10–P90, histogram), the share of shifts that meet demand, average output for buffer sizes 0–8, and each station's time split into working, down (under repair), blocked (buffer full) and starved (no parts).

## OEE

OEE is predicted from the inputs rather than measured. The losses are added one at a time on the same random shifts:

| Step                                                   | Output per shift | Factor                |
| ------------------------------------------------------ | ---------------- | --------------------- |
| Ideal: slowest station's rate over net production time | I                |                       |
| + breakdowns                                           | X₁               | Availability = X₁ ÷ I |
| + cycle-time variation, with blocking and starvation   | X₂               | Performance = X₂ ÷ X₁ |
| + scrap                                                | G (good units)   | Quality = G ÷ X₂      |

OEE = A × P × Q = G ÷ I. Because each factor is measured against the step before it, the three multiply to OEE exactly. Planned stops (breaks, changeovers) are outside net production time, so they are not counted as availability losses here. The ideal capacity needed to meet demand at this OEE is demand ÷ OEE.

## Cost and payback

- Sellable units = min(capacity, demand); units gained = sellable(scenario) − sellable(baseline).
- Annual value = units gained × margin per unit × shifts per year.
- Net annual benefit = annual value − added cost per shift × shifts per year.
- Payback (months) = one-time cost ÷ net annual benefit × 12. With no net benefit it never pays back.

## Assumptions

- One product moves through the stations in a fixed sequence.
- Capacity figures assume steady flow: always enough upstream material, and no blocking, starvation, or buffer effects. The Simulation tab relaxes this.
- Capacity figures use representative, deterministic cycle times. The simulation and OEE add variation, breakdowns and scrap; neither models rework.
- Breakdown and scrap data belong to a station, not to its work elements. When a rebalance moves work, the station keeps its own failure and scrap rates.
- Every station works the same net production time.
- Unplanned downtime and speed losses are not modeled, so real output will usually be lower.
- Parallel resources are identical and can genuinely run at the same time. The work content, staffing and material have to support them.

## Design decisions

**Ties are detected on unrounded rates.** Suppose one station makes 360.0 units/shift and another 360.5. Both display as 360, but only the first is the constraint. Comparing rounded values would report a false tie. A tiny relative tolerance (1e-9) absorbs floating-point noise, so 25,200 ÷ 70 still ties exactly with itself.

**Capacity is rounded down, never to nearest.** A line that can make 310.7 units cannot ship 311.

**Planned losses are applied once.** If cycle times already include a setup or downtime allowance, the user ticks a box. The app then warns if planned non-production time is also deducted, because that would double-count the loss.

**Scenarios freeze a baseline snapshot.** A scenario stores a deep copy of the line it started from. Editing the live line later does not silently change an old comparison. The app flags the drift instead.

**A CSV with any invalid row is rejected as a whole.** In a sequential line, importing four of five stations would quietly produce a wrong bottleneck. Every error is listed with its line number and a fix, and nothing changes until the file is clean. Before applying, the app shows how many stations will be added, updated, and removed.

**The engine has no UI dependencies.** `src/engine/` is pure TypeScript and is unit-tested on its own. The React layer only renders what the engine returns, including the plain-language summaries and formula traces.

## Out of scope for this model

Mixed-product sequencing and rework loops. See [ROADMAP.md](ROADMAP.md).
