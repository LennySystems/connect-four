// Connect Four: board, rules, UI, saving and undo. The AI runs in a Web Worker (ai.js).
"use strict";

const COLS = 7, ROWS = 6;
const HUMAN = 1, AI = 2;                       // you are red, the AI is yellow
const COLOR = { 1: "red", 2: "yellow" };
const SAVE_KEY = "connect-four-v1";

const boardEl = document.getElementById("board");
const laneEl = document.getElementById("lane");
const statusEl = document.getElementById("status");
const announceEl = document.getElementById("announce");
const levelEl = document.getElementById("level");
const firstEl = document.getElementById("first");
const undoEl = document.getElementById("undo");
const hintEl = document.getElementById("hint");

// The game is the list of columns played, in order. Everything else is rebuilt from it.
let moves = [];
let first = HUMAN;                             // who moved first this game
// Derived state:
let board, turn, over, winCells, last;
let busy = false, gameId = 0, focusCol = 3, hintCol = -1;

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

// ---------- rules ----------

const emptyBoard = () => Array.from({ length: COLS }, () => Array(ROWS).fill(0));
const lowestFree = (c) => board[c].indexOf(0); // gravity: first empty cell from the bottom, -1 if full

// Only the newest disc can have made a line, so look outward from it in 4 directions.
function winLine(c, r) {
  const p = board[c][r];
  for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {   // across, up, two diagonals
    const line = [[c, r]];
    for (const s of [1, -1]) {                                    // both ways along the line
      let x = c + dc * s, y = r + dr * s;
      while (x >= 0 && x < COLS && y >= 0 && y < ROWS && board[x][y] === p) {
        line.push([x, y]);
        x += dc * s; y += dr * s;
      }
    }
    if (line.length >= 4) return line;
  }
  return null;
}

// Rebuild board, turn and result by replaying the move list.
function replay() {
  board = emptyBoard();
  turn = first; over = false; winCells = null; last = null;
  for (const c of moves) {
    const r = lowestFree(c);
    board[c][r] = turn;
    last = [c, r];
    winCells = winLine(c, r);
    if (winCells) { over = true; break; }
    if (board.every((col) => col[ROWS - 1] !== 0)) { over = true; break; }
    turn = 3 - turn;
  }
}

// ---------- saving ----------

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ moves, first, level: levelEl.value, firstPick: firstEl.value }));
  } catch { /* private mode or storage full: the game still works, it just won't survive a refresh */ }
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!s || !Array.isArray(s.moves)) return false;
    levelEl.value = s.level ?? levelEl.value;
    firstEl.value = s.firstPick ?? firstEl.value;
    first = s.first === AI ? AI : HUMAN;
    moves = [];
    board = emptyBoard();
    for (const c of s.moves) {                 // keep only moves that are still legal
      if (!Number.isInteger(c) || c < 0 || c >= COLS || lowestFree(c) < 0) break;
      moves.push(c);
      replay();
      if (over) break;
    }
    replay();
    return true;
  } catch { return false; }
}

// ---------- the AI ----------

const worker = new Worker("ai.js");
worker.onmessage = (e) => {
  if (e.data.id !== gameId) return;            // an answer for an old game or an undone move: ignore it
  busy = false;
  if (e.data.hint) { showHint(e.data.col); return; }
  play(e.data.col);
};

// Hint: the same search, run for your side.
function askHint() {
  if (over || turn !== HUMAN || busy) return;
  busy = true;
  boardEl.classList.add("locked");
  setStatus("Finding a good move", true);
  worker.postMessage({ id: gameId, board, me: HUMAN, hint: true });
}

function showHint(c) {
  hintCol = c;
  render();
  ghost(c, true);
  setStatus(`Hint: column ${c + 1}`);
  announce(`Hint: try column ${c + 1}.`);
}

function askAI() {
  busy = true;
  boardEl.classList.add("locked");             // lock without redrawing, so your disc's drop animation plays out
  [...boardEl.children].forEach((b) => b.setAttribute("aria-disabled", "true"));
  setStatus("AI is thinking", true);
  const id = gameId;
  setTimeout(() => {                           // a short pause so your disc lands before the AI answers
    if (id === gameId) worker.postMessage({ id, board, level: Number(levelEl.value), me: AI });
  }, 250);
}

// ---------- UI ----------

function setStatus(text, thinking = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("thinking", thinking);
}

// Spoken by screen readers: what just happened, in words.
function announce(text) {
  announceEl.textContent = "";
  setTimeout(() => { announceEl.textContent = text; }, 30);
}

const who = (p) => (p === HUMAN ? "You" : "AI");
const colorName = (p) => (p === HUMAN ? "red" : "yellow");

function resultText() {
  if (!over) return turn === HUMAN ? "Your move" : "AI is thinking";
  if (!winCells) return "Draw.";
  return board[winCells[0][0]][winCells[0][1]] === HUMAN ? "You win! 🎉" : "The AI wins.";
}

function columnLabel(c) {
  const discs = board[c].filter(Boolean);
  const free = ROWS - discs.length;
  const contents = discs.length ? `from the bottom: ${discs.map(colorName).join(", ")}` : "empty";
  return `Column ${c + 1}, ${free ? `${free} free` : "full"}, ${contents}`;
}

// drop = [c, r] of the disc that just landed: it gets the falling animation.
function render(drop) {
  const hadFocus = boardEl.contains(document.activeElement);
  boardEl.innerHTML = "";
  const canPlay = !over && turn === HUMAN && !busy;
  boardEl.classList.toggle("locked", !canPlay);

  for (let c = 0; c < COLS; c++) {
    const col = document.createElement("button");
    col.className = "col";
    col.type = "button";
    col.dataset.col = c;
    col.setAttribute("aria-label", columnLabel(c));
    col.tabIndex = c === focusCol ? 0 : -1;    // one tab stop for the board; arrow keys move between columns
    if (!canPlay || lowestFree(c) < 0) col.setAttribute("aria-disabled", "true");

    for (let r = ROWS - 1; r >= 0; r--) {      // top row first, so the bottom row is drawn last
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.id = `cell-${c}-${r}`;
      if (last && last[0] === c && last[1] === r) cell.classList.add("last");
      if (winCells && winCells.some(([x, y]) => x === c && y === r)) cell.classList.add("win");
      if (board[c][r]) {
        const disc = document.createElement("div");
        disc.className = `disc ${COLOR[board[c][r]]}`;
        if (drop && drop[0] === c && drop[1] === r && !reduceMotion.matches) {
          const fall = ROWS - r;               // rows to fall through
          disc.classList.add("drop");
          disc.style.setProperty("--drop-from", `${-fall * 114}%`);   // one row = cell + gap
          disc.style.setProperty("--drop-ms", `${150 + fall * 60}ms`); // farther = longer
        }
        cell.appendChild(disc);
      }
      col.appendChild(cell);
    }
    boardEl.appendChild(col);
  }
  if (hadFocus) boardEl.children[focusCol].focus();
  hintEl.disabled = !canPlay;
  undoEl.disabled = !moves.some((_, i) => (i % 2 === 0 ? first : 3 - first) === HUMAN);
}

function play(c) {
  if (over || lowestFree(c) < 0) return;
  const p = turn;
  hintCol = -1;
  moves.push(c);
  replay();
  save();
  ghost(-1);
  render(last);
  announce(`${who(p)} played column ${c + 1}, row ${last[1] + 1}.${over ? " " + resultText() : ""}`);

  if (over) {
    setStatus(resultText());
    if (winCells && board[last[0]][last[1]] === HUMAN) confetti();
    return;
  }
  if (turn === AI) askAI();
  else setStatus("Your move");
}

function humanPlay(c) {
  if (over || turn !== HUMAN || busy) return;
  if (lowestFree(c) < 0) { announce(`Column ${c + 1} is full.`); return; }
  focusCol = c;
  play(c);
}

// Undo: take back moves until one of yours is removed, so it is your turn again.
function undo() {
  hintCol = -1;
  gameId++;                                    // drop any AI answer still on its way
  busy = false;
  let removed = false;
  while (moves.length) {
    const mover = (moves.length - 1) % 2 === 0 ? first : 3 - first;
    moves.pop();
    if (mover === HUMAN) { removed = true; break; }
  }
  if (!removed) return;
  replay();
  save();
  render();
  setStatus(resultText());
  announce("Move undone. Your move.");
}

function newGame() {
  hintCol = -1;
  gameId++;
  busy = false;
  moves = [];
  first = firstEl.value === "ai" ? AI : HUMAN;
  replay();
  save();
  render();
  announce("New game.");
  if (turn === AI) askAI();
  else setStatus("Your move");
}

// The ghost disc: your colour, hovering over the column you point at or have focused.
for (let c = 0; c < COLS; c++) laneEl.appendChild(Object.assign(document.createElement("div"), { className: "slot" }));
function ghost(c, isHint = false) {
  if (c < 0 && hintCol >= 0) { c = hintCol; isHint = true; }   // the hint stays up until you move
  [...laneEl.children].forEach((slot, i) => {
    slot.innerHTML = i === c ? `<div class="disc ${COLOR[HUMAN]}${isHint && i === hintCol ? " hint" : ""}"></div>` : "";
  });
}
const ghostable = (c) => !over && turn === HUMAN && !busy && lowestFree(c) >= 0;

boardEl.addEventListener("mouseover", (e) => {
  const col = e.target.closest(".col");
  ghost(col && ghostable(Number(col.dataset.col)) ? Number(col.dataset.col) : -1);
});
boardEl.addEventListener("mouseleave", () => ghost(-1));
boardEl.addEventListener("focusin", (e) => {
  const col = e.target.closest(".col");
  if (col) { focusCol = Number(col.dataset.col); ghost(ghostable(focusCol) ? focusCol : -1); }
});
boardEl.addEventListener("focusout", () => ghost(-1));

boardEl.addEventListener("click", (e) => {
  const col = e.target.closest(".col");
  if (col) humanPlay(Number(col.dataset.col));   // Enter and Space press the button too
});

// Keyboard: arrows move between columns, Home/End jump, 1-7 drop straight into a column.
boardEl.addEventListener("keydown", (e) => {
  let c = focusCol;
  if (e.key === "ArrowLeft") c = Math.max(0, c - 1);
  else if (e.key === "ArrowRight") c = Math.min(COLS - 1, c + 1);
  else if (e.key === "Home") c = 0;
  else if (e.key === "End") c = COLS - 1;
  else if (e.key === "h" || e.key === "H") { askHint(); return; }
  else if (/^[1-7]$/.test(e.key)) { e.preventDefault(); humanPlay(Number(e.key) - 1); return; }
  else return;
  e.preventDefault();
  focusCol = c;
  [...boardEl.children].forEach((b, i) => { b.tabIndex = i === c ? 0 : -1; });
  boardEl.children[c].focus();
});

// Confetti for a human win: a few hundred falling paper bits on a canvas, about 3 seconds.
function confetti() {
  if (reduceMotion.matches) return;
  const cv = document.getElementById("confetti"), ctx = cv.getContext("2d");
  cv.width = innerWidth; cv.height = innerHeight;
  const colors = ["#ef4352", "#ffd23f", "#2459e0", "#ffffff", "#5ee08a"];
  const bits = Array.from({ length: 220 }, () => ({
    x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * .5,
    vx: (Math.random() - .5) * 3, vy: 2 + Math.random() * 4,
    a: Math.random() * 6.28, va: (Math.random() - .5) * .3,
    w: 6 + Math.random() * 6, h: 3 + Math.random() * 4, c: colors[(Math.random() * colors.length) | 0],
  }));
  const end = performance.now() + 3200;
  (function frame(t) {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.vy += .04; b.a += b.va;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a);
      ctx.fillStyle = b.c; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
    }
    if (t < end) requestAnimationFrame(frame); else ctx.clearRect(0, 0, cv.width, cv.height);
  })(performance.now());
}

document.getElementById("newgame").addEventListener("click", newGame);
undoEl.addEventListener("click", undo);
hintEl.addEventListener("click", askHint);
firstEl.addEventListener("change", newGame);
levelEl.addEventListener("change", save);

// Start: restore a saved game, or begin a new one.
if (load()) {
  render();
  setStatus(resultText());
  if (!over && turn === AI) askAI();
} else {
  newGame();
}
