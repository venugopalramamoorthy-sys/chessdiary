// PGN viewer: paste or upload a PGN, step through it, optionally analyse it with
// Stockfish running in this browser (loaded only when "Analyse" is pressed).
// Libraries: chess.js (BSD-2-Clause), cm-chessboard (MIT); engine: Stockfish 10
// via stockfish.js (GPL-3.0), served from ./engine/ with its licence.
import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js";
import { Chessboard, COLOR, FEN } from "https://cdn.jsdelivr.net/npm/cm-chessboard@8.15.4/src/Chessboard.js";
import { Markers, MARKER_TYPE } from "https://cdn.jsdelivr.net/npm/cm-chessboard@8.15.4/src/extensions/markers/Markers.js";

const $ = (id) => document.getElementById(id);
const ENGINE_DEPTH = 12;

const board = new Chessboard($("board"), {
  position: FEN.start,
  assetsUrl: "https://cdn.jsdelivr.net/npm/cm-chessboard@8.15.4/assets/",
  style: { pieces: { file: "pieces/standard.svg" }, animationDuration: 150 },
  extensions: [{ class: Markers }],
});

let moves = [];      // verbose moves from chess.js
let fens = [];       // fens[i] = position after i plies (fens[0] = start)
let ply = 0;
let evals = [];      // evals[i] = White-POV score after i plies: {cp} or {mate}
let engine = null;
let stopRequested = false;

function setMsg(text, error = false) {
  $("msg").textContent = text;
  $("msg").className = "msg" + (error ? " error" : "");
}

function loadPgn(text) {
  const chess = new Chess();
  try {
    chess.loadPgn(text.trim());
  } catch (e) {
    setMsg("Could not read that PGN: " + (e.message || e), true);
    return false;
  }
  moves = chess.history({ verbose: true });
  if (!moves.length) {
    setMsg("That PGN has no moves.", true);
    return false;
  }
  fens = [moves[0].before, ...moves.map((m) => m.after)];
  evals = [];
  const h = chess.getHeaders ? chess.getHeaders() : chess.header();
  const title = [h.White, h.Black].every(Boolean) ? `${h.White} – ${h.Black}` : "Game";
  const sub = [h.Event, h.Date && h.Date !== "????.??.??" ? h.Date : "", h.Result].filter(Boolean).join(" · ");
  $("game-title").textContent = title;
  $("game-sub").textContent = sub;
  $("viewer").hidden = false;
  $("analyse").disabled = false;
  setMsg(`${moves.length} half-moves loaded.`);
  renderMoves();
  go(0);
  return true;
}

function fmtEval(e) {
  if (!e) return "";
  if (e.result) return e.result;
  if (e.mate !== undefined) return (e.mate > 0 ? "#" : "#-") + Math.abs(e.mate);
  const v = e.cp / 100;
  return (v > 0 ? "+" : "") + v.toFixed(2);
}

function renderMoves() {
  const list = $("moves");
  list.innerHTML = "";
  for (let i = 0; i < moves.length; i += 2) {
    const row = document.createElement("div");
    row.className = "mrow";
    const num = document.createElement("span");
    num.className = "mnum";
    num.textContent = i / 2 + 1 + ".";
    row.appendChild(num);
    for (const j of [i, i + 1]) {
      if (j >= moves.length) break;
      const b = document.createElement("button");
      b.className = "mv";
      b.type = "button";
      b.dataset.ply = j + 1;
      b.innerHTML = `<span class="san"></span><span class="ev"></span>`;
      b.querySelector(".san").textContent = moves[j].san;
      b.querySelector(".ev").textContent = fmtEval(evals[j + 1]);
      b.addEventListener("click", () => go(j + 1));
      row.appendChild(b);
    }
    list.appendChild(row);
  }
}

function go(n) {
  ply = Math.max(0, Math.min(fens.length - 1, n));
  board.setPosition(fens[ply], true);
  board.removeMarkers();
  if (ply > 0) {
    const m = moves[ply - 1];
    board.addMarker(MARKER_TYPE.square, m.from);
    board.addMarker(MARKER_TYPE.square, m.to);
  }
  document.querySelectorAll(".mv").forEach((b) => b.classList.toggle("on", Number(b.dataset.ply) === ply));
  const cur = document.querySelector(".mv.on");
  if (cur) cur.scrollIntoView({ block: "nearest" });
  $("pos").textContent = ply === 0 ? "Start position" : `After ${Math.ceil(ply / 2)}${ply % 2 ? "." : "..."} ${moves[ply - 1].san}`;
  $("eval-now").textContent = evals[ply] ? "Engine: " + fmtEval(evals[ply]) : "";
}

// ── engine ────────────────────────────────────────────────────────────────

function startEngine() {
  return new Promise((resolve, reject) => {
    let w;
    try {
      w = new Worker("engine/stockfish.wasm.js");
    } catch (e) {
      reject(e);
      return;
    }
    const t = setTimeout(() => reject(new Error("engine did not start")), 20000);
    w.onmessage = (e) => {
      if (String(e.data).startsWith("uciok")) {
        clearTimeout(t);
        resolve(w);
      }
    };
    w.onerror = (e) => { clearTimeout(t); reject(e); };
    w.postMessage("uci");
  });
}

function evaluate(fen) {
  return new Promise((resolve) => {
    let last = null;
    engine.onmessage = (e) => {
      const line = String(e.data);
      const m = line.match(/score (cp|mate) (-?\d+)/);
      if (m && line.startsWith("info")) last = m[1] === "cp" ? { cp: +m[2] } : { mate: +m[2] };
      if (line.startsWith("bestmove")) resolve(last);
    };
    engine.postMessage("position fen " + fen);
    engine.postMessage("go depth " + ENGINE_DEPTH);
  });
}

function whitePov(score, fen) {
  if (!score) return null;
  const blackToMove = fen.split(" ")[1] === "b";
  if (!blackToMove) return score;
  return score.mate !== undefined ? { mate: -score.mate } : { cp: -score.cp };
}

async function analyse() {
  $("analyse").disabled = true;
  $("stop").hidden = false;
  stopRequested = false;
  try {
    if (!engine) {
      setMsg("Loading Stockfish (about 650 KB, once)…");
      engine = await startEngine();
      engine.postMessage("ucinewgame");
    }
    for (let i = 0; i < fens.length && !stopRequested; i++) {
      if (evals[i]) continue;
      setMsg(`Analysing… ${i}/${fens.length - 1} half-moves (depth ${ENGINE_DEPTH})`);
      const chess = new Chess(fens[i]);
      if (chess.isCheckmate()) evals[i] = { result: chess.turn() === "w" ? "0-1" : "1-0" };
      else if (chess.isDraw() || chess.isStalemate()) evals[i] = { cp: 0 };
      else evals[i] = whitePov(await evaluate(fens[i]), fens[i]);
      const btn = document.querySelector(`.mv[data-ply="${i}"] .ev`);
      if (btn) btn.textContent = fmtEval(evals[i]);
      if (i === ply) go(ply);
    }
    setMsg(stopRequested ? "Analysis stopped." : `Analysis done: Stockfish 10, depth ${ENGINE_DEPTH}, scores from White's side.`);
  } catch (e) {
    setMsg("Could not run the engine in this browser: " + (e.message || e), true);
  } finally {
    $("analyse").disabled = false;
    $("stop").hidden = true;
  }
}

// ── wiring ────────────────────────────────────────────────────────────────

$("load").addEventListener("click", () => loadPgn($("pgn").value));
$("file").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (f.size > 1_000_000) { setMsg("That file is over 1 MB -- paste a single game instead.", true); return; }
  $("pgn").value = await f.text();
  loadPgn($("pgn").value);
});
$("first").addEventListener("click", () => go(0));
$("prev").addEventListener("click", () => go(ply - 1));
$("next").addEventListener("click", () => go(ply + 1));
$("last").addEventListener("click", () => go(fens.length - 1));
$("flip").addEventListener("click", () =>
  board.setOrientation(board.getOrientation() === COLOR.white ? COLOR.black : COLOR.white));
$("analyse").addEventListener("click", analyse);
$("stop").addEventListener("click", () => { stopRequested = true; });
document.addEventListener("keydown", (e) => {
  if ($("viewer").hidden || ["TEXTAREA", "INPUT"].includes(document.activeElement.tagName)) return;
  if (e.key === "ArrowLeft") go(ply - 1);
  if (e.key === "ArrowRight") go(ply + 1);
});
$("example").addEventListener("click", () => {
  $("pgn").value = `[Event "Paris, Opera house"]
[Date "1858.??.??"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;
  loadPgn($("pgn").value);
});
