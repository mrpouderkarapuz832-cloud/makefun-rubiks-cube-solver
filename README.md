# makefun-rubiks-cube-solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/mrpouderkarapuz832-cloud/makefun-rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/mrpouderkarapuz832-cloud/makefun-rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)


A Rubik's Cube solver for make.fun's `rubiks-cube-solver-01-run-20261206`
($150, ends Dec 8, 2026 00:00 UTC). One program answers 10 scrambled 3x3x3
cubes with move strings as short as possible in the half-turn metric.

## The program

`main.ts` — plain JavaScript (Node 22 runs it as `main.ts`; it uses no
TypeScript-only syntax, no dependencies, no network, no clock, no
randomness). It implements Herbert Kociemba's two-phase algorithm from
scratch:

- **Phase 1** searches for a short sequence that brings the cube into the
  subgroup H = <U, D, R2, L2, F2, B2> (corners and edges oriented, the four
  middle-slice edges in the middle slice), guided by two combined pruning
  tables (twist+slice, flip+slice) built by breadth-first search at startup.
- **Phase 2** solves inside H with the ten moves U, U2, U', D, D2, D',
  R2, L2, F2, B2, guided by two more pruning tables (corner permutation +
  middle-slice permutation + parity, and the same for the edges).
- The search is iterative deepening over the phase-1 depth. It first finds
  a solution, then keeps searching for shorter ones until a fixed node
  budget (20,000,000 search nodes per cube) is spent. The budget counts
  nodes, never the clock, so two runs write the same bytes.

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Each instance is `<id>/cube.txt` (a 54-letter facelet string); the answer
is written as `<id>/solution.txt` (moves separated by spaces). Every
solution is replayed on its cube and only written if it really solves it.

## Practice-set results (kit's `practice/`, scored with the kit's checker)

| cube | par | moves | points |
|------|-----|-------|--------|
| i001 | 16  | 20    | 712.0  |
| i002 | 14  | 20    | 592.0  |
| i003 | 15  | 20    | 650.0  |
| i004 | 14  | 20    | 592.0  |
| i005 | 16  | 19    | 767.3  |
| i006 | 14  | 20    | 592.0  |
| i007 | 16  | 21    | 664.4  |
| i008 | 15  | 18    | 755.6  |
| i009 | 15  | 19    | 698.6  |
| i010 | 15  | 20    | 650.0  |

Average solution length 19.7 moves. Score **667,388** (mean 667.4 points per
cube). The house baseline (make.fun's own two-phase 1.0.0, first solution of
at most 22 moves) scores **585,405** on the same set, so this entry beats it
by 81,983 points. Total runtime for the set: ~15 s locally (limit 60 s),
table build ~2.4 s of that. Two runs produce byte-identical outputs.

## Design notes

- The move tables and pruning tables are all computed at startup from the
  cubie model (no lookup data shipped in the repo), so the whole entry is
  one ~30 KB source file — far under the 1 MiB repository limit.
- The middle-slice combination is ranked from the end of the position
  range, so a state in H has its FRtoBR value in 0..23 (just the permutation
  of the four middle edges) — that is what the phase-2 pruning tables index.
- Tried and dropped: solving the cube in all three axis orientations
  (U/D, R/L, F/B as the phase-1 axis) and improving the one whose first
  solution was shortest. The rotation machinery was verified (round-trips,
  mapped-back solutions replayed and confirmed), but on the practice set
  it scored 661,694 — worse than the single orientation, because the
  orientation with the shortest first solution is not the one whose
  improvement search finds the shortest solution (e.g. i008: 19 vs 18).
  Splitting the node budget across orientations hurts the deep search more
  than the extra axis helps. The single-orientation search also saturates:
  the kit's own solver at 50M nodes/cube scores the same 667,388 as at
  20M, and even 300M nodes only improves one cube (i007, 21 to 20).

## Bounty

- https://make.fun/bounty/rubiks-cube-solver-01-run-20261206
- $150 total, 50 places paid (1st $30, 2nd $18, 3rd $12, 4th $9, 5th $6,
  6th–8th $4, 9th–11th $3, 12th–26th $2, 27th–50th $1)
- Ends Tue, Dec 8, 2026, 00:00 UTC (08:00 CST)
- Status: submitted to make.fun under @daniel-mccoy

---

<sub>Entered on [make.fun](https://make.fun/?ref=m447nws6&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
