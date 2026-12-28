// lib/services/scoresheet_merge.dart
// Joins the pages of one paper scoresheet into a single game.
//
// Each page is read separately (the AI proxy takes one image per request),
// and comes back as numbered rows: {"n": 31, "w": "Nf3", "b": "Nc6"}.
// This file turns those rows into one move list:
//   - move numbers continue across pages, also when a continuation sheet
//     restarts its numbering at 1;
//   - a move split between pages (White's half at the bottom of one page,
//     Black's at the top of the next) becomes one move;
//   - a row repeated at the top of the next page is not added twice;
//   - gaps, missing halves and illegal moves are reported in "notes"
//     instead of silently producing a broken game.
// Pure Dart with no I/O, so it is unit tested directly.

import 'package:chess/chess.dart' as chess;

class MoveRow {
  final int? n;
  final String? w;
  final String? b;
  const MoveRow(this.n, this.w, this.b);
}

class ScoresheetMerge {
  static const _confidenceRank = {'low': 0, 'medium': 1, 'high': 2};

  /// [pages] are the per-page AI results, in page order. Returns the same map
  /// shape GeminiService.parseScoreSheetImage always returned (playerWhite,
  /// playerBlack, result, moves, pgn, parseConfidence, notes, ...), plus
  /// "pageCount".
  static Map<String, dynamic> merge(List<Map<String, dynamic>> pages) {
    final moves = <String>[];
    final movePage = <int>[]; // page number (1-based) for each half-move
    final notes = <String>[];
    var lastNumber = 0; // full-move number of the last White move placed
    var stopped = false;

    for (var p = 0; p < pages.length && !stopped; p++) {
      final page = p + 1;
      final pageNote = _clean(pages[p]['notes']);
      if (pageNote != null) notes.add(pages.length > 1 ? 'Page $page: $pageNote' : pageNote);

      var rows = _rowsOf(pages[p], moves.length.isOdd, lastNumber);
      if (rows.isEmpty) {
        if (pages.length > 1) notes.add('No moves found on page $page.');
        continue;
      }

      // Continuation sheets often restart at 1: shift the page's numbers so
      // its first row continues where the previous page ended.
      final first = rows.first.n;
      if (p > 0 && first != null && first == 1 && lastNumber >= 1) {
        final pending = moves.length.isOdd;
        final expected = (pending && rows.first.w == null) ? lastNumber : lastNumber + 1;
        final offset = expected - first;
        rows = [for (final r in rows) MoveRow(r.n == null ? null : r.n! + offset, r.w, r.b)];
      }

      for (final row in rows) {
        final pending = moves.length.isOdd; // White moved, Black's half not yet placed
        final n = row.n ?? (pending ? lastNumber : lastNumber + 1);

        if (pending && n == lastNumber) {
          // Black's half of a move whose White half was already placed:
          // the split-across-pages case, or a repeated row.
          if (row.w != null && row.w != moves.last) {
            notes.add("Move $n on page $page shows White's move as ${row.w}, "
                'but the previous page has ${moves.last}. Kept ${moves.last}.');
          }
          if (row.b != null) {
            moves.add(row.b!);
            movePage.add(page);
          }
          continue;
        }
        if (n <= lastNumber) {
          // Overlap: the row was already read from an earlier page.
          continue;
        }
        if (pending) {
          notes.add("Black's move $lastNumber is missing. Moves stop there; "
              'add the rest by hand or retake the photo.');
          stopped = true;
          break;
        }
        if (row.w == null) {
          notes.add("White's move $n on page $page is missing. Moves stop there; "
              'add the rest by hand or retake the photo.');
          stopped = true;
          break;
        }
        if (n > lastNumber + 1) {
          notes.add(n - lastNumber == 2
              ? 'Move ${lastNumber + 1} is missing (page $page continues at move $n).'
              : 'Moves ${lastNumber + 1}-${n - 1} are missing (page $page continues at move $n).');
        }
        moves.add(row.w!);
        movePage.add(page);
        lastNumber = n;
        if (row.b != null) {
          moves.add(row.b!);
          movePage.add(page);
        }
      }
    }

    final illegal = firstIllegalMove(moves);
    if (illegal != null) {
      final number = illegal ~/ 2 + 1;
      final side = illegal.isEven ? '$number.' : '$number...';
      final where = pages.length > 1 ? ' (page ${movePage[illegal]})' : '';
      notes.add("Move $side ${moves[illegal]}$where isn't legal in the position. "
          'Check that move on the scoresheet.');
    }

    String? firstOf(String key) {
      for (final pg in pages) {
        final v = _clean(pg[key]);
        if (v != null && v != 'Unknown') return v;
      }
      return null;
    }

    int? firstInt(String key) {
      for (final pg in pages) {
        final v = pg[key];
        if (v is int) return v;
        if (v is num) return v.toInt();
        if (v is String && int.tryParse(v) != null) return int.parse(v);
      }
      return null;
    }

    // The result is written at the end of the game, so prefer the last page.
    var result = '*';
    for (final pg in pages.reversed) {
      final r = _clean(pg['result']);
      if (r != null && r != '*' && const ['1-0', '0-1', '1/2-1/2'].contains(r)) {
        result = r;
        break;
      }
    }

    var confidence = 'high';
    for (final pg in pages) {
      final c = _clean(pg['parseConfidence']) ?? 'medium';
      if ((_confidenceRank[c] ?? 1) < _confidenceRank[confidence]!) confidence = c;
    }
    if (stopped || illegal != null) {
      confidence = 'low';
    }

    final white = firstOf('playerWhite') ?? 'Unknown';
    final black = firstOf('playerBlack') ?? 'Unknown';
    final event = firstOf('event');
    final date = firstOf('date');

    return {
      'playerWhite': white,
      'playerBlack': black,
      'result': result,
      'event': event,
      'date': date,
      'moves': moves,
      'pgn': buildPgn(moves,
          white: white, black: black, result: result, event: event, date: date),
      'opening': firstOf('opening'),
      'ratingWhite': firstInt('ratingWhite'),
      'ratingBlack': firstInt('ratingBlack'),
      'totalMoves': moves.length,
      'parseConfidence': confidence,
      'notes': notes.join(' '),
      'pageCount': pages.length,
    };
  }

  /// Rows from one page result. Uses "rows" when present; otherwise falls back
  /// to a flat "moves" list (the older response shape), continuing from the
  /// previous page's last move.
  static List<MoveRow> _rowsOf(Map<String, dynamic> page, bool pending, int lastNumber) {
    final raw = page['rows'];
    if (raw is List && raw.isNotEmpty) {
      final rows = <MoveRow>[];
      for (final r in raw) {
        if (r is! Map) continue;
        final n = r['n'] is num ? (r['n'] as num).toInt() : int.tryParse('${r['n']}');
        final w = _cleanMove(r['w']);
        final b = _cleanMove(r['b']);
        if (w == null && b == null) continue;
        rows.add(MoveRow(n, w, b));
      }
      return rows;
    }
    final flat = (page['moves'] as List? ?? const [])
        .map(_cleanMove)
        .whereType<String>()
        .toList();
    final rows = <MoveRow>[];
    var i = 0;
    var n = lastNumber;
    if (pending && flat.isNotEmpty) {
      rows.add(MoveRow(n, null, flat[0]));
      i = 1;
    }
    for (; i < flat.length; i += 2) {
      n++;
      rows.add(MoveRow(n, flat[i], i + 1 < flat.length ? flat[i + 1] : null));
    }
    return rows;
  }

  static String? _clean(dynamic v) {
    if (v == null) return null;
    final s = '$v'.trim();
    if (s.isEmpty || s == 'null') return null;
    return s;
  }

  static String? _cleanMove(dynamic v) {
    final s = _clean(v);
    if (s == null) return null;
    // Empty-cell markers the AI sometimes copies from the sheet.
    if (const ['...', '…', '-', '--', '—', '?'].contains(s)) return null;
    // Strip a leading move number ("31.Nf3", "31...Nc6").
    return s.replaceFirst(RegExp(r'^\d+\s*\.+\s*'), '');
  }

  /// Index of the first half-move the rules engine rejects, or null if every
  /// move is legal. Accepts common scoresheet spellings (0-0, missing +/#).
  static int? firstIllegalMove(List<String> moves) {
    final board = chess.Chess();
    for (var i = 0; i < moves.length; i++) {
      if (!_play(board, moves[i])) return i;
    }
    return null;
  }

  static bool _play(chess.Chess board, String san) {
    if (board.move(san)) return true;
    String bare(String s) =>
        s.replaceAll('0', 'O').replaceAll(RegExp(r'[+#?!]+$'), '').replaceAll('x', '');
    final want = bare(san.trim());
    for (final m in board.generate_moves()) {
      if (bare(board.move_to_san(m)) == want) return board.move(m);
    }
    return false;
  }

  static String buildPgn(List<String> moves,
      {String white = 'Unknown',
      String black = 'Unknown',
      String result = '*',
      String? event,
      String? date}) {
    String esc(String s) => s.replaceAll('\\', '').replaceAll('"', "'");
    final b = StringBuffer()
      ..writeln('[Event "${esc(event ?? '?')}"]')
      ..writeln('[Date "${date == null ? '????.??.??' : date.replaceAll('-', '.')}"]')
      ..writeln('[White "${esc(white)}"]')
      ..writeln('[Black "${esc(black)}"]')
      ..writeln('[Result "$result"]')
      ..writeln();
    final body = <String>[];
    for (var i = 0; i < moves.length; i++) {
      if (i.isEven) body.add('${i ~/ 2 + 1}.');
      body.add(moves[i]);
    }
    body.add(result);
    b.write(body.join(' '));
    return b.toString();
  }
}
