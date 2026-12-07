// Notation trainer: name the highlighted square, find a named square, or write a
// piece move in algebraic notation. Score/streak are kept in this browser only.
const $ = (id) => document.getElementById(id);
const FILES = "abcdefgh";
const PIECES = { N: "♘", B: "♗", R: "♖", Q: "♕", K: "♔" };
const STORE = "chessdiary-notation-trainer";

let mode = "name";          // name | find | move
let flipped = false;
let target = null;          // { square } or { piece, from, to, san }
let stats = { score: 0, tries: 0, streak: 0, best: 0 };

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || "null");
    if (s && typeof s.best === "number") stats.best = s.best;
  } catch (_) { /* storage blocked: keep in memory only */ }
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ best: stats.best })); } catch (_) { /* ignore */ }
}

const sq = (f, r) => FILES[f] + (r + 1);
const rand = (n) => Math.floor(Math.random() * n);

function buildBoard() {
  const b = $("tboard");
  b.innerHTML = "";
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const f = flipped ? 7 - col : col, r = flipped ? row : 7 - row;
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "cell " + ((f + r) % 2 ? "light" : "dark");
      cell.dataset.sq = sq(f, r);
      cell.setAttribute("aria-label", mode === "find" ? "square" : sq(f, r));
      if ($("coords").checked) {
        if (col === 0) cell.insertAdjacentHTML("beforeend", `<span class="rk">${r + 1}</span>`);
        if (row === 7) cell.insertAdjacentHTML("beforeend", `<span class="fl">${FILES[f]}</span>`);
      }
      cell.addEventListener("click", () => clickSquare(cell.dataset.sq));
      b.appendChild(cell);
    }
  }
}

function pieceTargets(piece, f, r) {
  const out = [];
  const add = (df, dr, slide) => {
    let nf = f + df, nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      out.push(sq(nf, nr));
      if (!slide) break;
      nf += df; nr += dr;
    }
  };
  const orth = [[1, 0], [-1, 0], [0, 1], [0, -1]], diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  if (piece === "N") [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]].forEach(([a, c]) => add(a, c, false));
  if (piece === "K") orth.concat(diag).forEach(([a, c]) => add(a, c, false));
  if (piece === "R" || piece === "Q") orth.forEach(([a, c]) => add(a, c, true));
  if (piece === "B" || piece === "Q") diag.forEach(([a, c]) => add(a, c, true));
  return out;
}

function next() {
  $("feedback").textContent = "";
  $("answer").value = "";
  document.querySelectorAll(".cell").forEach((c) => c.classList.remove("hl", "from", "to", "good", "bad"));
  document.querySelectorAll(".cell .pc").forEach((p) => p.remove());
  if (mode === "name" || mode === "find") {
    target = { square: sq(rand(8), rand(8)) };
    if (mode === "name") cell(target.square).classList.add("hl");
    $("prompt").textContent = mode === "name" ? "Which square is highlighted?" : `Click ${target.square}`;
  } else {
    const piece = "NBRQK"[rand(5)];
    const f = rand(8), r = rand(8);
    const tos = pieceTargets(piece, f, r);
    const to = tos[rand(tos.length)];
    target = { piece, from: sq(f, r), to, san: piece + to };
    const c = cell(target.from);
    c.classList.add("from");
    c.insertAdjacentHTML("beforeend", `<span class="pc">${PIECES[piece]}</span>`);
    cell(to).classList.add("to");
    $("prompt").textContent = "Write the move in algebraic notation (no capture, no check).";
  }
  $("answer-row").hidden = mode === "find";
  if (mode !== "find") $("answer").focus({ preventScroll: true });
}

const cell = (s) => document.querySelector(`.cell[data-sq="${s}"]`);

function mark(ok, correct) {
  stats.tries++;
  if (ok) { stats.score++; stats.streak++; stats.best = Math.max(stats.best, stats.streak); save(); }
  else stats.streak = 0;
  $("feedback").textContent = ok ? "Correct!" : `Not quite — it was ${correct}.`;
  $("feedback").className = "msg" + (ok ? "" : " error");
  $("stats").textContent = `Score ${stats.score}/${stats.tries} · Streak ${stats.streak} · Best streak ${stats.best}`;
  setTimeout(next, ok ? 700 : 1600);
}

function clickSquare(s) {
  if (mode !== "find" || !target) return;
  const ok = s === target.square;
  cell(s).classList.add(ok ? "good" : "bad");
  if (!ok) cell(target.square).classList.add("good");
  mark(ok, target.square);
}

function submit() {
  if (!target || mode === "find") return;
  const a = $("answer").value.trim().replace(/[x+#]/g, "");
  if (!a) return;
  const correct = mode === "name" ? target.square : target.san;
  const ok = mode === "name" ? a.toLowerCase() === correct : a === correct;
  mark(ok, correct);
}

$("answer").addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
$("check").addEventListener("click", submit);
document.querySelectorAll("input[name=mode]").forEach((r) => r.addEventListener("change", () => { mode = r.value; buildBoard(); next(); }));
$("flip").addEventListener("click", () => { flipped = !flipped; buildBoard(); next(); });
$("coords").addEventListener("change", () => { buildBoard(); next(); });
load();
$("stats").textContent = `Best streak ${stats.best}`;
buildBoard();
next();
