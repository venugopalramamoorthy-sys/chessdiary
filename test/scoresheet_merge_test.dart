// Multi-page scoresheets: pages are read one by one and joined into one game.

import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:firebase_auth_mocks/firebase_auth_mocks.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:chessdiary/services/gemini_service.dart';
import 'package:chessdiary/services/scoresheet_merge.dart';

// Ruy Lopez, Closed: 9 full moves, all legal.
const ruyLopez = [
  'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7',
  'Re1', 'b5', 'Bb3', 'd6', 'c3', 'O-O', 'h3',
];

Map<String, dynamic> row(int? n, String? w, [String? b]) => {'n': n, 'w': w, 'b': b};

Map<String, dynamic> page(List<Map<String, dynamic>> rows,
        {String result = '*',
        String white = 'Alice',
        String black = 'Bob',
        String confidence = 'high',
        String? notes}) =>
    {
      'playerWhite': white,
      'playerBlack': black,
      'result': result,
      'event': 'Club Championship',
      'date': '2026-12-01',
      'rows': rows,
      'parseConfidence': confidence,
      'notes': notes,
    };

void main() {
  group('ScoresheetMerge — 1 page', () {
    test('rows become the move list and a PGN', () {
      final g = ScoresheetMerge.merge([
        page([
          row(1, 'e4', 'e5'),
          row(2, 'Nf3', 'Nc6'),
          row(3, 'Bb5', 'a6'),
        ], result: '1-0'),
      ]);
      expect(g['moves'], ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
      expect(g['result'], '1-0');
      expect(g['playerWhite'], 'Alice');
      expect(g['pageCount'], 1);
      expect(g['parseConfidence'], 'high');
      expect(g['notes'], '');
      expect(g['pgn'], contains('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0'));
      expect(g['pgn'], contains('[White "Alice"]'));
    });

    test('game ending on White\'s move keeps the last half-move', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Qh5', null)]),
      ]);
      expect(g['moves'], ['e4', 'e5', 'Qh5']);
      expect(g['notes'], '');
    });

    test('old flat "moves" response shape still works', () {
      final g = ScoresheetMerge.merge([
        {'playerWhite': 'A', 'playerBlack': 'B', 'result': '*', 'moves': ['e4', 'e5', 'Nf3']},
      ]);
      expect(g['moves'], ['e4', 'e5', 'Nf3']);
    });
  });

  group('ScoresheetMerge — 2 pages', () {
    test('numbers continue across pages', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6'), row(3, 'Bb5', 'a6')]),
        page([row(4, 'Ba4', 'Nf6'), row(5, 'O-O', 'Be7')], result: '1/2-1/2'),
      ]);
      expect(g['moves'], ruyLopez.sublist(0, 10));
      expect(g['result'], '1/2-1/2');
      expect(g['pageCount'], 2);
      expect(g['notes'], '');
      expect(g['pgn'], contains('5. O-O Be7 1/2-1/2'));
    });

    test('split move: White on page 1, Black on page 2', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6'), row(3, 'Bb5', null)]),
        page([row(3, null, 'a6'), row(4, 'Ba4', 'Nf6')]),
      ]);
      expect(g['moves'], ruyLopez.sublist(0, 8));
      expect(g['notes'], '');
      expect(g['pgn'], contains('3. Bb5 a6 4. Ba4 Nf6'));
    });

    test('split move where page 2 repeats White\'s half', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6'), row(3, 'Bb5', null)]),
        page([row(3, 'Bb5', 'a6'), row(4, 'Ba4', 'Nf6')]),
      ]);
      expect(g['moves'], ruyLopez.sublist(0, 8));
      expect(g['notes'], '');
    });

    test('split move on a continuation sheet that restarts at 1', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6'), row(3, 'Bb5', null)]),
        page([row(1, null, 'a6'), row(2, 'Ba4', 'Nf6'), row(3, 'O-O', 'Be7')]),
      ]);
      expect(g['moves'], ruyLopez.sublist(0, 10));
      expect(g['pgn'], contains('3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7'));
      expect(g['notes'], '');
    });

    test('continuation sheet restarting at 1 without a split', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6')]),
        page([row(1, 'Bb5', 'a6'), row(2, 'Ba4', 'Nf6')]),
      ]);
      expect(g['moves'], ruyLopez.sublist(0, 8));
      expect(g['notes'], '');
    });

    test('a row repeated at the top of page 2 is not added twice', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6'), row(3, 'Bb5', 'a6')]),
        page([row(3, 'Bb5', 'a6'), row(4, 'Ba4', 'Nf6')]),
      ]);
      expect(g['moves'], ruyLopez.sublist(0, 8));
    });

    test('lowest confidence wins and page notes are labelled', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5')]),
        page([row(2, 'Nf3', 'Nc6')], confidence: 'low', notes: 'smudged'),
      ]);
      expect(g['parseConfidence'], 'low');
      expect(g['notes'], contains('Page 2: smudged'));
    });

    test('names come from the first page that has them', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5')]),
        page([row(2, 'Nf3', 'Nc6')], white: 'Unknown', black: 'Unknown'),
      ]);
      expect(g['playerWhite'], 'Alice');
      expect(g['playerBlack'], 'Bob');
    });

    test('flat "moves" fallback joins a split move across pages', () {
      final g = ScoresheetMerge.merge([
        {'moves': ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']},
        {'moves': ['a6', 'Ba4', 'Nf6']},
      ]);
      expect(g['moves'], ruyLopez.sublist(0, 8));
    });
  });

  group('ScoresheetMerge — 3 pages', () {
    test('three pages with a split move and a restarted sheet', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6'), row(3, 'Bb5', 'a6')]),
        page([row(4, 'Ba4', 'Nf6'), row(5, 'O-O', 'Be7'), row(6, 'Re1', null)]),
        page([row(1, null, 'b5'), row(2, 'Bb3', 'd6'), row(3, 'c3', 'O-O'), row(4, 'h3', null)],
            result: '1-0'),
      ]);
      expect(g['moves'], ruyLopez);
      expect(g['result'], '1-0');
      expect(g['pageCount'], 3);
      expect(g['notes'], '');
      expect(g['parseConfidence'], 'high');
      expect(g['pgn'], contains('6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 1-0'));
    });

    test('an empty middle page is reported, the others still join', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5')]),
        page([]),
        page([row(2, 'Nf3', 'Nc6')]),
      ]);
      expect(g['moves'], ['e4', 'e5', 'Nf3', 'Nc6']);
      expect(g['notes'], contains('No moves found on page 2'));
    });
  });

  group('ScoresheetMerge — problems are reported, not hidden', () {
    test('missing Black half stops the move list with a note', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', null)]),
        page([row(3, 'Bb5', 'a6')]),
      ]);
      expect(g['moves'], ['e4', 'e5', 'Nf3']);
      expect(g['notes'], contains("Black's move 2 is missing"));
      expect(g['parseConfidence'], 'low');
    });

    test('gap in move numbers is noted', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5')]),
        page([row(3, 'Bb5', 'a6')]),
      ]);
      expect(g['notes'], contains('Move 2 is missing'));
    });

    test('illegal move is pointed out with its page', () {
      final g = ScoresheetMerge.merge([
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6')]),
        page([row(3, 'Bb6', 'a6')]),
      ]);
      expect(g['notes'], contains('Move 3. Bb6 (page 2)'));
      expect(g['parseConfidence'], 'low');
    });

    test('scoresheet spellings (0-0, no check sign) count as legal', () {
      expect(
          ScoresheetMerge.firstIllegalMove(
              ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', '0-0', 'Nf6', 'd3', 'd6', 'Bxf7', 'Kxf7']),
          isNull);
    });
  });

  group('GeminiService.parseScoresheetPages', () {
    setUp(() {
      GeminiService.testAuth = MockFirebaseAuth(
        signedIn: true,
        mockUser: MockUser(uid: 'test-uid', email: 'test@example.com'),
      );
    });
    tearDown(() {
      GeminiService.testHttpClient = null;
      GeminiService.testAuth = null;
    });

    http.Response reply(Map<String, dynamic> json) => http.Response(
          jsonEncode({
            'candidates': [
              {
                'content': {
                  'parts': [
                    {'text': jsonEncode(json)}
                  ]
                }
              }
            ]
          }),
          200,
          headers: {'content-type': 'application/json'},
        );

    final img = Uint8List.fromList([1, 2, 3]);

    test('one request per page, one image each, joined into one game', () async {
      final bodies = <Map<String, dynamic>>[];
      final replies = [
        page([row(1, 'e4', 'e5'), row(2, 'Nf3', 'Nc6'), row(3, 'Bb5', null)]),
        page([row(3, null, 'a6'), row(4, 'Ba4', 'Nf6')], result: '0-1'),
      ];
      GeminiService.testHttpClient = MockClient((req) async {
        bodies.add(jsonDecode(req.body) as Map<String, dynamic>);
        return reply(replies[bodies.length - 1]);
      });
      final progress = <String>[];

      final g = await GeminiService.parseScoresheetPages(
        [ScoresheetFile(img, 'image/jpeg', 'p1.jpg'), ScoresheetFile(img, 'image/png', 'p2.png')],
        onPage: (p, n) => progress.add('$p/$n'),
      );

      expect(bodies, hasLength(2));
      for (final b in bodies) {
        final parts = (b['contents'] as List).single['parts'] as List;
        // The proxy accepts exactly one text part and at most one image.
        expect(parts.where((p) => (p as Map).containsKey('inlineData')), hasLength(1));
        expect(parts.where((p) => (p as Map).containsKey('text')), hasLength(1));
      }
      expect(jsonEncode(bodies[0]), contains('page 1 of 2'));
      expect(jsonEncode(bodies[1]), contains('page 2 of 2'));
      expect(jsonEncode(bodies[1]), contains('image/png'));
      expect(progress, ['1/2', '2/2']);
      expect(g['moves'], ruyLopez.sublist(0, 8));
      expect(g['result'], '0-1');
      expect(g['pageCount'], 2);
    });

    test('three pages are read in the order given', () async {
      var calls = 0;
      final replies = [
        page([row(1, 'e4', 'e5')]),
        page([row(2, 'Nf3', 'Nc6')]),
        page([row(3, 'Bb5', 'a6')]),
      ];
      GeminiService.testHttpClient = MockClient((req) async => reply(replies[calls++]));
      final g = await GeminiService.parseScoresheetPages(
          List.generate(3, (_) => ScoresheetFile(img, 'image/jpeg')));
      expect(calls, 3);
      expect(g['moves'], ruyLopez.sublist(0, 6));
    });

    test('single file keeps the single-page prompt', () async {
      String? body;
      GeminiService.testHttpClient = MockClient((req) async {
        body = req.body;
        return reply(page([row(1, 'e4', 'e5')]));
      });
      final g = await GeminiService.parseScoreSheetImage(img, 'application/pdf');
      expect(body, isNot(contains('of 1')));
      expect(body, contains('read them all in order'));
      expect(g['moves'], ['e4', 'e5']);
    });

    test('a failing page names the page', () async {
      var calls = 0;
      GeminiService.testHttpClient = MockClient((req) async {
        calls++;
        return calls == 1 ? reply(page([row(1, 'e4', 'e5')])) : http.Response('x', 500);
      });
      await expectLater(
        GeminiService.parseScoresheetPages(
            [ScoresheetFile(img, 'image/jpeg'), ScoresheetFile(img, 'image/jpeg')]),
        throwsA(predicate((e) => '$e'.contains('page 2'))),
      );
    });

    test('more than the page limit is refused before any request', () async {
      var calls = 0;
      GeminiService.testHttpClient = MockClient((req) async {
        calls++;
        return reply(page([]));
      });
      await expectLater(
        GeminiService.parseScoresheetPages(List.generate(
            GeminiService.maxScoresheetPages + 1, (_) => ScoresheetFile(img, 'image/jpeg'))),
        throwsA(isA<Exception>()),
      );
      expect(calls, 0);
    });
  });
}
