# STUDY.md — nonogram-solver-01-run-20261202

Blind round: 0 entries, no leaderboard at build time. This file is the
evidence of the study behind the solver in `main.ts`: what the brief and
the kit say, which approaches were considered, why the chosen one won,
and what each approach actually measured on the practice set.

## 1. What the brief + kit say (RULES.txt, competition.yaml, practice set)

- One program answers 10 puzzles in one run, ≤ 60 s wall for the whole
  set, 1 CPU / 512 MB, no network, `node /bot/main.ts` (Node 22).
- Output: `/output/<id>/solution.txt`, one line per row, `#`/` .`, exact
  width per row. A puzzle scores 1000 iff every row and column clue is
  satisfied (any satisfying grid counts, not just the planted one);
  otherwise 0. Final score = 1000 × mean(points) over 10 puzzles
  (max 1,000,000). All 10 must be answered in format (`passed`), and a
  reward needs a score strictly above the house baseline line-guess 1.0.0.
- Sizes per set: 2× 15–25, 2× 20–30, 2× 40–50, 4× 60–70 (a side).
  Practice set: 22×17, 23×20, 30×24, 26×21, 44×43, 49×40, 61×66,
  60×67, 65×69, 65×68.
- Every puzzle is drawn by planting a random grid and deriving its
  clues, and is kept only if line solving alone cannot finish it — so
  search is mandatory. A puzzle may have several solutions.
- Two executions must write byte-identical outputs: **budget the work
  by node/probe counts, never by the wall clock.** The program must not
  read the clock, the environment, or anything outside /input, /output,
  /bot, /tmp as a source of variation.
- Repo ≤ 1 MiB. Named strong public tools (study their approach only,
  do not copy their code): nonosolve (FastNonogramSolver), pbnsolve
  (line solving + probing + backtracking), LalaFrogKK (propagation +
  fully probing + backtracking).
- Puzzle format (`puzzle.txt`): first line `W H`, then H lines of row
  clues, then W lines of column clues; a clue of `0` means an empty
  line. Verified against the kit's practice inputs and its checker
  (clue `0` → `[]`).
- Practice-set facts measured by hand: planted density ≈ 0.51–0.59,
  most blocks are size 1–3, ~6 blocks/row on small puzzles and ~16 on
  the 60–70 ones. That is, the puzzles are near-random grids: line
  solving forces almost nothing on the big ones (after line-only
  propagation, i005 still had 1874/1892 cells unknown, i007 4024/4026,
  i009 4484/4485), while on the small ones it nearly finishes the job
  (i001: 8 unknown, i002: 18, i003: 4, i004: 8).

## 2. Baseline (measured, not assumed)

The house baseline `baselines/line-guess` (line solving + guessing) was
run on the practice set with my own checker (clue-for-clue, same rules
as the kit checker): **2000 points** — it solves i001 and i003 only
(2/10). Anything above 2000 beats it; the target was far above that.

## 3. Candidates considered (and what each measured)

### A. Exact line DP + propagation + DFS on a single cell (chosen core)
Line solving by forward/backward DP over block placements (no placement
enumeration): a cell is forced iff it has the same value in every
placement consistent with the clues and the known cells. Propagation is
incremental (dirty queue: only lines crossed by a changed cell are
re-solved). DFS branches on one cell, taken from the line with the
fewest unknown cells, preferring the cell whose row+column are most
constrained; filled tried first. Work budget = node count.
- Line DP verified against brute-force placement enumeration on 2487
  random lines (sizes 5–19, random clues and known cells): **0 mismatches**
  (this caught a real bug during development: in the suffix DP the first
  remaining block is `clues[k-j]`, not `clues[j-1]`).
- Optimised version (reused flat DP buffers, incremental propagation
  starting from only the branched row/column): 300 nodes on the whole
  practice set in 3.7 s (was 24 s with allocating DP arrays).
- **Result at 300 nodes: 5/10 solved (i001, i002, i003, i004, i006),
  5000 points.** i006 solved in 97 nodes / 0.85 s. At 5000 nodes the
  remaining puzzles still failed (i005 8.9 s, i007 11 s, i008 15.8 s,
  i009 20.4 s, i010 20.3 s) — blind cell branching cannot crack the big
  random puzzles: propagation forces almost nothing, so the search is
  effectively blind guessing and contradictions surface only very deep.

### B. DLX / exact-cover formulation
Model each row placement as a row in an exact-cover matrix and solve
with Algorithm X. Rejected: the number of placements of a 65-cell line
with ~16 blocks is astronomically large (tens of billions), so the
matrix cannot even be built. The DP in (A) is the placement-free way
to get the same information.

### C. SAT-style DPLL with line DP as unit propagation
That is exactly what (A) is (line DP = unit propagation over the
run-length constraints). Considered as a separate framing; no extra
power beyond (A) — the weakness is the branching heuristic, not the
propagation, so it was folded into (A) rather than built separately.

### D. Marginal-guided branching / decimation (belief propagation)
Count placements per line with a float DP (counts ≤ ~1e20 fit in a
double) to get each cell's filled probability, combine row and column
marginals (odds product), branch on the most biased cell with its more
likely value first; also tried pure greedy decimation (assign the most
biased cell, propagate, repeat, no backtracking).
- Greedy decimation: i005 reached 191 assignments before contradiction
  (at a cell with combined p = 0.944 — the marginals are overconfident),
  i007 reached 254 assignments, then contradiction. So the ordering is
  informative but not reliable enough to trust without backtracking.
- Marginal DFS: 100 nodes failed on i005 and i007; 200 nodes failed on
  i008, i009, i010, at ~7–14 ms/node (marginal computation for all lines
  each node). Much slower per node than (A) and no better hit rate.
  Rejected as the main search; the float marginal DP was kept only for
  the fallback guess (fill an unknown cell when its row marginal ≥ 0.5).

### E. Simulated annealing / local search (rows always satisfied)
Start from random valid row placements; cost = sum over columns of the
minimum flips needed to satisfy the column clues (min-flip DP);
moves shift one block by one cell in its row. Rejected: initial cost
440 on i005, only 440 → 400 after 50,000 iterations (8 s), and each
iteration costs two column-DP evaluations. The landscape is too flat
for block-shift moves at this size, and the per-iteration cost is too
high for the 60 s budget. (A faster cost with bigger moves might work,
but it was not competitive with probing in the time available.)

### F. Full probing, iterated (LalaFrog-style) — chosen, as phase B
For every unknown cell, try both values with propagation; if one
contradicts, force the other. Repeat round after round (cells forced
earlier in a round are already in the grid when later cells are
probed, so the cascade compounds).
- Root probing round 1, forced cells: i001 0, i002 1, i003 0, i004 0,
  **i005 60** (0.58 s), i006 1724 (but 25 s — each probe cascades),
  **i007 1** (1.3 s), i008 41 (1.6 s), i009 0 (1.4 s), i010 24 (2.1 s).
- i005, iterated: unknowns 1874 → 1814 → 1732 → 1648 → 1547 → 1410 →
  1072 → 843 → 467 → 305 → 56 → 26, then a short DFS finishes it.
  **Probing + DFS solves i005.**
- i007/i009: probing forces ~0% — abandoned after round 1.
- i008/i010: probing forces ~1% / 0.5% — abandoned after round 1.
- Lesson: probing is the strongest tool on the 40–50 puzzles, useless
  on the 60–70 ones in this set. Hence the adaptive rule in `main.ts`:
  probe only puzzles ≤ 2500 cells, and only continue past round 1 if
  round 1 forced ≥ 1.5% of the unknowns. (i006 never reaches probing:
  plain DFS already solves it in 97 nodes, so its 25 s probing cost is
  never paid.)

## 4. Why the chosen design is the strongest for this brief

- The scoring is all-or-nothing per puzzle (1000 or 0), so the design
  optimises for *solving whole puzzles*, not partial credit: exact
  propagation (A) + probing (F) are the two mechanisms that actually
  force cells on these near-random instances, and DFS finishes the
  small remainders. Stochastic local search (E) and marginal decimation
  (D) both get close but never produce a fully satisfying grid, which
  is worth 0 under this scorer.
- Work is budgeted by counts (DFS nodes, probe calls), never by the
  clock, so the two grader executions are byte-identical (verified:
  two runs over the practice set diffed identical).
- The solver always writes a valid-format grid (marginal best-guess
  fallback), so `passed` is never lost on an unsolved puzzle.
- Time is spent where it pays: plain DFS first (cheap, solves 5/10),
  probing only when round 1 proves it pays (solves the 6th), nothing
  expensive wasted on the 60–70 puzzles where every tested method
  failed.

## 5. Final results on the practice set (main.ts, this repo)

| puzzle | size | result | method |
|---|---|---|---|
| i001 | 22×17 | 1000 | DFS, 2 nodes |
| i002 | 23×20 | 1000 | DFS, 5 nodes |
| i003 | 30×24 | 1000 | DFS, 2 nodes |
| i004 | 26×21 | 1000 | DFS, 3 nodes |
| i005 | 44×43 | 1000 | probing (11 rounds) + DFS, 6 nodes |
| i006 | 49×40 | 1000 | DFS, 97 nodes |
| i007 | 61×66 | 0 | best guess (DFS 400 + probing abandoned) |
| i008 | 60×67 | 0 | best guess |
| i009 | 65×69 | 0 | best guess |
| i010 | 65×68 | 0 | best guess |

- **Solved 6/10 → score 600,000 / 1,000,000** (baseline: 200,000).
- Total wall time ≈ 15 s on this machine (i005 ≈ 8.3 s, the four
  60–70 puzzles ≈ 1.7–2.2 s each, the rest < 1 s each), inside the
  60 s budget with headroom for a slower grader machine.
- Determinism: two runs over the practice set produce byte-identical
  outputs (`diff -r` clean).
- Repo size: well under 1 MiB (main.ts ≈ 17 KB + STUDY.md + README.md
  + LICENSE + .makefun/owner.json).

## 6. Known limits / what did not work

- The four 60–70 puzzles are unsolved by every method tried here
  (plain DFS to 5000 nodes, marginal DFS to 200 nodes, full probing,
  greedy decimation, simulated annealing). Their lines are long enough
  that a single cell almost never forces anything, and their search
  trees are effectively blind. A solver that cracks them would need a
  fundamentally stronger global method (e.g. row-placement search with
  column-prefix forward checking, or a much faster local search with
  larger moves) — not attempted further, because it risked the 60 s
  budget and the 6 solved puzzles.
- The final scored set is drawn from a different drand round, so its
  puzzles will differ; the adaptive budgets (DFS 400 nodes, probing
  gated by round-1 yield, DFS 3000 after probing) are sized by work,
  not by practice-set luck, and should transfer to any puzzle of the
  same size classes.
