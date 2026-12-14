# Roadmap

TaktLens is built in batches. Each batch lands as its own commit or pull request.

| Batch                         | Scope                                                                                                                                                                               | Status  |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| **V1**                        | Capacity engine, line setup, capacity analysis, scenario comparison, CSV import, local persistence                                                                                  | ✅ Done |
| **1. Foundation + live demo** | ESLint/Prettier, Playwright end-to-end tests, GitHub Actions CI, GitHub Pages deploy, in-app dialogs and toasts, LICENSE, docs                                                      | ✅ Done |
| **2. The hook**               | Drag chart bars to change cycle time, animated constraint jump, improvement waterfall (300 → 350 → 360), per-station "needed to hit takt" targets, shareable scenario links         | ✅ Done |
| **3. Time study**             | Observations → mean, performance rating, PF&D allowance → standard time, feeding station cycle time; sample-size adequacy check; outlier flags                                      | ✅ Done |
| **4. Line balancing**         | Work elements with precedence constraints, ranked-positional-weight auto-balance, balance efficiency, balance delay, smoothness index, theoretical minimum stations, Yamazumi chart | ✅ Done |
| **5. Showcase**               | README GIF and screenshots, case study write-up, demo video script, LinkedIn post                                                                                                   | ✅ Done |
| **6. Smoothness**             | Undo/redo instead of confirm dialogs, animated numbers and bars, no layout jumps, drag-and-drop work elements on the Yamazumi chart, keyboard shortcuts, first-visit tour           | ✅ Done |
| **7. Variability and value**  | Monte Carlo shift simulation with cycle-time variation and finite buffers (blocking, starvation), cost and payback per scenario, live stopwatch for time studies                    | ✅ Done |
| **8. Ready to publish**       | Layout for phones and narrow windows, printable one-page report, load performance, link preview card                                                                                | Next    |
| **9. Losses and OEE**         | Breakdowns (MTBF/MTTR) and scrap in the simulation, OEE tab with availability × performance × quality and a loss waterfall, required ideal capacity at the current OEE              | ✅ Done |

## Later, if ever

- Mixed-product sequencing
- Staffing plan: operators per shift and which stations each runs
- Rework loops in the simulation
- Multi-line workspaces
- A backend. The project is deliberately client-only; data stays in the browser.
