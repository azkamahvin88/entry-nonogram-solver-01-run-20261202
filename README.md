# Nonogram solver — make.fun nonogram-solver-01-run-20261202

Hand-written nonogram solver (Node 22, plain JavaScript in `main.ts`,
no dependencies, no install). One run answers all 10 puzzles of a set.

## Method

1. **Exact line DP** — forward/backward DP over block placements; a cell
   is forced when it has the same value in every consistent placement.
   Propagation is incremental (dirty queue).
2. **DFS** on a single cell, branching from the line with the fewest
   unknowns; work budget = node count.
3. **Iterated full probing** (try both values of every unknown cell;
   force the survivor), gated: only for puzzles ≤ 2500 cells, and only
   continued past round 1 if round 1 forced ≥ 1.5% of the unknowns.
4. **Fallback**: a valid-format best-guess grid from per-line marginals,
   so every instance is always answered.

All budgets are work counts, never wall-clock time, so two runs are
byte-identical. See `STUDY.md` for the full study (candidates tried,
trade-offs, measured results).

## Practice-set results

| puzzle | result |
|---|---|
| i001–i006 | solved (1000 each) |
| i007–i010 | 0 (best guess) |

**6/10 solved → 600,000 / 1,000,000** (house baseline line-guess: 200,000).
Total wall time ≈ 15 s locally (limit 60 s). Two runs byte-identical.

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Files

- `main.ts` — the solver (only code file)
- `STUDY.md` — study evidence (required reading: candidates, trade-offs, results)
- `LICENSE` — MIT
- `.makefun/owner.json` — claim file (wallet 7dqS1TvuGfbpASwj7L2z7w2fbtE2xK7Buh2VVCQ2ANsY)
