# Case study: closing a 60-unit gap on a valve housing line

> **All data is synthetic.** The line, the readings and the work elements are invented for the demo, but realistic enough to show how a capacity decision gets made. Every number below can be reproduced in the [live demo](https://samruddhmulmuley.github.io/TaktLens/) (click _Reset to demo_ first).

## The situation

Line 2 assembles valve housings in five stations: Prep, Load, Assembly, Inspection and Pack. The customer needs **360 units per shift**, and the line makes about 300. The supervisor's question is the usual one: _where do we spend money to close the gap, and will it actually close?_

| Shift                             | Value                              |
| --------------------------------- | ---------------------------------- |
| Shift length                      | 480 min                            |
| Breaks                            | 30 min                             |
| Other planned non-production time | 30 min (start-of-shift changeover) |
| **Net production time**           | **420 min = 25,200 s**             |
| Demand                            | 360 units                          |
| **Takt time**                     | 25,200 ÷ 360 = **70 s/unit**       |

## 1. Measure: standard times from a time study

Cycle times come from stopwatch studies, not from guesses. Each study applies a performance rating and a PF&D allowance.

- **Assembly.** The study has 11 readings. Reading 7 (92 s) falls outside the Tukey fences (72.3–78.3 s), and the analyst's note says the operator dropped a fastener and re-picked it. That is a foreign element, so it is excluded. The other 10 readings give a mean of 75 s. At a 100% rating and a 12% allowance, the standard time is **84 s**.
- **Why the exclusion matters.** If the 92 s reading is kept, standard time becomes 85.7 s and line capacity drops from 300 to **294**. One bad cycle would understate the line by 6 units per shift.
- **Inspection.** The mean is 64 s with a 12.5% allowance, so standard time is **72 s**.
- **Pack.** There are only 5 noisy readings (44–57 s). The sample-size check says about **29** are needed for ±5% at 95% confidence. Pack has plenty of slack (60 s vs 70 s takt), so the decision doesn't hinge on it, but the study is flagged to finish.

## 2. Analyze: find the constraint

| Station      | Cycle time | Load vs takt | Capacity / shift |
| ------------ | ---------- | ------------ | ---------------- |
| Prep         | 55 s       | 79%          | 458              |
| Load         | 65 s       | 93%          | 387              |
| **Assembly** | **84 s**   | **120%**     | **300** ◆        |
| Inspection   | 72 s       | 103%         | 350              |
| Pack         | 60 s       | 86%          | 420              |

Line capacity is the slowest station's capacity: **Assembly limits the line to 300 units, 60 short.** Assembly isn't the only station above takt, though. **Inspection is at 103%.** That second number is the one that gets missed when people look only at the bottleneck.

## 3. Improve: compare the options

Each option is saved as a scenario against a frozen copy of the baseline, so they're compared on the same footing.

| Option                      | Change                                                 | Result        | Constraint                              |
| --------------------------- | ------------------------------------------------------ | ------------- | --------------------------------------- |
| Overtime                    | Run longer at today's rates                            | 360           | Assembly (needs **84 extra min/shift**) |
| Time recovery (SMED)        | Changeover 30 → 15 min                                 | 310 (+10)     | Assembly: stayed                        |
| **A. Assembly fixture**     | Quick-clamp fixture + pre-kitted fasteners: 84 → 70 s  | 350 (+50)     | **Moved to Inspection**, 10 short       |
| **B. A + inspection gauge** | Go/no-go gauge: Inspection 72 → 70 s                   | **360** (+60) | Shared by Assembly and Inspection       |
| Parallel resource           | A second Assembly operator/fixture                     | 360 (+60)\*   | Inspection (72 s) still above takt      |
| **C. Rebalance the work**   | Move work elements between stations (no new equipment) | **360** (+60) | Assembly and Inspection at 70 s         |

\* With two Assembly resources, Inspection becomes the limit at 350; it still needs the gauge.

**The key lesson is in Scenario A.** The fixture alone buys 50 units, not 60. Fixing the bottleneck exposes the next one, and Inspection was always going to be next. A project justified on "60 more units" would have delivered 50.

## 4. The option without capital: line balancing

The five stations carry 336 s of work. The theoretical minimum is ⌈336 ÷ 70⌉ = **5 stations**, which is exactly what the line has. So the problem isn't too little capacity. **The work is unevenly spread:**

- Balance efficiency is 336 ÷ (5 × 84) = **80%**; balance delay is 20%.
- The smoothness index is **43.8**, driven by Assembly at 84 s next to Prep at 55 s.

Splitting each station into its 18 work elements, with precedence constraints, lets the ranked-positional-weight heuristic propose a new assignment:

| Station    | Current | Proposed |
| ---------- | ------- | -------- |
| Prep       | 55 s    | 67 s     |
| Load       | 65 s    | 67 s     |
| Assembly   | 84 s    | 70 s     |
| Inspection | 72 s    | 70 s     |
| Pack       | 60 s    | 62 s     |

For example, the O-ring pre-fit moves from Assembly to Load, and printing the label moves from Pack to Inspection. Every move respects precedence. Efficiency rises to **96%**, smoothness index falls to **9.1**, and the line reaches **360** with the same five stations and no new equipment.

The Yamazumi chart also shows **61 s of non-value-added work (18%)**: walking housings to the load cell, waiting for the clamp, searching for cover fasteners, and moving finished units to the pallet. Without that waste the line would have 275 s of work, and the theoretical minimum drops to **4 stations**.

## 5. Check the plan against variation

B and C both reach 360 on paper by running two stations at exactly takt. Real cycles vary. The Simulation tab runs 500 shifts with 10% variation (time-study spread where it still applies) and 2 buffer places between stations. This first table uses variation alone:

| Option                         | On paper | Simulated average | Most shifts (P10–P90) | Shifts meeting 360 |
| ------------------------------ | -------- | ----------------- | --------------------- | ------------------ |
| B. Fixture + gauge             | 360      | 358               | 356–360               | **18%**            |
| C. Rebalance                   | 360      | 358               | 356–360               | **18%**            |
| C with no buffers              | 360      | 335               | 333–337               | 0%                 |
| Balance to 65 s, sixth station | 387      | 386               | 383–388               | **100%**           |

A line at exactly takt misses demand on most shifts, and without buffers it loses about 25 units a shift to blocking. Buffers recover most of that, but no buffer can lift output above the slowest station.

## 6. Add breakdowns and scrap: OEE

Machines also stop and parts get scrapped. The maintenance log and the leak-test records give each station a mean time between failures (MTBF), a mean time to repair (MTTR) and a scrap rate:

| Station    | MTBF    | MTTR   | Scrap | Availability |
| ---------- | ------- | ------ | ----- | ------------ |
| Load       | 600 min | 6 min  | 0%    | 99.0%        |
| Assembly   | 120 min | 15 min | 1.5%  | **88.9%**    |
| Inspection | 240 min | 10 min | 1%    | 96.0%        |
| Pack       | 240 min | 5 min  | 0%    | 98.0%        |

The OEE tab adds the losses one at a time. Today's line has an ideal output of 300 units per shift; breakdowns cost 42, variation less than 1, and scrap 6, leaving **251 good units: an OEE of 84%**. The biggest loss by far is the clamp jamming on the Assembly fixture, the station that is also the constraint.

That changes the target. **At 84% OEE, making 360 good units needs an ideal capacity of about 430**, not 360:

| Option                                  | Ideal | Good units (avg) | OEE | Shifts meeting 360 |
| --------------------------------------- | ----- | ---------------- | --- | ------------------ |
| Today                                   | 300   | 251              | 84% | 0%                 |
| C. Rebalance                            | 360   | 298              | 83% | 0%                 |
| C + Assembly maintenance (MTBF 480 min) | 360   | 324              | 90% | 0%                 |
| Balance to 65 s, sixth station          | 387   | 335              | 86% | 17%                |
| Balance to 65 s + Assembly maintenance  | 387   | 357              | 92% | 57%                |

Preventive maintenance on the Assembly fixture (failures every 8 hours instead of every 2) is worth about 24 good units a shift on its own. Rebalancing and maintenance together still fall short. Meeting 360 reliably needs both, plus capacity above takt.

## 7. What each option is worth

At an assumed $6 margin per extra unit and 480 shifts a year:

| Option             | One-time cost | Units gained | Net benefit per year | Payback    |
| ------------------ | ------------- | ------------ | -------------------- | ---------- |
| C. Rebalance       | $2,000        | +60          | $172,800             | **4 days** |
| Time recovery      | $3,000        | +10          | $28,800              | 1.3 months |
| A. Fixture         | $40,000       | +50          | $144,000             | 3.3 months |
| B. Fixture + gauge | $55,000       | +60          | $172,800             | 3.8 months |

The costs are illustrative. The ranking is the point: the rebalance earns the same as B for a fraction of the cost.

## 8. Recommendation

1. **Rebalance first (Scenario C).** It needs no capital, only retraining and moving a few tasks between stations, and it reaches demand on paper. It also removes the trap in Scenario A, because the 2 s that Inspection was over takt are fixed in the same move.
2. **Don't run at exactly takt for long.** Both B and C leave the line at 360 with **zero headroom**, and the simulation shows what that means: demand is met on fewer than 1 in 5 shifts. Two ways to buy headroom:
   - Use the fixture (A) and the gauge on top of the rebalance, so the 70 s stations drop below takt.
   - Balance to a tighter limit. At 65 s, the heuristic needs a sixth station (one more operator) and gives **387 units** of capacity, about 7.5% headroom. With variation alone, the simulation meets demand on every shift; with today's breakdowns, on only 17%.
3. **Fix the Assembly fixture's reliability.** Breakdowns at the constraint are the line's biggest loss (42 units a shift). Preventive maintenance that stretches MTBF from 2 to 8 hours lifts OEE from 84% to 92%.
4. **Attack the 61 s of waste** before buying anything. It is the cheapest capacity on the line.
5. **Finish the Pack study** (29 readings) before Pack takes on more work in any rebalance.

## Limits of the model

The capacity analysis is steady-state and deterministic. The simulation and OEE add cycle-time variation, buffers, breakdowns and scrap, but not rework. The 10% default variation is an assumption where no time study applies, and the breakdown and scrap figures are illustrative. Ranked positional weight is a heuristic: fast and explainable, but not guaranteed optimal. The full set of assumptions is in [model.md](model.md).

## About the tool

TaktLens is a client-side React + TypeScript app built to make this kind of analysis fast and explainable. Every number has a _Show calculation_ trace. The engine is pure TypeScript with 120 unit tests, and 44 Playwright tests drive the real UI through the flows above, on a laptop and a phone screen. See the [README](../README.md) for how it's built.
