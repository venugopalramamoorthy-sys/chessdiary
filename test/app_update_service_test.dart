import 'package:chessdiary/services/app_update_service.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final now = DateTime(2026, 12, 28, 20);
  const current = WhatsNew.id;

  bool decide({String? seen, DateTime? created}) =>
      AppUpdateService.shouldShowWhatsNew(
        seenId: seen,
        currentId: current,
        accountCreated: created,
        now: now,
      );

  test('returning user who has not seen this announcement gets the card', () {
    expect(decide(created: DateTime(2026, 6, 1)), isTrue);
  });

  test('user who saw an older announcement gets the new one', () {
    expect(decide(seen: 'older-id', created: DateTime(2026, 6, 1)), isTrue);
  });

  test('card is shown only once', () {
    expect(decide(seen: current, created: DateTime(2026, 6, 1)), isFalse);
  });

  test('brand-new accounts do not get a "What\'s new" card', () {
    expect(decide(created: now.subtract(const Duration(hours: 3))), isFalse);
  });

  test('account exactly at the grace period counts as returning', () {
    expect(decide(created: now.subtract(AppUpdateService.newAccountGrace)), isTrue);
  });

  test('no signed-in user, no card', () {
    expect(decide(created: null), isFalse);
  });

  test('announcement has a title and at least one item', () {
    expect(WhatsNew.title, isNotEmpty);
    expect(WhatsNew.items, isNotEmpty);
  });
}
