import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:in_app_update/in_app_update.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The current "What's new" announcement. Change [id] (and the text) when a
/// release has something users should hear about; leave it alone otherwise,
/// so nobody sees the same card twice.
class WhatsNew {
  static const String id = '2026-12-multipage-scoresheets';
  static const String title = "What's new in ChessDiary";
  static const List<String> items = [
    'Games that run over more than one scoresheet page: add a photo of every '
        'page (or one PDF with all of them) and the moves are joined into one game.',
    'Pages can be reordered or removed before ChessDiary reads them.',
  ];
}

/// "What's new" card after an update, and the Google Play update prompt.
class AppUpdateService {
  static const String seenKey = 'whats_new_seen';

  /// Accounts younger than this are new users: everything is new to them, so
  /// they get no "What's new" card.
  static const Duration newAccountGrace = Duration(days: 2);

  static bool _checkedPlayThisLaunch = false;

  /// Pure decision, kept separate so it can be unit tested.
  static bool shouldShowWhatsNew({
    required String? seenId,
    required String currentId,
    required DateTime? accountCreated,
    required DateTime now,
  }) {
    if (seenId == currentId) return false;
    if (accountCreated == null) return false;
    return now.difference(accountCreated) >= newAccountGrace;
  }

  /// Shows the "What's new" card once per announcement to returning users.
  static Future<void> maybeShowWhatsNew(BuildContext context) async {
    final prefs = await SharedPreferences.getInstance();
    final created = FirebaseAuth.instance.currentUser?.metadata.creationTime;
    final show = shouldShowWhatsNew(
      seenId: prefs.getString(seenKey),
      currentId: WhatsNew.id,
      accountCreated: created,
      now: DateTime.now(),
    );
    if (created != null) await prefs.setString(seenKey, WhatsNew.id);
    if (!show || !context.mounted) return;

    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text(WhatsNew.title),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final item in WhatsNew.items)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(top: 2, right: 8),
                      child: Icon(Icons.check_circle_outline, size: 18),
                    ),
                    Expanded(child: Text(item)),
                  ],
                ),
              ),
          ],
        ),
        actions: [
          FilledButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Got it'),
          ),
        ],
      ),
    );
  }

  /// On Android, asks Google Play whether a newer version is out and offers
  /// to install it. Silent everywhere else, and when the app was not
  /// installed from Play (debug builds, sideloads), where Play refuses.
  static Future<void> checkForPlayUpdate(BuildContext context) async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    if (_checkedPlayThisLaunch) return;
    _checkedPlayThisLaunch = true;
    try {
      final info = await InAppUpdate.checkForUpdate();
      if (info.updateAvailability != UpdateAvailability.updateAvailable ||
          !info.immediateUpdateAllowed ||
          !context.mounted) {
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Text('A new version of ChessDiary is available.'),
          duration: const Duration(seconds: 12),
          action: SnackBarAction(
            label: 'UPDATE',
            onPressed: () async {
              try {
                await InAppUpdate.performImmediateUpdate();
              } catch (e) {
                debugPrint('In-app update failed: $e');
              }
            },
          ),
        ),
      );
    } catch (e) {
      debugPrint('Play update check skipped: $e');
    }
  }
}
