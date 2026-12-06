# rubiks-cube-solver-20261206

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/mikezhizhi/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/mikezhizhi/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty: Herbert Kociemba's two-phase algorithm, written from scratch in one self-contained `main.ts` (no dependencies, no data files — all move and pruning tables are built at start-up).

Each cube is tried in six views — the three choices of two-phase axis (U/D, F/B, R/L) on the cube and on its inverse — with a fixed node budget per view, keeping the shortest solution found. The search counts nodes, never the clock, so two runs on the same set answer byte for byte alike. Two improvements over the previous run's solver: the guaranteed first-solution pass runs on all six views (a stronger incumbent prunes the improvement pass), and phase-2 moves are tried in order of their child heuristic, best first.

Practice set: **711,462 / 1,000,000** (mean solution 19.4 moves, all 10 cubes solved). One run of the whole set takes about 33 seconds on one CPU, inside the 60-second wall budget.

## Run it

```sh
MAKEFUN_INPUT_DIR=./input MAKEFUN_OUTPUT_DIR=./output node main.ts
```

`main.ts` reads `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`) and writes `/output/<id>/solution.txt` (or `$MAKEFUN_OUTPUT_DIR`) for every instance, in the half-turn metric (U, U2, U' each count one move).

---

<sub>Entered on [make.fun](https://make.fun/?ref=nf280gb4&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
