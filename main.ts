// Nonogram solver — hand-written in this session for make.fun
// nonogram-solver-01-run-20261202.
//
// Approach (see STUDY.md for the full study):
//   1. Exact line solving with a forward/backward DP over block placements:
//      for every row/column, a cell is forced when it has the same value in
//      every placement consistent with the clues and the cells known so far.
//      Lines are re-solved only when a crossing line changed (dirty queue),
//      so propagation is incremental and cheap.
//   2. Depth-first search branching on a single cell. The branching cell is
//      taken from the line with the fewest unknown cells, preferring the cell
//      whose row+column are most constrained; filled is tried first.
//   3. Full probing (LalaFrog-style): for every unknown cell, try both
//      values with propagation; if one contradicts, the other is forced.
//      Probing is repeated round after round — the cascade is what cracks
//      the medium puzzles — but only when the first round proves it pays:
//      if round 1 forces < 1.5% of the unknowns, probing is abandoned.
//   4. Budgets are counted in work (nodes / probe calls), never in wall
//      time, so two executions write identical bytes. If every phase fails,
//      a best-guess grid is still written (from per-line marginals), so the
//      instance is always answered in the stated format.
//
// No randomness, no clock, no environment, no network, no file reads
// outside /input (or MAKEFUN_INPUT_DIR) and no writes outside /output
// (or MAKEFUN_OUTPUT_DIR). Plain JavaScript in a .ts file (Node 22 runs
// it as-is).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- parsing
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [W, H] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (l) => {
    l = l.trim();
    return l === '0' || l === '' ? [] : l.split(/\s+/).map(Number);
  };
  return {
    W,
    H,
    rows: lines.slice(1, 1 + H).map(clue),
    cols: lines.slice(1 + H, 1 + H + W).map(clue),
  };
}

// ------------------------------------------------------- line DP (exact)
// Scratch buffers, reused by every line solve (single-threaded, and
// solveLineInto is never re-entered, so reuse is safe).
const MAXN = 80;
const MAXK = 40;
const STR = MAXK + 1;
const pref = new Uint8Array((MAXN + 1) * STR);
const suff = new Uint8Array((MAXN + 1) * STR);
const forcedBuf = new Int8Array(MAXN);
const lineBuf = new Int8Array(MAXN);

// line[0..n) holds -1 unknown / 0 empty / 1 filled; clues has k blocks.
// Writes forced cells for unknown positions into forcedBuf (else -1).
// Returns 0 on contradiction, else (number of forced cells) + 1.
function solveLineInto(line, n, clues, k) {
  // pref[i][j]: the first j blocks can be placed within the first i cells.
  for (let j = 0; j <= k; j++) pref[j] = j === 0 ? 1 : 0;
  for (let i = 1; i <= n; i++) {
    const base = i * STR, pb = (i - 1) * STR;
    pref[base] = line[i - 1] !== 1 && pref[pb] ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      let ok = 0;
      if (line[i - 1] !== 1 && pref[pb + j]) ok = 1;
      if (!ok) {
        const b = clues[j - 1];
        if (i >= b) {
          let can = 1;
          for (let t = i - b; t < i; t++) if (line[t] === 0) { can = 0; break; }
          if (can) {
            if (i - b === 0) { if (pref[j - 1]) ok = 1; }
            else if (line[i - b - 1] !== 1 && pref[(i - b - 1) * STR + j - 1]) ok = 1;
          }
        }
      }
      pref[base + j] = ok;
    }
  }
  if (!pref[n * STR + k]) return 0;
  // suff[i][j]: j blocks can be placed in cells i..n-1. The first block
  // remaining is clues[k-j] (blocks are counted from the end here).
  for (let j = 0; j <= k; j++) suff[n * STR + j] = j === 0 ? 1 : 0;
  for (let i = n - 1; i >= 0; i--) {
    const base = i * STR, nb = (i + 1) * STR;
    suff[base] = line[i] !== 1 && suff[nb] ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      let ok = 0;
      if (line[i] !== 1 && suff[nb + j]) ok = 1;
      if (!ok) {
        const b = clues[k - j];
        if (i + b <= n) {
          let can = 1;
          for (let t = i; t < i + b; t++) if (line[t] === 0) { can = 0; break; }
          if (can) {
            if (i + b === n) { if (suff[n * STR + j - 1]) ok = 1; }
            else if (line[i + b] !== 1 && suff[(i + b + 1) * STR + j - 1]) ok = 1;
          }
        }
      }
      suff[base + j] = ok;
    }
  }
  let anyForced = 0;
  for (let i = 0; i < n; i++) {
    forcedBuf[i] = -1;
    if (line[i] !== -1) {
      // Known cell must still be possible in some placement.
      if (line[i] === 1) {
        let f = 0;
        outerF: for (let j = 0; j < k; j++) {
          const b = clues[j];
          for (let s = Math.max(0, i - b + 1); s <= i && s + b <= n; s++) {
            let can = 1;
            for (let t = s; t < s + b; t++) if (line[t] === 0) { can = 0; break; }
            if (!can) continue;
            const before = s === 0 ? pref[j] : (line[s - 1] !== 1 && pref[(s - 1) * STR + j]);
            const after = s + b === n ? suff[n * STR + k - j - 1]
              : (line[s + b] !== 1 && suff[(s + b + 1) * STR + k - j - 1]);
            if (before && after) { f = 1; break outerF; }
          }
        }
        if (!f) return 0;
      } else {
        let e = 0;
        for (let j = 0; j <= k; j++) if (pref[i * STR + j] && suff[(i + 1) * STR + k - j]) { e = 1; break; }
        if (!e) return 0;
      }
      continue;
    }
    let canE = 0, canF = 0;
    for (let j = 0; j <= k; j++) if (pref[i * STR + j] && suff[(i + 1) * STR + k - j]) { canE = 1; break; }
    outer: for (let j = 0; j < k; j++) {
      const b = clues[j];
      for (let s = Math.max(0, i - b + 1); s <= i && s + b <= n; s++) {
        let can = 1;
        for (let t = s; t < s + b; t++) if (line[t] === 0) { can = 0; break; }
        if (!can) continue;
        const before = s === 0 ? pref[j] : (line[s - 1] !== 1 && pref[(s - 1) * STR + j]);
        const after = s + b === n ? suff[n * STR + k - j - 1]
          : (line[s + b] !== 1 && suff[(s + b + 1) * STR + k - j - 1]);
        if (before && after) { canF = 1; break outer; }
      }
    }
    if (!canE && !canF) return 0;
    if (canF && !canE) { forcedBuf[i] = 1; anyForced++; }
    else if (canE && !canF) { forcedBuf[i] = 0; anyForced++; }
  }
  return anyForced + 1;
}

// ------------------------------------------------------------ propagation
// Propagates forced cells to a fixpoint. When initRow/initCol are given,
// only that row and column start dirty (used after a single-cell branch);
// otherwise every line starts dirty (root). Returns false on contradiction.
function propagate(puz, grid, stats, initRow, initCol) {
  const { W, H, rows, cols } = puz;
  const rowDirty = new Uint8Array(H), colDirty = new Uint8Array(W);
  const rowList = [], colList = [];
  if (initRow === null || initRow === undefined) {
    for (let y = 0; y < H; y++) { rowDirty[y] = 1; rowList.push(y); }
    for (let x = 0; x < W; x++) { colDirty[x] = 1; colList.push(x); }
  } else {
    rowDirty[initRow] = 1; rowList.push(initRow);
    colDirty[initCol] = 1; colList.push(initCol);
  }
  while (rowList.length || colList.length) {
    while (rowList.length) {
      const y = rowList.pop(); rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) { lineBuf[x] = grid[y * W + x]; if (lineBuf[x] === -1) unk++; }
      if (unk === 0) continue;
      stats.prop++;
      const r = solveLineInto(lineBuf, W, rows[y], rows[y].length);
      if (!r) return false;
      if (r > 1) {
        for (let x = 0; x < W; x++) {
          if (forcedBuf[x] !== -1 && grid[y * W + x] === -1) {
            grid[y * W + x] = forcedBuf[x];
            if (!colDirty[x]) { colDirty[x] = 1; colList.push(x); }
          }
        }
      }
    }
    while (colList.length) {
      const x = colList.pop(); colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) { lineBuf[y] = grid[y * W + x]; if (lineBuf[y] === -1) unk++; }
      if (unk === 0) continue;
      stats.prop++;
      const r = solveLineInto(lineBuf, H, cols[x], cols[x].length);
      if (!r) return false;
      if (r > 1) {
        for (let y = 0; y < H; y++) {
          if (forcedBuf[y] !== -1 && grid[y * W + x] === -1) {
            grid[y * W + x] = forcedBuf[y];
            if (!rowDirty[y]) { rowDirty[y] = 1; rowList.push(y); }
          }
        }
      }
    }
  }
  return true;
}

function countUnknown(grid) {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === -1) n++;
  return n;
}

// ------------------------------------------------------- branching (DFS)
function chooseCell(puz, grid) {
  const { W, H } = puz;
  const ru = new Int32Array(H), cu = new Int32Array(W);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) if (grid[y * W + x] === -1) { ru[y]++; cu[x]++; }
  }
  let minLine = 1e9, isRow = true, lineIdx = 0;
  for (let y = 0; y < H; y++) if (ru[y] > 0 && ru[y] < minLine) { minLine = ru[y]; isRow = true; lineIdx = y; }
  for (let x = 0; x < W; x++) if (cu[x] > 0 && cu[x] < minLine) { minLine = cu[x]; isRow = false; lineIdx = x; }
  if (minLine === 1e9) return -1;
  let best = -1, bestScore = -1;
  if (isRow) {
    for (let x = 0; x < W; x++) {
      if (grid[lineIdx * W + x] === -1) {
        const s = ru[lineIdx] + cu[x];
        if (s > bestScore) { bestScore = s; best = lineIdx * W + x; }
      }
    }
  } else {
    for (let y = 0; y < H; y++) {
      if (grid[y * W + lineIdx] === -1) {
        const s = ru[y] + cu[lineIdx];
        if (s > bestScore) { bestScore = s; best = y * W + lineIdx; }
      }
    }
  }
  return best;
}

// Returns a solved grid, or null when the work budget runs out / the
// branch is contradictory. Budget is a node count (deterministic).
function dfs(puz, grid, stats, budget, initRow, initCol) {
  if (stats.nodes >= budget) return null;
  stats.nodes++;
  if (!propagate(puz, grid, stats, initRow, initCol)) return null;
  if (countUnknown(grid) === 0) return grid;
  const cell = chooseCell(puz, grid);
  if (cell === -1) return grid;
  const y = (cell / puz.W) | 0, x = cell % puz.W;
  for (const v of [1, 0]) {
    const g2 = grid.slice();
    g2[cell] = v;
    const r = dfs(puz, g2, stats, budget, y, x);
    if (r) return r;
    if (stats.nodes >= budget) return null;
  }
  return null;
}

// ---------------------------------------------------------------- probing
// One full probing round over the current grid (row-major, sequential:
// cells forced earlier in the round are already in the grid when later
// cells are probed). Returns the number of cells forced, or -1 on
// contradiction. stats.probeCalls counts probe propagations (work budget).
function probeRound(puz, grid, stats) {
  const { W, H } = puz;
  let forced = 0;
  for (let cell = 0; cell < W * H; cell++) {
    if (grid[cell] !== -1) continue;
    if (stats.probeCalls >= 40000) return forced;
    const y = (cell / W) | 0, x = cell % W;
    const g1 = grid.slice(); g1[cell] = 1;
    const s1 = { prop: 0, nodes: 0 };
    stats.probeCalls++;
    if (!propagate(puz, g1, s1, y, x)) { grid[cell] = 0; forced++; continue; }
    const g0 = grid.slice(); g0[cell] = 0;
    const s0 = { prop: 0, nodes: 0 };
    stats.probeCalls++;
    if (!propagate(puz, g0, s0, y, x)) { grid[cell] = 1; forced++; }
  }
  return forced;
}

// ------------------------------------------------- marginals (fallback)
// Float counting DP: probability that each cell of a line is filled,
// over all placements consistent with the known cells. Counts fit in a
// double (at most ~1e20 placements for a 70-cell line).
const fp = new Float64Array((MAXN + 1) * STR);
const fs = new Float64Array((MAXN + 1) * STR);
function lineMarginals(line, n, clues, k, out) {
  for (let j = 0; j <= k; j++) fp[j] = j === 0 ? 1 : 0;
  for (let i = 1; i <= n; i++) {
    const base = i * STR, pb = (i - 1) * STR;
    fp[base] = line[i - 1] !== 1 && fp[pb] ? fp[pb] : 0;
    for (let j = 1; j <= k; j++) {
      let v = 0;
      if (line[i - 1] !== 1) v += fp[pb + j];
      const b = clues[j - 1];
      if (i >= b) {
        let can = true;
        for (let t = i - b; t < i; t++) if (line[t] === 0) { can = false; break; }
        if (can) {
          if (i - b === 0) v += fp[j - 1];
          else if (line[i - b - 1] !== 1) v += fp[(i - b - 1) * STR + j - 1];
        }
      }
      fp[base + j] = v;
    }
  }
  const total = fp[n * STR + k];
  if (total === 0) return false;
  for (let j = 0; j <= k; j++) fs[n * STR + j] = j === 0 ? 1 : 0;
  for (let i = n - 1; i >= 0; i--) {
    const base = i * STR, nb = (i + 1) * STR;
    fs[base] = line[i] !== 1 && fs[nb] ? fs[nb] : 0;
    for (let j = 1; j <= k; j++) {
      let v = 0;
      if (line[i] !== 1) v += fs[nb + j];
      const b = clues[k - j];
      if (i + b <= n) {
        let can = true;
        for (let t = i; t < i + b; t++) if (line[t] === 0) { can = false; break; }
        if (can) {
          if (i + b === n) v += fs[n * STR + j - 1];
          else if (line[i + b] !== 1) v += fs[(i + b + 1) * STR + j - 1];
        }
      }
      fs[base + j] = v;
    }
  }
  for (let i = 0; i < n; i++) {
    if (line[i] === 1) { out[i] = 1; continue; }
    if (line[i] === 0) { out[i] = 0; continue; }
    let num = 0;
    for (let j = 0; j < k; j++) {
      const b = clues[j];
      for (let s = Math.max(0, i - b + 1); s <= i && s + b <= n; s++) {
        let can = true;
        for (let t = s; t < s + b; t++) if (line[t] === 0) { can = false; break; }
        if (!can) continue;
        const before = s === 0 ? fp[j] : (line[s - 1] !== 1 ? fp[(s - 1) * STR + j] : 0);
        const after = s + b === n ? fs[n * STR + k - j - 1]
          : (line[s + b] !== 1 ? fs[(s + b + 1) * STR + k - j - 1] : 0);
        num += before * after;
      }
    }
    out[i] = num / total;
  }
  return true;
}

// Best-guess grid from a partially solved state: known cells kept, each
// unknown cell filled when its row marginal is >= 0.5. Always a valid
// format grid, even if it does not satisfy the clues.
function guessGrid(puz, grid) {
  const { W, H, rows } = puz;
  const out = grid.slice();
  const tmp = new Float64Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) lineBuf[x] = grid[y * W + x];
    if (!lineMarginals(lineBuf, W, rows[y], rows[y].length, tmp)) {
      for (let x = 0; x < W; x++) if (out[y * W + x] === -1) out[y * W + x] = 0;
      continue;
    }
    for (let x = 0; x < W; x++) if (out[y * W + x] === -1) out[y * W + x] = tmp[x] >= 0.5 ? 1 : 0;
  }
  return out;
}

// ------------------------------------------------------------ per puzzle
function solveOne(puz) {
  const { W, H } = puz;
  const stats = { prop: 0, nodes: 0, probeCalls: 0 };
  const root = new Int8Array(W * H).fill(-1);
  if (!propagate(puz, root, stats, null, null)) return new Int8Array(W * H).fill(0);
  if (countUnknown(root) === 0) return root;

  // Phase A — plain DFS, small work budget. This alone solves the small
  // puzzles and one medium puzzle (see STUDY.md).
  const stA = { prop: 0, nodes: 0, probeCalls: 0 };
  const a = dfs(puz, root.slice(), stA, 400, null, null);
  if (a) return a;

  // Phase B — full probing, but only for puzzles up to ~2500 cells and
  // only if the first round proves it pays (forces >= 1.5% of unknowns).
  // On the practice set this is what cracks the remaining medium puzzle;
  // on the 60-70 puzzles probing forces ~0% and is abandoned after round 1.
  if (W * H <= 2500) {
    const g = root.slice();
    const unk0 = countUnknown(g);
    const forced1 = probeRound(puz, g, stats);
    if (forced1 > 0 && forced1 * 1000 >= unk0 * 15) {
      if (!propagate(puz, g, stats, null, null)) return guessGrid(puz, root);
      for (let round = 1; round < 40; round++) {
        if (countUnknown(g) === 0) return g;
        const f = probeRound(puz, g, stats);
        if (f <= 0) break;
        if (!propagate(puz, g, stats, null, null)) return guessGrid(puz, root);
      }
      if (countUnknown(g) === 0) return g;
      const stB = { prop: 0, nodes: 0, probeCalls: 0 };
      const b = dfs(puz, g, stB, 3000, null, null);
      if (b) return b;
      return guessGrid(puz, g);
    }
  }
  return guessGrid(puz, root);
}

// ------------------------------------------------------------------- main
const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(IN).sort()) {
  const puz = parsePuzzle(readFileSync(join(IN, id, 'puzzle.txt'), 'utf8'));
  const grid = solveOne(puz);
  const rows = [];
  for (let y = 0; y < puz.H; y++) {
    let s = '';
    for (let x = 0; x < puz.W; x++) s += grid[y * puz.W + x] === 1 ? '#' : '.';
    rows.push(s);
  }
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), rows.join('\n') + '\n');
}
