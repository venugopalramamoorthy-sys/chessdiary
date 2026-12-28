# Play releases from the command line

Uploads the Android App Bundle to a Google Play testing track and promotes a
tested build to production, using the Google Play Developer API.

## One-time setup

1. The Google Play Android Developer API is enabled in the Google Cloud project
   `chessdiary-7f1e3`.
2. A service account (`play-publisher@…`) with no Cloud roles. Its JSON key
   lives outside the repo, by default at `~/.secrets/play-publisher.json`
   (override with `PLAY_SERVICE_ACCOUNT`). **Never commit it.**
3. In Play Console > Users and permissions, the service account is invited
   with access to ChessDiary only: view app information, release to testing
   tracks, manage testing tracks, and release to production.
4. `cd tools/play-release && npm ci`

The AAB must be signed with the upload key Play has on record
(`android/key.properties` + keystore, both gitignored).

## Use

```bash
flutter build appbundle --release            # bump version in pubspec.yaml first
cd tools/play-release
node play.js status                          # what is on each track
node play.js upload --notes "What's new..."  # AAB -> internal testing
node play.js promote --fraction 0.2          # tested internal build -> production, 20%
node play.js rollout --fraction 0.5          # widen the staged rollout
node play.js rollout --full                  # 100%
node play.js rollout --halt                  # stop the rollout (resume with --resume)
```

`upload` never targets production; production only ever gets a build that is
already on a testing track. Google still reviews every production release.

If a commit fails with a `changesNotSentForReview` message, re-run with
`--not-sent-for-review` and press "Send for review" in Play Console.
