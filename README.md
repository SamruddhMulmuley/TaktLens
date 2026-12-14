# TaktLens

[![CI](https://github.com/SamruddhMulmuley/TaktLens/actions/workflows/ci.yml/badge.svg)](https://github.com/SamruddhMulmuley/TaktLens/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/demo-live-257de0)](https://samruddhmulmuley.github.io/TaktLens/)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

**A line capacity and bottleneck planner for manufacturing.** Find the station that limits output, measure the gap to demand, and test improvements. When you fix the bottleneck, the whole line is recalculated, so you can see where the constraint moves next.

**[▶ Try the live demo](https://samruddhmulmuley.github.io/TaktLens/)**. It runs entirely in your browser and needs no sign-up.

![Dragging the Assembly bar down to takt: the constraint jumps to Inspection (350 units, 10 short); dragging Inspection to takt meets demand at 360.](docs/images/hero.gif)

_Fix the bottleneck and watch it move: Assembly 84 → 70 s exposes Inspection, and fixing both meets demand._ Read the **[case study](docs/case-study.md)** for the full walkthrough.

## The problem

A production supervisor has to make **360 units per shift**, but the line falls short. Which station is the constraint? How big is the gap? If we speed up that station, does the line meet demand, or does the bottleneck just move somewhere else?

TaktLens answers this with takt time, station capacity, and bottleneck analysis. Every result shows the formula behind it.

## Demo in 60 seconds

The seeded line is a 480-min shift with 60 min of planned non-production time and a demand of 360 units. That gives a **takt of 70 s**.

| Station    | Prep | Load | Assembly | Inspection | Pack |
| ---------- | ---- | ---- | -------- | ---------- | ---- |
| Cycle time | 55 s | 65 s | **84 s** | 72 s       | 60 s |

| Step          | Change                                                       | Result                                                              |
| ------------- | ------------------------------------------------------------ | ------------------------------------------------------------------- |
| Baseline      | —                                                            | **Assembly** limits the line to **300** units: **60 short**         |
| Scenario A    | Assembly 84 → 70 s                                           | Constraint **moves to Inspection**: 350 units (+50), still 10 short |
| Scenario B    | A + Inspection 72 → 70 s                                     | Assembly and Inspection **tie** at 360: **meets demand**            |
| Time recovery | Planned downtime 30 → 15 min (changeover reduction, or SMED) | Assembly stays the constraint: 310 units                            |

The lesson of Scenario A is the point of the tool: **improving the bottleneck exposes the next one.**

There is also a route with no new equipment. The line has 336 s of work, which needs at least ⌈336 ÷ 70⌉ = 5 stations, and it already has 5. The work is just badly distributed: balance efficiency is 80%. **Line Balancing** moves work elements between stations without breaking any precedence constraint. Its proposal (67 / 67 / 70 / 70 / 62 s) is 96% efficient and meets the 360 demand.

## Screenshots

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/capacity-analysis-dark.png">
  <img alt="Capacity Analysis: Assembly limits the line to 300 units against a demand of 360; station-load chart against a 70 s takt line." src="docs/images/capacity-analysis.png">
</picture>

| Time study → standard time                                                                                                                          | Line balancing with Yamazumi charts                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Time study for Assembly: 10 readings, mean 75 s, standard time 84 s, one abnormal 92 s reading flagged and excluded.](docs/images/time-study.png) | ![Line balancing: current balance 80% efficient; ranked positional weight proposes 67/67/70/70/62 s, 96% efficient, 360 units.](docs/images/line-balancing.png) |

![Improvement path waterfall: 300 → 350 → 360 units, with the constraint moving from Assembly to Inspection and then shared.](docs/images/improvement-path.png)

![OEE of the demo line: 84%. Of 300 ideal units per shift, breakdowns cost 42, variation 1 and scrap 6, leaving 251 good units; Assembly has the most downtime.](docs/images/oee.png)

![Simulation of Scenario B with variation, breakdowns and scrap: 360 units on paper, an average of 299, and demand never met; output by buffer size and each station's working, down, blocked and starved time.](docs/images/simulation.png)

![Payback ranking: rebalancing pays back in 4 days, SMED in 1.3 months, the Assembly fixture in 3.3 months, fixture plus gauge in 3.8 months.](docs/images/payback.png)

<img alt="On a phone: Capacity Analysis and OEE tabs with a compact header, sideways-scrolling tabs and single-column panels." src="docs/images/phone.png" width="560">

## Features

- **Line balancing.** Break each station's job into work elements with their times, value-added / necessary / waste type, and the elements that must come first. A Yamazumi chart stacks the work against takt; drag a block to another station to move it, and a move that would break precedence is refused with the reason. The ranked-positional-weight heuristic proposes a precedence-feasible balance, compared side by side on balance efficiency, balance delay, smoothness index and theoretical minimum stations. Apply it in one click. Precedence loops, work placed before its predecessors, and cycle times that no longer match the assigned work are all flagged.
- **Time study → standard time.** Type or paste stopwatch readings for a station. TaktLens computes the mean, normal time (× performance rating) and standard time (× PF&D allowance). It flags abnormal cycles with Tukey fences and checks whether you've taken enough readings (n′ from the t distribution). One click applies the standard time to the station, with a preview of what that does to line capacity.
- **Simulation: does it hold up on a real shift?** A Monte Carlo model runs 500 shifts with variable cycle times (lognormal, with each station's spread taken from its time study) and finite buffers between stations, where a full buffer blocks the station before it. It shows the spread of units per shift, the chance of meeting demand, how much output buffers recover at each size, and how long each station spends working, down, blocked, or starved. A line balanced exactly to takt makes 360 on paper but meets demand on only 18% of shifts from variation alone, and on none once breakdowns and scrap are added.
- **OEE from the same inputs.** Give stations a mean time between failures, a mean repair time and a scrap rate. The OEE tab adds each loss in turn on the same simulated shifts, so availability × performance × quality equals good ÷ ideal output exactly. A waterfall shows where the ideal output goes, and the summary says what ideal capacity demand really needs at this OEE. The demo line runs at 84% OEE: 251 good units of an ideal 300.
- **Cost and payback.** Give each scenario a one-time cost and any added cost per shift. With a margin per unit and shifts per year, TaktLens ranks the scenarios by payback and shows the arithmetic. Only units you can sell count, so capacity above demand earns nothing.
- **Stopwatch.** Time a station live: start once, then press Lap (or Space) as each unit passes the same point. Every lap goes straight into the time study as a reading.
- **Works on a phone.** The same link adapts to the screen: on a laptop you get the full layout, on a phone a compact header, tabs that scroll sideways, single-column panels, and wide tables and charts that scroll inside their own box.
- **One-page report.** The print button opens an A4 summary of the line: verdict and key figures, station loads, expected output with losses, and scenarios ranked by payback. Print it or save it as a PDF.
- **Built to feel smooth.** Every change can be undone (⌘Z / Ctrl+Z, or the Undo button on each notification), so actions happen at once instead of asking "Are you sure?". Numbers count to their new values, bars and Yamazumi blocks glide into place, and nothing on the page jumps when a what-if starts. Keys 1–7 switch tabs and each tab remembers its scroll position; press ? for every shortcut. First-time visitors get a four-step tour.
- **Drag to test an idea.** Drag any station's bar on the chart (or focus it and press ↑/↓) to try a faster cycle time. The whole line is recalculated live, the ◆ constraint marker jumps to the new bottleneck, and the bar snaps to takt when you drop it nearby. Save the what-if as a scenario when it's worth keeping.
- **What it would take.** For every station above takt: the seconds to cut, the parallel resources that would close the gap, and the overtime that would cover it without process changes.
- **Improvement path.** A waterfall of chained scenarios (300 → 350 → 360) that shows where the constraint moved at each step.
- **Share links.** Copy a link that opens a scenario in anyone's browser. The data travels in the URL fragment, which is never sent to a server.

- **Line Setup.** Set the shift, breaks, planned downtime and demand. Add, edit, reorder and remove stations, with an option for parallel resources at a station. CSV import shows a preview, line-numbered errors, and the number of stations that will be added, updated or removed.
- **Capacity Analysis.** A plain-language verdict, the takt and capacity figures, a station-load chart against a takt line, and a _Show calculation_ trace for every number.
- **Scenario Comparison.** Each scenario keeps a frozen copy of the baseline and shows the change in output, the new gap, and whether the constraint _moved_, _stayed_ or is _shared_. Scenarios are named, saved, and still there after a refresh.
- Bottlenecks and gaps are labeled in text (◆ Constraint, ▼ short), not by color alone.

## How it's built

| Layer              | Tech                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| UI                 | React 18, TypeScript, hand-built SVG charts                                                                                                  |
| Calculation engine | Pure TypeScript in [`src/engine/`](src/engine). No UI dependencies, fully unit-tested                                                        |
| Persistence        | `localStorage`, versioned and sanitized on load. There is no backend by design                                                               |
| Tests              | Vitest (120 engine and history tests), Playwright (44 end-to-end flows, laptop and phone)                                                    |
| Tooling            | Vite, ESLint, Prettier, GitHub Actions CI, GitHub Pages                                                                                      |
| Loading            | Tabs past the first screen load as separate files in the background: 73 KB of compressed JavaScript before the first screen, down from 96 KB |

```
src/
  engine/        capacity.ts · timestudy.ts · balance.ts · simulate.ts · economics.ts · targets.ts · share.ts · explain.ts · csv.ts · demo.ts · types.ts (+ tests)
  ui/            LineEditor · TimeStudyView · StudyChart · Stopwatch · BalancingView · YamazumiChart · Analysis · Scenarios · ValuePanel · StationChart · PathPanel · PathChart · SimulationView · OeeView · SimCharts · Report · CsvImport · feedback
  store.ts       state, undo/redo history, localStorage persistence
e2e/             Playwright acceptance tests
showcase/        script that regenerates the README screenshots and GIF
docs/            model.md · case-study.md · ROADMAP.md · images/
```

The capacity model, its assumptions, and the reasoning behind the design choices (unrounded tie detection, frozen baselines, all-or-nothing CSV import) are in **[docs/model.md](docs/model.md)**.

## Run it locally

Requires Node 18+.

```bash
npm install
npm run dev
```

| Script             | What it does                                                                |
| ------------------ | --------------------------------------------------------------------------- |
| `npm run dev`      | Dev server at http://localhost:5173                                         |
| `npm test`         | Engine unit tests                                                           |
| `npm run test:e2e` | Playwright browser tests (run `npx playwright install chromium` once first) |
| `npm run check`    | Lint, format check, type-check, unit tests, build. The same checks CI runs  |
| `npm run showcase` | Regenerates the screenshots and GIF in `docs/images` from the seeded demo   |

## Roadmap

All nine planned batches are done. Ideas for later are in [docs/ROADMAP.md](docs/ROADMAP.md).

## About

Built by Samruddh Mulmuley (MS Industrial Engineering, NYU Tandon; Lean Six Sigma Green Belt) to show how time-study data, takt time and bottleneck analysis drive production decisions. All demo data is synthetic.

MIT licensed.
