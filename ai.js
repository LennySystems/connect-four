// Connect Four AI: negamax with alpha-beta pruning, run as a Web Worker.
"use strict";

const COLS = 7, ROWS = 6;
const ORDER = [3, 2, 4, 1, 5, 0, 6];          // center first: better moves first = more pruning
const WIN = 1000000;

// level -> how deep to search, and a time budget for iterative deepening
const HINT = { depth: 42, ms: 1000, noise: 0 };   // hints: about a second of full search for your side

const LEVELS = {
  1: { easy: true },                           // Easy: see easyMove() below
  2: { depth: 4, ms: 500, noise: 12 },         // Medium: never misses a one-move threat, plans a little
  3: { depth: 42, ms: 2500, noise: 0 },        // Hard: as deep as time allows
};

// Easy: most turns it searches 4 moves ahead with lots of randomness (enough to see an open three coming);
// on a "careless" turn it plays loosely: it may miss a win or a block and picks a random-ish move.
const EASY = { careless: 0.3, depth: 4, searchNoise: 40, takeWin: 0.85, block: 0.65, noise: 60 };

let b, h, nodes, deadline;                     // b[c * ROWS + r] flat board, h[c] = discs in column c

class Timeout extends Error {}

// Would player p win by having a disc at (c, r)?
function wins(c, r, p) {
  for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let n = 1;
    for (const s of [1, -1]) {
      let x = c + dc * s, y = r + dr * s;
      while (x >= 0 && x < COLS && y >= 0 && y < ROWS && b[x * ROWS + y] === p) {
        n++; x += dc * s; y += dr * s;
      }
    }
    if (n >= 4) return true;
  }
  return false;
}

// Score a position for player p: every window of four cells that only one side can still use.
function evaluate(p) {
  const q = 3 - p;
  let score = 0;
  for (let r = 0; r < ROWS; r++) {             // a small bonus for the center column
    const v = b[3 * ROWS + r];
    if (v) score += v === p ? 3 : -3;
  }
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const ec = c + dc * 3, er = r + dr * 3;
        if (ec >= COLS || er < 0 || er >= ROWS) continue;
        let mine = 0, theirs = 0;
        for (let i = 0; i < 4; i++) {
          const v = b[(c + dc * i) * ROWS + r + dr * i];
          if (v === p) mine++; else if (v === q) theirs++;
        }
        if (mine && theirs) continue;          // blocked window: nobody can win here
        if (mine === 3) score += 50; else if (mine === 2) score += 10; else if (mine === 1) score += 1;
        if (theirs === 3) score -= 60; else if (theirs === 2) score -= 10; else if (theirs === 1) score -= 1;
      }
    }
  }
  return score;
}

// Best score player p can force from here, searching `depth` moves ahead.
function negamax(depth, alpha, beta, p, ply) {
  if ((++nodes & 4095) === 0 && Date.now() > deadline) throw new Timeout();

  // Can p win right now? Then that's the score (sooner wins score higher).
  for (const c of ORDER) {
    if (h[c] < ROWS && wins(c, h[c], p)) return WIN - ply;
  }
  if (h.every((x) => x === ROWS)) return 0;    // board full: draw
  if (depth === 0) return evaluate(p);

  let best = -Infinity;
  for (const c of ORDER) {
    if (h[c] === ROWS) continue;
    b[c * ROWS + h[c]] = p; h[c]++;            // try the move
    const score = -negamax(depth - 1, -beta, -alpha, 3 - p, ply + 1);
    h[c]--; b[c * ROWS + h[c]] = 0;            // take it back
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;                  // the opponent will never allow this line: prune
  }
  return best;
}

// Score every legal move at one depth.
function rootScores(depth, p) {
  const out = [];
  for (const c of ORDER) {
    if (h[c] === ROWS) continue;
    b[c * ROWS + h[c]] = p; h[c]++;
    const score = wins(c, h[c] - 1, p) ? WIN : -negamax(depth - 1, -Infinity, Infinity, 3 - p, 1);
    h[c]--; b[c * ROWS + h[c]] = 0;
    out.push({ col: c, score });
  }
  return out;
}

function easyMove(me) {
  if (Math.random() >= EASY.careless) {
    const scores = rootScores(EASY.depth, me);
    scores.forEach((s) => { if (Math.abs(s.score) < WIN - 42) s.score += Math.random() * EASY.searchNoise; });
    scores.sort((x, y) => y.score - x.score);
    return scores[0].col;
  }
  const legal = ORDER.filter((c) => h[c] < ROWS);
  const winning = legal.filter((c) => wins(c, h[c], me));
  if (winning.length && Math.random() < EASY.takeWin) return winning[0];
  const blocking = legal.filter((c) => wins(c, h[c], 3 - me));
  if (blocking.length && Math.random() < EASY.block) return blocking[0];
  // It "didn't see" the threat: leave the blocking columns out, or its scoring would block anyway.
  const pool = legal.filter((c) => !blocking.includes(c));
  const choices = pool.length ? pool : legal;
  // Score each move by the position it leaves (one move ahead), plus plenty of noise.
  let best = choices[0], bestScore = -Infinity;
  for (const c of choices) {
    b[c * ROWS + h[c]] = me; h[c]++;
    const score = evaluate(me) + Math.random() * EASY.noise;
    h[c]--; b[c * ROWS + h[c]] = 0;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

function choose(board, level, me) {
  const cfg = level === "hint" ? HINT : (LEVELS[level] || LEVELS[2]);
  b = new Int8Array(COLS * ROWS);
  h = new Int8Array(COLS);
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      b[c * ROWS + r] = board[c][r];
      if (board[c][r]) h[c] = r + 1;
    }
  }
  if (cfg.easy) { nodes = 0; deadline = Infinity; return { col: easyMove(me), depth: EASY.depth, nodes }; }

  nodes = 0;
  deadline = Date.now() + cfg.ms;
  let scores = null, reached = 0;
  // Iterative deepening: search 1, 2, 3 ... moves ahead; keep the deepest search that finished in time.
  for (let d = 1; d <= cfg.depth; d++) {
    try {
      scores = rootScores(d, me);
      reached = d;
    } catch (e) {
      if (e instanceof Timeout) break;
      throw e;
    }
    if (scores.some((s) => s.score >= WIN - 42)) break;       // found a forced win
    if (scores.every((s) => s.score <= -(WIN - 42))) break;   // every move loses anyway
  }

  if (cfg.noise) scores.forEach((s) => { if (Math.abs(s.score) < WIN - 42) s.score += Math.random() * cfg.noise; });
  scores.sort((x, y) => y.score - x.score);
  return { col: scores[0].col, depth: reached, nodes };
}

self.onmessage = (e) => {
  const { id, board, level, me, hint } = e.data;
  self.postMessage({ id, hint, ...choose(board, hint ? "hint" : level, me) });
};
