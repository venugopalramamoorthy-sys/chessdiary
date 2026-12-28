#!/usr/bin/env python3
"""Render a board diagram for the guides, in the same style as web/img/diagrams/*.svg.

    python scripts/site/diagram.py OUT_NAME --moves "1. e4 e5 2. Nf3" [--arrow b3b7] [--arrow c4f7] [--flip]
    python scripts/site/diagram.py OUT_NAME --fen "<FEN>" [...]

Writes web/img/diagrams/OUT_NAME.svg and prints an <img> tag with alt text that
lists every piece, so the position is readable without the picture. Only draw
positions the article itself states (a move sequence or a FEN) -- never invent one.
"""
from __future__ import annotations

import argparse
import io
import sys
from pathlib import Path

import chess
import chess.pgn
import chess.svg

OUT_DIR = Path(__file__).resolve().parents[2] / "web" / "img" / "diagrams"
COLORS = {"square light": "#EDEBE4", "square dark": "#7FA382", "margin": "#FFFFFF00", "coord": "#444444",
          "square light lastmove": "#E3D98A", "square dark lastmove": "#B5BB5E"}
ARROW = "#1B5E20E6"
ORDER = "KQRBNP"


def alt_text(board: chess.Board) -> str:
    def side(color: bool) -> str:
        pcs = []
        for kind in ORDER:
            sqs = sorted(chess.square_name(s) for s in board.pieces(chess.Piece.from_symbol(kind).piece_type, color))
            if not sqs:
                continue
            if kind == "P":
                pcs.append("pawns " + " ".join(sqs) if len(sqs) > 1 else "pawn " + sqs[0])
            else:
                pcs += [kind + s for s in sqs]
        return ", ".join(pcs)
    turn = "White" if board.turn else "Black"
    return f"White: {side(chess.WHITE)}. Black: {side(chess.BLACK)}. {turn} to move."


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("name")
    ap.add_argument("--moves")
    ap.add_argument("--fen")
    ap.add_argument("--arrow", action="append", default=[])
    ap.add_argument("--flip", action="store_true")
    a = ap.parse_args()
    lastmove = None
    if a.moves:
        game = chess.pgn.read_game(io.StringIO(a.moves))
        if game is None or game.errors:
            raise SystemExit(f"could not parse moves: {getattr(game, 'errors', '')}")
        board = game.board()
        for mv in game.mainline_moves():
            if mv not in board.legal_moves:
                raise SystemExit(f"illegal move {mv} in {a.moves}")
            board.push(mv)
            lastmove = mv
    elif a.fen:
        board = chess.Board(a.fen)
        if not board.is_valid():
            raise SystemExit(f"invalid position: {board.status()!r}")
    else:
        raise SystemExit("give --moves or --fen")
    arrows = [chess.svg.Arrow(chess.parse_square(x[:2]), chess.parse_square(x[2:4]), color=ARROW) for x in a.arrow]
    svg = chess.svg.board(board, size=360, coordinates=True, colors=COLORS, arrows=arrows, lastmove=lastmove,
                          orientation=not a.flip)
    out = OUT_DIR / f"{a.name}.svg"
    out.write_text(svg, encoding="utf-8")
    print(f'<img src="/img/diagrams/{out.name}" width="360" height="360" alt="{alt_text(board)}" loading="lazy" decoding="async">')
    print(f"FEN: {board.fen()}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
