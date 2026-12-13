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

## Features

- **Line balancing.** Break each station's job into work elements with their times, value-added / necessary / waste type, and the elements that must come first. A Yamazumi chart stacks the work against takt; drag a block to another station to move it, and a move that would break precedence is refused with the reason. The ranked-positional-weight heuristic proposes a precedence-feasible balance, compared side by side on balance efficiency, balance delay, smoothness index and theoretical minimum stations. Apply it in one click. Precedence loops, work placed before its predecessors, and cycle times that no longer match the assigned work are all flagged.
- **Time study → standard time.** Type or paste stopwatch readings for a station. TaktLens computes the mean, normal time (× performance rating) and standard time (× PF&D allowance). It flags abnormal cycles with Tukey fences and checks whether you've taken enough readings (n′ from the t distribution). One click applies the standard time to the station, with a preview of what that does to line capacity.
- **Built to feel smooth.** Every change can be undone (⌘Z / Ctrl+Z, or the Undo button on each notification), so actions happen at once instead of asking "Are you sure?". Numbers count to their new values, bars and Yamazumi blocks glide into place, and nothing on the page jumps when a what-if starts. Keys 1–5 switch tabs and each tab remembers its scroll position; press ? for every shortcut. First-time visitors get a four-step tour.
- **Drag to test an idea.** Drag any station's bar on the chart (or focus it and press ↑/↓) to try a faster cycle time. The whole line is recalculated live, the ◆ constraint marker jumps to the new bottleneck, and the bar snaps to takt when you drop it nearby. Save the what-if as a scenario when it's worth keeping.
- **What it would take.** For every station above takt: the seconds to cut, the parallel resources that would close the gap, and the overtime that would cover it without process changes.
- **Improvement path.** A waterfall of chained scenarios (300 → 350 → 360) that shows where the constraint moved at each step.
- **Share links.** Copy a link that opens a scenario in anyone's browser. The data travels in the URL fragment, which is never sent to a server.

- **Line Setup.** Set the shift, breaks, planned downtime and demand. Add, edit, reorder and remove stations, with an option for parallel resources at a station. CSV import shows a preview, line-numbered errors, and the number of stations that will be added, updated or removed.
- **Capacity Analysis.** A plain-language verdict, the takt and capacity figures, a station-load chart against a takt line, and a _Show calculation_ trace for every number.
- **Scenario Comparison.** Each scenario keeps a frozen copy of the baseline and shows the change in output, the new gap, and whether the constraint _moved_, _stayed_ or is _shared_. Scenarios are named, saved, and still there after a refresh.
- Bottlenecks and gaps are labeled in text (◆ Constraint, ▼ short), not by color alone.

## How it's built

| Layer              | Tech                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| UI                 | React 18, TypeScript, hand-built SVG charts                                           |
| Calculation engine | Pure TypeScript in [`src/engine/`](src/engine). No UI dependencies, fully unit-tested |
| Persistence        | `localStorage`, versioned and sanitized on load. There is no backend by design        |
| Tests              | Vitest (97 engine and history tests), Playwright (33 end-to-end flows)                |
| Tooling            | Vite, ESLint, Prettier, GitHub Actions CI, GitHub Pages                               |

```
src/
  engine/        capacity.ts · timestudy.ts · balance.ts · targets.ts · share.ts · explain.ts · csv.ts · demo.ts · types.ts (+ tests)
  ui/            LineEditor · TimeStudyView · StudyChart · BalancingView · YamazumiChart · Analysis · Scenarios · StationChart · PathPanel · PathChart · CsvImport · feedback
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

All six planned batches are done. Ideas for later (Monte Carlo with buffers, mixed-product sequencing, OEE) are in [docs/ROADMAP.md](docs/ROADMAP.md).

## About

Built by Samruddh Mulmuley (MS Industrial Engineering, NYU Tandon; Lean Six Sigma Green Belt) to show how time-study data, takt time and bottleneck analysis drive production decisions. All demo data is synthetic.

MIT licensed.
