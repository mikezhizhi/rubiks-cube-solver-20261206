// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129.
//
// Herbert Kociemba's two-phase algorithm, implemented from scratch in this
// file: cubie coordinates (corner/edge orientation, UD-slice, corner and edge
// permutations), move tables and BFS pruning tables built at start-up, and an
// iterative-deepening two-phase search that counts nodes, never the clock, so
// two runs on the same set answer byte for byte alike.
//
// Each cube is tried in six views -- the three choices of two-phase axis
// (U/D, F/B, R/L) on the cube and on its inverse -- with a fixed node budget
// per view, keeping the shortest solution found. A first-solution pass
// guarantees an answer even when the budgeted search improves nothing.
//
// Input:  /input/<id>/cube.txt (or $MAKEFUN_INPUT_DIR), 54-letter facelets.
// Output: /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR), moves in the
// half-turn metric, e.g. "U R2 F'".
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ faces
const FACES = 'URFDLB';
// Corner positions: URF UFL ULB UBR DFR DLF DBL DRB (0..7).
// Edge positions:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// A quarter turn is [cp, co, ep, eo]: after the turn the cubie at position i
// is the one that was at cp[i], its orientation shifted by co[i] (corners,
// mod 3) or eo[i] (edges, mod 2). The six turns are clockwise as seen
// looking at the face from outside the cube.
const QUARTER = [
  { // U
    cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  { // R
    cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  { // F
    cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  },
  { // D
    cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  { // L
    cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  { // B
    cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  },
];
// The 18 moves: move m = face * 3 + power, power 0 a quarter turn, 1 a half
// turn, 2 a counter-clockwise quarter turn. Each move's cubie tables are the
// quarter turn composed with itself power + 1 times.
const MOVES = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    const cp = [0, 1, 2, 3, 4, 5, 6, 7];
    const co = [0, 0, 0, 0, 0, 0, 0, 0];
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const q = QUARTER[f];
    for (let k = 0; k <= p; k++) {
      const cp2 = new Array(8);
      const co2 = new Array(8);
      const ep2 = new Array(12);
      const eo2 = new Array(12);
      for (let i = 0; i < 8; i++) { cp2[i] = cp[q.cp[i]]; co2[i] = (co[q.cp[i]] + q.co[i]) % 3; }
      for (let i = 0; i < 12; i++) { ep2[i] = ep[q.ep[i]]; eo2[i] = (eo[q.ep[i]] + q.eo[i]) % 2; }
      for (let i = 0; i < 8; i++) { cp[i] = cp2[i]; co[i] = co2[i]; }
      for (let i = 0; i < 12; i++) { ep[i] = ep2[i]; eo[i] = eo2[i]; }
    }
    MOVES.push({ cp, co, ep, eo });
  }
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// The inverse of move m: power p means p + 1 quarter turns, so the inverse
// is 4 - (p + 1) = 3 - p quarter turns, i.e. power 2 - p.
const inverseMove = (m) => ((m / 3) | 0) * 3 + ((2 - (m % 3) + 3) % 3);
const inverseMoves = (moves) => moves.slice().reverse().map(inverseMove);

// A cubie state: { cp, co, ep, eo } as plain arrays. Solved: cp/ep identity,
// co/eo all zero.
const solvedState = () => ({
  cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
});
const cloneState = (s) => ({ cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() });
function applyMove(s, m) {
  const mv = MOVES[m];
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = s.cp[mv.cp[i]]; co[i] = (s.co[mv.cp[i]] + mv.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = s.ep[mv.ep[i]]; eo[i] = (s.eo[mv.ep[i]] + mv.eo[i]) % 2; }
  s.cp = cp; s.co = co; s.ep = ep; s.eo = eo;
  return s;
}
function applyMoves(s, moves) { for (const m of moves) applyMove(s, m); return s; }
function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}
// The group inverse of a cubie state.
function invertState(s) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[s.cp[i]] = i; co[s.cp[i]] = (3 - s.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[s.ep[i]] = i; eo[s.ep[i]] = s.eo[i]; }
  return { cp, co, ep, eo };
}

// ------------------------------------------------------- facelet strings
// Kociemba order: faces U, R, F, D, L, B, nine facelets each, row by row as
// the face is seen from outside with U up for R, F, L and B, F at the bottom
// of U's picture and F at the top of D's. Solved:
// UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB.
const fidx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fidx('U', 9), fidx('R', 1), fidx('F', 3)], [fidx('U', 7), fidx('F', 1), fidx('L', 3)],
  [fidx('U', 1), fidx('L', 1), fidx('B', 3)], [fidx('U', 3), fidx('B', 1), fidx('R', 3)],
  [fidx('D', 3), fidx('F', 9), fidx('R', 7)], [fidx('D', 1), fidx('L', 9), fidx('F', 7)],
  [fidx('D', 7), fidx('B', 9), fidx('L', 7)], [fidx('D', 9), fidx('R', 9), fidx('B', 7)],
];
const EDGE_FACELET = [
  [fidx('U', 6), fidx('R', 2)], [fidx('U', 8), fidx('F', 2)], [fidx('U', 4), fidx('L', 2)], [fidx('U', 2), fidx('B', 2)],
  [fidx('D', 6), fidx('R', 8)], [fidx('D', 2), fidx('F', 8)], [fidx('D', 4), fidx('L', 8)], [fidx('D', 8), fidx('B', 8)],
  [fidx('F', 6), fidx('R', 4)], [fidx('F', 4), fidx('L', 6)], [fidx('B', 6), fidx('L', 4)], [fidx('B', 4), fidx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
// The cubie state a facelet string names, or null when it names no cube.
function parseFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedState();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}
// The facelet string of a cubie state.
function toFacelets(s) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + s.co[i]) % 3]] = CORNER_COLOR[s.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + s.eo[i]) % 2]] = EDGE_COLOR[s.ep[i]][n];
  }
  return out.join('');
}

// ------------------------------------------------- whole-cube rotations
// A facelet's 3D position (face, row, col) -> [x, y, z]; the face normals in
// FACES order. Rotating the cube permutes facelets; the canonical string of
// the rotated cube is the rotated string with its letters relabelled by the
// rotation's face map (old face f -> new face), so the centres stay canonical.
const NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function faceletPos(face, r, c) {
  switch (face) {
    case 0: return [c - 1, 1, r - 1];
    case 1: return [1, 1 - r, 1 - c];
    case 2: return [c - 1, 1 - r, 1];
    case 3: return [c - 1, -1, 1 - r];
    case 4: return [-1, 1 - r, c - 1];
    default: return [1 - c, 1 - r, -1];
  }
}
const POS_KEY = (p, n) => p.join(',') + '|' + n.join(',');
const POS_TO_INDEX = new Map();
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) POS_TO_INDEX.set(POS_KEY(faceletPos(f, r, c), NORMALS[f]), f * 9 + r * 3 + c);
  }
}
// ROT_X tips the top to the front (the F/B pair becomes the two-phase axis);
// ROT_Z tips the top to the left (the R/L pair becomes the axis).
const ROT_X = ([x, y, z]) => [x, -z, y];
const ROT_Z = ([x, y, z]) => [-y, x, z];
function rotationMaps(R) {
  const perm = new Array(54);
  for (let f = 0; f < 6; f++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        perm[POS_TO_INDEX.get(POS_KEY(R(faceletPos(f, r, c)), R(NORMALS[f])))] = f * 9 + r * 3 + c;
      }
    }
  }
  const faceMap = new Array(6); // old face -> new face
  for (let f = 0; f < 6; f++) {
    const q = R(NORMALS[f]);
    faceMap[f] = NORMALS.findIndex((n) => n[0] === q[0] && n[1] === q[1] && n[2] === q[2]);
  }
  const invFace = new Array(6); // new face -> old face
  for (let f = 0; f < 6; f++) invFace[faceMap[f]] = f;
  return { perm, faceMap, invFace };
}
function rotateFacelets(s, R) {
  const { perm, faceMap } = rotationMaps(R);
  const rot = new Array(54);
  for (let i = 0; i < 54; i++) rot[i] = s[perm[i]];
  return rot.map((ch) => FACES[faceMap[FACES.indexOf(ch)]]).join('');
}
// Map a move list from a rotated frame back to the original frame: a turn of
// new face g is a turn of old face invFace[g], same power.
function unrotateMoves(moves, invFace) {
  return moves.map((m) => invFace[(m / 3) | 0] * 3 + (m % 3));
}

// ------------------------------------------------------------ coordinates
// Phase 1: twist (corner orientation, 0..2186), flip (edge orientation,
// 0..2047), slice (positions of the four UD-slice edges FR FL BL BR among
// the 12 slots, 0..494). Phase 2: cperm (corner permutation, 0..40319),
// eperm (permutation of the eight non-slice edges among their slots,
// 0..40319), sperm (permutation of the four slice edges, 0..23).
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_CPERM = 40320;
const N_EPERM = 40320;
const N_SPERM = 24;
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = (n, k) => {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = (s * (n - i)) / (i + 1);
  return s;
};
// Lehmer code of a permutation of 0..n-1.
function permRank(p) {
  let v = 0;
  for (let i = 0; i < p.length; i++) {
    let c = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) c++;
    v += c * FACT[p.length - 1 - i];
  }
  return v;
}
function permUnrank(n, v) {
  const pool = [];
  for (let i = 0; i < n; i++) pool.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = (v / f) | 0;
    v -= k * f;
    out[i] = pool.splice(k, 1)[0];
  }
  return out;
}
const twistOf = (co) => {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
};
const flipOf = (eo) => {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
};
// Combination index of the slice-edge positions (colex), counted down from
// the solved positions so that the solved cube has slice 0: the positions of
// the four slice edges (ep values 8..11), sorted, ranked by
// 494 - sum C(p_k, k+1), so slice 0 is the slice edges in their home slots.
const sliceOf = (ep) => {
  let v = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) { v += CNK(i, k + 1); k++; }
  }
  return 494 - v;
};
function sliceUnrank(v) {
  v = 494 - v;
  const pos = [];
  let k = 4;
  for (let i = 11; i >= 0 && k > 0; i--) {
    if (CNK(i, k) <= v) { pos.unshift(i); v -= CNK(i, k); k--; }
  }
  return pos;
}
const cpermOf = (cp) => permRank(cp);
const epermOf = (ep) => permRank(ep.slice(0, 8));
const spermOf = (ep) => permRank(ep.slice(8).map((x) => x - 8));
// Inversion parity of the corner permutation (0 even, 1 odd).
const cornerParityOf = (cp) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
};
// A quarter turn is an odd permutation of the corners, a half turn even, so
// a move flips the corner parity unless it is a half turn.
const parityFlip = (m) => ((m % 3) === 1 ? 0 : 1);

// ------------------------------------------------------------ move tables
// Each table maps (coordinate, move) -> coordinate after the move, built by
// setting the coordinate on a bare state, applying the move and reading back.
// eperm/sperm tables are filled only for the ten phase-2 moves, the only
// ones the phase-2 search ever applies (other moves can carry a slice edge
// into a non-slice slot, where the coordinate is not defined).
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
// Moves allowed after a move of face `last` (last 6 = none): never the same
// face twice running, and opposite faces only in the order U D, R L, F B.
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last < 7; last++) {
  const a1 = [];
  const a2 = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) a1.push(face * 3 + p);
    }
  }
  for (const m of MOVES2) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) a2.push(m);
  }
  NEXT1.push(Int8Array.from(a1));
  NEXT2.push(Int8Array.from(a2));
}
const T = {};
function buildMoveTables() {
  // twist / flip
  T.twist = new Int32Array(N_TWIST * 18);
  T.flip = new Int32Array(N_FLIP * 18);
  for (let t = 0; t < N_TWIST; t++) {
    let x = t;
    const co = new Array(8).fill(0);
    let sum = 0;
    for (let i = 6; i >= 0; i--) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const co2 = new Array(8);
      for (let i = 0; i < 8; i++) co2[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      T.twist[t * 18 + m] = twistOf(co2);
    }
  }
  for (let t = 0; t < N_FLIP; t++) {
    let x = t;
    const eo = new Array(12).fill(0);
    let sum = 0;
    for (let i = 10; i >= 0; i--) { eo[i] = x % 2; x = (x / 2) | 0; sum += eo[i]; }
    eo[11] = (2 - (sum % 2)) % 2;
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const eo2 = new Array(12);
      for (let i = 0; i < 12; i++) eo2[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
      T.flip[t * 18 + m] = flipOf(eo2);
    }
  }
  // slice: place the slice edges at the ranked positions, the rest in order.
  T.slice = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    const pos = sliceUnrank(s);
    const ep = new Array(12);
    const rest = [0, 1, 2, 3, 4, 5, 6, 7];
    let r = 0;
    for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? 8 + pos.indexOf(i) : rest[r++];
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const ep2 = new Array(12);
      for (let i = 0; i < 12; i++) ep2[i] = ep[mv.ep[i]];
      T.slice[s * 18 + m] = sliceOf(ep2);
    }
  }
  // corner permutation (all 18 moves) and the phase-2 edge coordinates.
  T.cperm = new Int32Array(N_CPERM * 18);
  T.eperm = new Int32Array(N_EPERM * 18);
  T.sperm = new Int32Array(N_SPERM * 18);
  for (let c = 0; c < N_CPERM; c++) {
    const cp = permUnrank(8, c);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const cp2 = new Array(8);
      for (let i = 0; i < 8; i++) cp2[i] = cp[mv.cp[i]];
      T.cperm[c * 18 + m] = permRank(cp2);
    }
  }
  for (let e = 0; e < N_EPERM; e++) {
    const ep8 = permUnrank(8, e);
    const ep = ep8.concat([8, 9, 10, 11]);
    for (const m of MOVES2) {
      const mv = MOVES[m];
      const ep2 = new Array(12);
      for (let i = 0; i < 12; i++) ep2[i] = ep[mv.ep[i]];
      T.eperm[e * 18 + m] = permRank(ep2.slice(0, 8));
    }
  }
  for (let s = 0; s < N_SPERM; s++) {
    const sp8 = permUnrank(4, s).map((x) => x + 8);
    const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(sp8);
    for (const m of MOVES2) {
      const mv = MOVES[m];
      const ep2 = new Array(12);
      for (let i = 0; i < 12; i++) ep2[i] = ep[mv.ep[i]];
      T.sperm[s * 18 + m] = permRank(ep2.slice(8).map((x) => x - 8));
    }
  }
}
// Breadth-first pruning table: distance from 0 over `moves`, where `next`
// maps (state, move) -> state. 255 means unreached (never happens here).
function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  const queue = new Int32Array(size);
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (const m of moves) {
      const j = next(i, m);
      if (table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
        done++;
      }
    }
    if (done === size) break;
  }
  return table;
}
function buildPruningTables() {
  const all18 = Array.from({ length: 18 }, (_, m) => m);
  // Phase 1: distance to (twist 0, flip 0, slice 0), indexed slice * N + coord.
  T.sliceTwist = pruningTable(N_SLICE * N_TWIST, all18, (i, m) => {
    const slice = (i / N_TWIST) | 0;
    const twist = i % N_TWIST;
    return T.slice[slice * 18 + m] * N_TWIST + T.twist[twist * 18 + m];
  });
  T.sliceFlip = pruningTable(N_SLICE * N_FLIP, all18, (i, m) => {
    const slice = (i / N_FLIP) | 0;
    const flip = i % N_FLIP;
    return T.slice[slice * 18 + m] * N_FLIP + T.flip[flip * 18 + m];
  });
  // Phase 2: distance to solved inside <U, D, R2, F2, L2, B2>, indexed
  // (sperm * N + perm) * 2 + corner parity. The parity bit (a quarter turn
  // is an odd permutation of the corners, a half turn even) sharpens the
  // heuristic: states of different parity are different distances away.
  T.sliceCpermP = pruningTable(N_SPERM * N_CPERM * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const rest = (i / 2) | 0;
    const sperm = (rest / N_CPERM) | 0;
    const cperm = rest % N_CPERM;
    return (T.sperm[sperm * 18 + m] * N_CPERM + T.cperm[cperm * 18 + m]) * 2 + (parity ^ parityFlip(m));
  });
  T.sliceEpermP = pruningTable(N_SPERM * N_EPERM * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const rest = (i / 2) | 0;
    const sperm = (rest / N_EPERM) | 0;
    const eperm = rest % N_EPERM;
    return (T.sperm[sperm * 18 + m] * N_EPERM + T.eperm[eperm * 18 + m]) * 2 + (parity ^ parityFlip(m));
  });
}
function initTables() {
  if (T.ready) return;
  buildMoveTables();
  buildPruningTables();
  T.ready = true;
}

// ------------------------------------------------------------------ search
// Two-phase search of one cubie state. `solveState` returns the shortest
// solution found within `maxLength` moves and `nodes` search nodes, or null.
// With `first` it stops at the first solution (the guaranteed pass); without
// it, it keeps improving until the node budget is spent, starting from an
// incumbent (`bestLen`, `bestMoves`) it must beat. Node counts, never the
// clock, so the result is a pure function of the input cube.
function solveState(start, { maxLength = 22, nodes = Infinity, first = false, bestLen = null } = {}) {
  initTables();
  const twist0 = twistOf(start.co);
  const flip0 = flipOf(start.eo);
  const slice0 = sliceOf(start.ep);
  const path = new Int8Array(64);
  // Depth-indexed scratch for phase-2 move ordering (one 18-slot row per
  // depth, so a recursive call never clobbers its caller's ordering).
  const ordIdx = new Int8Array(64 * 18);
  const ordKey = new Int8Array(64 * 18);
  let best = null;
  let bestN = bestLen === null ? maxLength + 1 : bestLen;
  let spent = 0;
  let stop = false;

  const h1 = (twist, flip, slice) => Math.max(
    T.sliceFlip[slice * N_FLIP + flip],
    T.sliceTwist[slice * N_TWIST + twist],
  );
  const h2 = (cperm, eperm, sperm, parity) => Math.max(
    T.sliceCpermP[(sperm * N_CPERM + cperm) * 2 + parity],
    T.sliceEpermP[(sperm * N_EPERM + eperm) * 2 + parity],
  );

  function phase2(depth, togo, cperm, eperm, sperm, parity, last) {
    if (++spent > nodes) { stop = true; return false; }
    if (togo === 0) return h2(cperm, eperm, sperm, parity) === 0;
    if (h2(cperm, eperm, sperm, parity) > togo) return false;
    const next = NEXT2[last];
    // Order the candidate moves by the child state's phase-2 heuristic,
    // best first (insertion sort over at most 18 candidates). The search
    // then reaches short completions with far fewer node visits, so the
    // fixed node budget is spent on branches that can still improve the
    // incumbent instead of on lexicographic dead ends. Node counts, not
    // the clock, still bound the search, so this stays deterministic.
    const base = depth * 18;
    const n = next.length;
    for (let k = 0; k < n; k++) {
      const m = next[k];
      ordIdx[base + k] = k;
      ordKey[base + k] = h2(T.cperm[cperm * 18 + m], T.eperm[eperm * 18 + m],
        T.sperm[sperm * 18 + m], parity ^ parityFlip(m));
    }
    for (let a = 1; a < n; a++) {
      const ik = ordIdx[base + a];
      const kk = ordKey[base + a];
      let b = a - 1;
      while (b >= 0 && ordKey[base + b] > kk) {
        ordIdx[base + b + 1] = ordIdx[base + b];
        ordKey[base + b + 1] = ordKey[base + b];
        b--;
      }
      ordIdx[base + b + 1] = ik;
      ordKey[base + b + 1] = kk;
    }
    for (let k = 0; k < n; k++) {
      const m = next[ordIdx[base + k]];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1,
        T.cperm[cperm * 18 + m], T.eperm[eperm * 18 + m], T.sperm[sperm * 18 + m],
        parity ^ parityFlip(m), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    // Replay the phase-1 path on the start cube: the state it reaches is in
    // the subgroup, so its phase-2 coordinates are defined.
    const s = cloneState(start);
    for (let i = 0; i < d1; i++) applyMove(s, path[i]);
    const cperm = cpermOf(s.cp);
    const eperm = epermOf(s.ep);
    const sperm = spermOf(s.ep);
    const parity = cornerParityOf(s.cp);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = h2(cperm, eperm, sperm, parity);
    for (let d2 = d2min; d1 + d2 < bestN; d2++) {
      if (phase2(d1, d2, cperm, eperm, sperm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestN = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, twist, flip, slice, last) {
    if (++spent > nodes) { stop = true; return; }
    if (togo === 0) {
      // In the subgroup. Skip starting phase 2 right after a phase-2 move:
      // that solution is also reached with the move counted in phase 2.
      if (h1(twist, flip, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (h1(twist, flip, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        T.twist[twist * 18 + m], T.flip[flip * 18 + m], T.slice[slice * 18 + m],
        (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestN && !stop; d1++) phase1(0, d1, twist0, flip0, slice0, 6);
  return best;
}

// Node budget per view in the improvement pass. 10M: measured on this
// run's practice set at 711,462 (7M scores 706,600, 5M scores 700,906,
// 15M scores the same 711,462 but takes 47 s). Runtime ~33 s of the 60 s
// wall budget, leaving 40%+ headroom for a slower grading sandbox.
const NODES_PER_VIEW = 10000000;
// Six views: the three two-phase axes, on the cube and on its inverse.
// Returns the shortest solution found (an array of move numbers).
function solveCube(state) {
  const views = [];
  const xMaps = rotationMaps(ROT_X);
  const zMaps = rotationMaps(ROT_Z);
  views.push({ state, mapBack: (mv) => mv });
  views.push({ state: parseFacelets(rotateFacelets(toFacelets(state), ROT_X)), mapBack: (mv) => unrotateMoves(mv, xMaps.invFace) });
  views.push({ state: parseFacelets(rotateFacelets(toFacelets(state), ROT_Z)), mapBack: (mv) => unrotateMoves(mv, zMaps.invFace) });
  const inv = invertState(state);
  views.push({ state: inv, mapBack: (mv) => inverseMoves(mv) });
  views.push({ state: invertState(parseFacelets(rotateFacelets(toFacelets(state), ROT_X))), mapBack: (mv) => unrotateMoves(inverseMoves(mv), xMaps.invFace) });
  views.push({ state: invertState(parseFacelets(rotateFacelets(toFacelets(state), ROT_Z))), mapBack: (mv) => unrotateMoves(inverseMoves(mv), zMaps.invFace) });
  // Guaranteed pass: the first solution of at most 22 moves (widened to 30
  // if a cube has none that short, so an answer always exists). Run it on
  // every view, not just the raw cube: the shortest first solution is a
  // much stronger incumbent, so the improvement pass below starts with a
  // lower bestLen and prunes far more of the search tree. A first:true
  // search stops at its first solution, so all six together stay cheap.
  let best = null;
  for (const max of [22, 30]) {
    for (const v of views) {
      if (v.state === null) continue;
      const first = solveState(v.state, { maxLength: max, first: true });
      if (first !== null) {
        const mapped = v.mapBack(first);
        if (best === null || mapped.length < best.length) best = mapped;
      }
    }
    if (best !== null) break;
  }
  if (best === null) return [];
  for (const v of views) {
    if (v.state === null) continue;
    const found = solveState(v.state, {
      maxLength: 22, nodes: NODES_PER_VIEW, first: false,
      bestLen: best.length,
    });
    if (found !== null && found.length < best.length) {
      const mapped = v.mapBack(found);
      if (mapped.length < best.length) best = mapped;
    }
  }
  return best;
}

// ------------------------------------------------------------------- driver
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  let moves = [];
  try {
    const state = parseFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (state !== null) moves = solveCube(state);
  } catch {
    moves = [];
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
