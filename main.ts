// main.ts — a Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261206.
//
// Herbert Kociemba's two-phase algorithm, implemented from scratch in plain
// JavaScript (this file is run as main.ts by Node 22, which strips types; it
// uses no TypeScript-only syntax, no imports beyond node:fs and node:path).
//
// How it works:
//   Phase 1 searches for a short sequence that brings the cube into the
//   subgroup H = <U, D, R2, L2, F2, B2> (all corners and edges oriented, the
//   four middle-slice edges in the middle slice), guided by two combined
//   pruning tables (twist+slice, flip+slice). Phase 2 then solves inside H
//   with the ten moves U, U2, U', D, D2, D', R2, L2, F2, B2, guided by two
//   more pruning tables (corner permutation + middle-slice permutation +
//   parity, and the same for the edges). The search is iterative deepening
//   over the phase-1 depth; it keeps the shortest solution it finds.
//
// Determinism: the search is cut off by a fixed node count, never by the
// wall clock, and it uses no randomness and no network, so two runs write
// the same bytes. The first solution is always found (the node budget only
// starts counting once a solution exists), so every cube is answered.
//
// Usage (as the kit runs it): node main.ts, with MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR set (defaults /input and /output). Each instance is
// <id>/cube.txt, a 54-letter facelet string; the answer is written as
// <id>/solution.txt, moves separated by spaces in the half-turn metric.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- the cube
//
// Faces in Kociemba's order: U, R, F, D, L, B. A facelet string holds 54
// letters, nine per face, read row by row as the face is seen from outside
// (U up for the side faces, F at the bottom of U's picture and at the top
// of D's). Each letter names the face whose centre colour the facelet has.
//
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR, numbered in that order. A cubie cube is
// cp/co (corners) and ep/eo (edges): cp[i] is the cubie at position i, co[i]
// its orientation (0, 1 or 2; 0 when its U/D colour is on the U/D face),
// and likewise for the edges (orientation 0 or 1).

const FACES = 'URFDLB';

// Facelet indices of each corner position, in the order [U/D facelet, then
// the other two clockwise as seen from outside the corner]; and of each
// edge position, [first facelet, second facelet].
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six clockwise quarter turns, as cubie permutations and orientation
// changes (Kociemba's tables): for a move m, the cubie now at position `to`
// is the one that was at m.cp[to] / m.ep[to], twisted by m.co[to] / m.eo[to].
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// A move number is face * 3 + power: power 0 a quarter turn, 1 a half turn,
// 2 a counter-clockwise quarter turn. The name of move m.
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

function newCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function resetCube(c) {
  for (let i = 0; i < 8; i++) { c.cp[i] = i; c.co[i] = 0; }
  for (let i = 0; i < 12; i++) { c.ep[i] = i; c.eo[i] = 0; }
}

// Scratch arrays so applying a turn allocates nothing.
const _cp = new Array(8);
const _co = new Array(8);
const _ep = new Array(12);
const _eo = new Array(12);

/** Applies one clockwise quarter turn of face f (0..5) to the cube, in place. */
function turnFace(c, f) {
  const m = BASIC[f];
  for (let to = 0; to < 8; to++) {
    const from = m.cp[to];
    _cp[to] = c.cp[from];
    _co[to] = (c.co[from] + m.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = m.ep[to];
    _ep[to] = c.ep[from];
    _eo[to] = (c.eo[from] + m.eo[to]) % 2;
  }
  for (let i = 0; i < 8; i++) { c.cp[i] = _cp[i]; c.co[i] = _co[i]; }
  for (let i = 0; i < 12; i++) { c.ep[i] = _ep[i]; c.eo[i] = _eo[i]; }
}

/** Applies move number m to the cube, in place. */
function applyMove(c, m) {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) turnFace(c, f);
}

/** Applies a list of move numbers to a cube, in place. */
function applyMoves(c, moves) {
  for (const m of moves) applyMove(c, m);
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

/** The facelet string of a cubie cube. */
function toFacelets(c) {
  const out = new Array(54);
  for (let f = 0; f < 6; f++) out[f * 9 + 4] = FACES[f];
  for (let i = 0; i < 8; i++)
    for (let n = 0; n < 3; n++)
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++)
    for (let n = 0; n < 2; n++)
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

/** The cubie cube a facelet string names, or null when it names no cube. */
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let f = 0; f < 6; f++) if (s[f * 9 + 4] !== FACES[f]) return null;
  const c = newCube();
  const seenC = new Array(8).fill(false);
  for (let i = 0; i < 8; i++) {
    let ori = -1;
    for (let k = 0; k < 3; k++) {
      const ch = s[CORNER_FACELET[i][k]];
      if (ch === 'U' || ch === 'D') { ori = k; break; }
    }
    if (ori < 0) return null;
    const col0 = s[CORNER_FACELET[i][ori]];
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let t = 0; t < 8; t++)
      if (CORNER_COLOR[t][0] === col0 && CORNER_COLOR[t][1] === col1 && CORNER_COLOR[t][2] === col2) { j = t; break; }
    if (j < 0 || seenC[j]) return null;
    seenC[j] = true;
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Array(12).fill(false);
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = -1;
    let o = 0;
    for (let t = 0; t < 12; t++)
      if (EDGE_COLOR[t][0] === a && EDGE_COLOR[t][1] === b) { j = t; break; }
    if (j < 0) {
      for (let t = 0; t < 12; t++)
        if (EDGE_COLOR[t][0] === b && EDGE_COLOR[t][1] === a) { j = t; break; }
      o = 1;
    }
    if (j < 0 || seenE[j]) return null;
    seenE[j] = true;
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---------------------------------------------------------------- combinatorics

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = Array.from({ length: 13 }, () => new Array(13).fill(0));
for (let n = 0; n <= 12; n++) {
  CNK[n][0] = 1;
  CNK[n][n] = 1;
  for (let k = 1; k < n; k++) CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
}

/** Rank of a sorted list of k positions chosen from n (0-based). */
function combRank(pos) {
  let r = 0;
  for (let i = 0; i < pos.length; i++) r += CNK[pos[i]][i + 1];
  return r;
}

/** The sorted list of k positions of rank r chosen from n. */
function combUnrank(r, k, n) {
  const pos = new Array(k);
  for (let i = k - 1; i >= 0; i--) {
    let p = i;
    while (p + 1 < n && CNK[p + 1][i + 1] <= r) p++;
    pos[i] = p;
    r -= CNK[p][i + 1];
  }
  return pos;
}

/** Lehmer rank of a permutation of 0..m-1. */
function permRank(a) {
  let r = 0;
  for (let i = 0; i < a.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) smaller++;
    r += smaller * FACT[a.length - 1 - i];
  }
  return r;
}

/** The permutation of 0..m-1 of Lehmer rank r. */
function permUnrank(r, m) {
  const avail = Array.from({ length: m }, (_, i) => i);
  const a = new Array(m);
  for (let i = 0; i < m; i++) {
    const f = FACT[m - 1 - i];
    const k = (r / f) | 0;
    r -= k * f;
    a[i] = avail.splice(k, 1)[0];
  }
  return a;
}

/**
 * Rank of a sorted list of k positions chosen from n, counted from the end
 * of the range: the rank of the mirrored set {n - 1 - p}. The middle-slice
 * edges sit at the last four positions when solved, so with this counting
 * the solved combination ranks 0 — which the phase-2 tables rely on (a
 * state in H has its middle edges there, so its FRtoBR value is just the
 * permutation of those four edges, 0..23).
 */
function combRankEnd(pos, n) {
  const mirrored = pos.map((p) => n - 1 - p).sort((a, b) => a - b);
  return combRank(mirrored);
}

/** The sorted list of k positions of rank r chosen from n, counted from the end. */
function combUnrankEnd(r, k, n) {
  return combUnrank(r, k, n).map((p) => n - 1 - p).sort((a, b) => a - b);
}

// ---------------------------------------------------------------- coordinates
//
// Each coordinate is a number that names one aspect of the cube, with
// get(cube) and set(cube, value) (set writes a representative cube: the
// named aspect as given, everything else solved). The move tables are built
// from these by applying each move to each representative.

const N_TWIST = 2187; // 3^7 corner orientations
const N_FLIP = 2048; // 2^11 edge orientations
const N_SLICE = 495; // C(12,4) positions of the middle-slice edges
const N_FRTOBR = 11880; // 495 * 4! middle-slice edges: position and order
const N_URFTODLF = 20160; // C(8,6) * 6! corners URF..DLF: position and order
const N_URTODF = 20160; // C(8,6) * 6! edges UR..DF, inside the subgroup H
const N_URTOUL = 1320; // C(12,3) * 3! edges UR, UF, UL
const N_UBTODF = 1320; // C(12,3) * 3! edges UB, DR, DF

function twistGet(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + c.co[i];
  return v;
}
function twistSet(c, v) {
  resetCube(c);
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = v % 3;
    sum += c.co[i];
    v = (v / 3) | 0;
  }
  c.co[7] = (3 - (sum % 3)) % 3;
}

function flipGet(c) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + c.eo[i];
  return v;
}
function flipSet(c, v) {
  resetCube(c);
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = v % 2;
    sum += c.eo[i];
    v = (v / 2) | 0;
  }
  c.eo[11] = sum % 2;
}

// Positions of the middle-slice edges (FR, FL, BL, BR: cubies 8..11).
function slicePositions(c) {
  const pos = [];
  for (let j = 0; j < 12; j++) if (c.ep[j] >= 8) pos.push(j);
  return pos;
}
function sliceGet(c) {
  return combRankEnd(slicePositions(c), 12);
}
function sliceSet(c, v) {
  resetCube(c);
  const pos = combUnrankEnd(v, 4, 12);
  const used = new Array(12).fill(false);
  for (let k = 0; k < 4; k++) { c.ep[pos[k]] = 8 + k; used[pos[k]] = true; }
  // Fill the remaining positions with edges 0..7 in order.
  let e = 0;
  for (let j = 0; j < 12; j++) if (!used[j]) c.ep[j] = e++;
}

function frtobrGet(c) {
  const pos = [];
  const val = [];
  for (let j = 0; j < 12; j++) if (c.ep[j] >= 8) { pos.push(j); val.push(c.ep[j] - 8); }
  return combRankEnd(pos, 12) * 24 + permRank(val);
}
function frtobrSet(c, v) {
  resetCube(c);
  const perm = permUnrank(v % 24, 4);
  const pos = combUnrankEnd((v / 24) | 0, 4, 12);
  const used = new Array(12).fill(false);
  for (let k = 0; k < 4; k++) { c.ep[pos[k]] = 8 + perm[k]; used[pos[k]] = true; }
  let e = 0;
  for (let j = 0; j < 12; j++) if (!used[j]) c.ep[j] = e++;
}

function urftodlfGet(c) {
  const pos = [];
  const val = [];
  for (let j = 0; j < 8; j++) if (c.cp[j] <= 5) { pos.push(j); val.push(c.cp[j]); }
  return combRank(pos) * 720 + permRank(val);
}
function urftodlfSet(c, v) {
  resetCube(c);
  const perm = permUnrank(v % 720, 6);
  const pos = combUnrank((v / 720) | 0, 6, 8);
  const used = new Array(8).fill(false);
  for (let k = 0; k < 6; k++) { c.cp[pos[k]] = perm[k]; used[pos[k]] = true; }
  let e = 6;
  for (let j = 0; j < 8; j++) if (!used[j]) c.cp[j] = e++;
}

// Only valid inside the subgroup H, where edges UR..DF sit in the eight
// U/D edge positions (so the combination is over 8 positions, not 12).
function urtodfGet(c) {
  const pos = [];
  const val = [];
  for (let j = 0; j < 12; j++) if (c.ep[j] <= 5) { pos.push(j); val.push(c.ep[j]); }
  return combRank(pos) * 720 + permRank(val);
}
function urtodfSet(c, v) {
  resetCube(c);
  const perm = permUnrank(v % 720, 6);
  const pos = combUnrank((v / 720) | 0, 6, 8);
  const used = new Array(12).fill(false);
  for (let k = 0; k < 6; k++) { c.ep[pos[k]] = perm[k]; used[pos[k]] = true; }
  let e = 6;
  for (let j = 0; j < 8; j++) if (!used[j]) c.ep[j] = e++;
  e = 8;
  for (let j = 8; j < 12; j++) c.ep[j] = e++;
}

function urtoulGet(c) {
  const pos = [];
  const val = [];
  for (let j = 0; j < 12; j++) if (c.ep[j] <= 2) { pos.push(j); val.push(c.ep[j]); }
  return combRank(pos) * 6 + permRank(val);
}
function urtoulSet(c, v) {
  resetCube(c);
  const perm = permUnrank(v % 6, 3);
  const pos = combUnrank((v / 6) | 0, 3, 12);
  const used = new Array(12).fill(false);
  for (let k = 0; k < 3; k++) { c.ep[pos[k]] = perm[k]; used[pos[k]] = true; }
  let e = 3;
  for (let j = 0; j < 12; j++) if (!used[j]) c.ep[j] = e++;
}

function ubtodfGet(c) {
  const pos = [];
  const val = [];
  for (let j = 0; j < 12; j++) if (c.ep[j] >= 3 && c.ep[j] <= 5) { pos.push(j); val.push(c.ep[j] - 3); }
  return combRank(pos) * 6 + permRank(val);
}
function ubtodfSet(c, v) {
  resetCube(c);
  const perm = permUnrank(v % 6, 3);
  const pos = combUnrank((v / 6) | 0, 3, 12);
  const used = new Array(12).fill(false);
  for (let k = 0; k < 3; k++) { c.ep[pos[k]] = 3 + perm[k]; used[pos[k]] = true; }
  let e = 0;
  for (let j = 0; j < 12; j++) {
    if (!used[j]) {
      while (e >= 3 && e <= 5) e++;
      c.ep[j] = e++;
    }
  }
}

/** Parity (0 even, 1 odd) of the corner permutation. */
function cornerParity(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--)
    for (let j = i - 1; j >= 0; j--)
      if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables

// Move tables: table[coord * 18 + move] is the coordinate after the move.
// A quarter turn is an odd permutation, a half turn even, so the corner
// parity flips on every move but a half turn.
const parityAfter = (parity, m) => parity ^ (m % 3 === 1 ? 0 : 1);

/** Builds a move table for one coordinate. `which` lists the move numbers
 *  whose entries are filled (the rest stay 0, unused): all 18 for the
 *  full-group coordinates, the ten phase-2 moves for URtoDF, whose
 *  representatives only stay in range under those. */
function buildMoveTable(size, set, get, which) {
  const table = new Int32Array(size * 18);
  const wanted = new Uint8Array(18);
  for (const m of which) wanted[m] = 1;
  const cube = newCube();
  for (let i = 0; i < size; i++) {
    set(cube, i);
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 3; k++) {
        turnFace(cube, f);
        const m = f * 3 + k;
        if (wanted[m]) table[i * 18 + m] = get(cube);
      }
      turnFace(cube, f); // a fourth quarter turn restores the representative
    }
  }
  return table;
}

/** Breadth-first pruning table: dist[i] is the fewest of `moves` that
 *  reach coordinate i from 0. `next(i, m)` is the successor coordinate. */
function buildPruning(size, moves, next) {
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = dist[i];
    for (let k = 0; k < moves.length; k++) {
      const j = next(i, moves[k]);
      if (dist[j] === 255) {
        dist[j] = d + 1;
        queue[tail++] = j;
      }
    }
  }
  return dist;
}

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const ALL_MOVES = Array.from({ length: 18 }, (_, m) => m);

// The moves allowed after a move of face f: never the same face twice
// running, and opposite faces only in the order U D, R L, F B.
function nextMoves(moves, last) {
  const out = [];
  for (const m of moves) {
    const f = (m / 3) | 0;
    if (last === 6 || (f !== last && f !== last - 3)) out.push(m);
  }
  return Int8Array.from(out);
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => nextMoves(ALL_MOVES, last));
const NEXT2 = Array.from({ length: 7 }, (_, last) => nextMoves(MOVES2, last));
const IS_PHASE2 = new Uint8Array(18);
for (const m of MOVES2) IS_PHASE2[m] = 1;

let TWIST_MOVE;
let FLIP_MOVE;
let SLICE_MOVE;
let FRTOBR_MOVE;
let CORNER_MOVE;
let EDGE_MOVE;
let UL_MOVE;
let UB_MOVE;
let MERGE; // [urtoul * 336 + ubtodf] -> urtodf, for states in H
let SLICE_TWIST; // [(twist * 495 + slice)] phase-1 distance
let SLICE_FLIP; // [(flip * 495 + slice)] phase-1 distance
let SLICE_CORNER; // [((corner * 24 + slice2) * 2 + parity)] phase-2 distance
let SLICE_EDGE; // [((edge * 24 + slice2) * 2 + parity)] phase-2 distance

function buildTables() {
  TWIST_MOVE = buildMoveTable(N_TWIST, twistSet, twistGet, ALL_MOVES);
  FLIP_MOVE = buildMoveTable(N_FLIP, flipSet, flipGet, ALL_MOVES);
  SLICE_MOVE = buildMoveTable(N_SLICE, sliceSet, sliceGet, ALL_MOVES);
  FRTOBR_MOVE = buildMoveTable(N_FRTOBR, frtobrSet, frtobrGet, ALL_MOVES);
  CORNER_MOVE = buildMoveTable(N_URFTODLF, urftodlfSet, urftodlfGet, ALL_MOVES);
  EDGE_MOVE = buildMoveTable(N_URTODF, urtodfSet, urtodfGet, MOVES2);
  UL_MOVE = buildMoveTable(N_URTOUL, urtoulSet, urtoulGet, ALL_MOVES);
  UB_MOVE = buildMoveTable(N_UBTODF, ubtodfSet, ubtodfGet, ALL_MOVES);

  // Merging the two three-edge coordinates into URtoDF (both under 336 in
  // H, where the three edges sit in the eight U/D positions): decode both,
  // lay the six edges down, encode the result; -1 where they collide.
  MERGE = new Int32Array(336 * 336);
  const a = newCube();
  const b = newCube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      urtoulSet(a, x);
      ubtodfSet(b, y);
      // Lay the six edges down from scratch: edges 0..2 from a, 3..5 from
      // b; -1 where the two claim the same position (a pair no H-state has).
      const combined = new Array(12).fill(-1);
      let ok = true;
      for (let j = 0; j < 12; j++) if (a.ep[j] <= 2) combined[j] = a.ep[j];
      for (let j = 0; j < 12; j++) {
        if (b.ep[j] >= 3 && b.ep[j] <= 5) {
          if (combined[j] !== -1) { ok = false; break; }
          combined[j] = b.ep[j];
        }
      }
      if (!ok) { MERGE[x * 336 + y] = -1; continue; }
      let e = 6;
      for (let j = 0; j < 12; j++) if (combined[j] === -1) combined[j] = e++;
      a.ep = combined;
      MERGE[x * 336 + y] = urtodfGet(a);
    }
  }

  SLICE_TWIST = buildPruning(N_SLICE * N_TWIST, ALL_MOVES, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return TWIST_MOVE[twist * 18 + m] * N_SLICE + SLICE_MOVE[slice * 18 + m];
  });
  SLICE_FLIP = buildPruning(N_SLICE * N_FLIP, ALL_MOVES, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return FLIP_MOVE[flip * 18 + m] * N_SLICE + SLICE_MOVE[slice * 18 + m];
  });
  SLICE_CORNER = buildPruning(24 * N_URFTODLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice2 = ((i / 2) | 0) % 24;
    const corner = ((i / 2 / 24) | 0);
    return (CORNER_MOVE[corner * 18 + m] * 24 + FRTOBR_MOVE[slice2 * 18 + m]) * 2 + parityAfter(parity, m);
  });
  SLICE_EDGE = buildPruning(24 * N_URTODF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice2 = ((i / 2) | 0) % 24;
    const edge = ((i / 2 / 24) | 0);
    return (EDGE_MOVE[edge * 18 + m] * 24 + FRTOBR_MOVE[slice2 * 18 + m]) * 2 + parityAfter(parity, m);
  });
}

// ---------------------------------------------------------------- the search

// Search nodes spent improving after the first solution of a cube.
const IMPROVE_NODES = 20000000;
// The longest solution accepted (the house baseline's first solution is at
// most 22 moves; anything longer would score poorly anyway).
const MAX_LENGTH = 22;

/**
 * The shortest solution of `start` the search finds: an array of move
 * numbers, or null when none fits MAX_LENGTH. Phase 1 by iterative
 * deepening into the subgroup H, then for each phase-1 solution phase 2
 * inside the moves left. After the first solution it goes on for shorter
 * ones until `improveNodes` are spent (0 keeps just the first solution).
 */
function solveCube(start, improveNodes) {
  const flip0 = flipGet(start);
  const twist0 = twistGet(start);
  const fr0 = frtobrGet(start);
  const corner0 = urftodlfGet(start);
  const ul0 = urtoulGet(start);
  const ub0 = ubtodfGet(start);
  const parity0 = cornerParity(start);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = MAX_LENGTH + 1;
  let spent = 0;
  let limit = Infinity;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(SLICE_FLIP[flip * N_SLICE + slice], SLICE_TWIST[twist * N_SLICE + slice]);
  const dist2 = (edge, corner, slice2, parity) =>
    Math.max(
      SLICE_EDGE[(edge * 24 + slice2) * 2 + parity],
      SLICE_CORNER[(corner * 24 + slice2) * 2 + parity],
    );

  function phase2(depth, togo, edge, corner, slice2, parity, last) {
    if (++spent > limit) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(edge, corner, slice2, parity) === 0;
    if (dist2(edge, corner, slice2, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          EDGE_MOVE[edge * 18 + m],
          CORNER_MOVE[corner * 18 + m],
          FRTOBR_MOVE[slice2 * 18 + m],
          parityAfter(parity, m),
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let corner = corner0;
    let fr = fr0;
    let parity = parity0;
    let ul = ul0;
    let ub = ub0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      corner = CORNER_MOVE[corner * 18 + m];
      fr = FRTOBR_MOVE[fr * 18 + m];
      parity = parityAfter(parity, m);
      ul = UL_MOVE[ul * 18 + m];
      ub = UB_MOVE[ub * 18 + m];
    }
    const edge = MERGE[ul * 336 + ub];
    if (edge < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edge, corner, fr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, edge, corner, fr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (limit === Infinity) limit = spent + improveNodes;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, fr, last) {
    if (++spent > limit) {
      stop = true;
      return;
    }
    const slice = (fr / 24) | 0;
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0) {
        // A phase-1 solution ending in a phase-2 move was already tried
        // from its shorter prefix, which is in H too.
        if (depth === 0 || !IS_PHASE2[path[depth - 1]]) startPhase2(depth);
      }
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(
        depth + 1,
        togo - 1,
        FLIP_MOVE[flip * 18 + m],
        TWIST_MOVE[twist * 18 + m],
        FRTOBR_MOVE[fr * 18 + m],
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, fr0, 6);
  }
  return best;
}

// ---------------------------------------------------------------- driver

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveCube(cube, IMPROVE_NODES);
  // Belt and braces: only write a solution that really solves the cube.
  const check = fromFacelets(facelets);
  if (moves !== null) applyMoves(check, moves);
  const good = moves !== null && moves.length > 0 && isSolved(check);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), good ? moves.map(moveName).join(' ') + '\n' : '\n');
}
