# 0005: Publish the extension and the app from CI

Status: accepted (2026-12-17).

## Context

Today the user publishes the extension by hand:

1. Commit "build: release Amasser X.Y.Z", which sets the version in
   `manifest.json` and `package.json`.
2. Run `vp run pack` to make the zip.
3. Upload the zip to the Chrome Web Store and to Firefox Add-ons (AMO).

The project-standards CI/CD workflow (`.github/workflows/cicd.yaml`) makes
a repository release (`v0.9.x`) on each push to main, also for a docs
commit. Those tags are not the store version (2.3.2). A store release on
each push would start a store review for each commit.

ADR 0003 adds an Android app with `app-v*` tags. The user adds Google Play
later, and iOS in version 2.

The infrastructure repository keeps secrets in sops files
(`secrets/*.sops.json`). Its GitHub repositories module does not set
Actions secrets yet. The CI already uses GCP Workload Identity Federation
(WIF) for the Cloud Run deploys.

## Decision

**A separate workflow, `.github/workflows/publish.yaml`, publishes a store
build when a commit on main changes a version: `manifest.json` for the
extension, `app/package.json` for the app. The repository tags of
project-standards stay as they are.**

### Trigger

- `on: push` to main, with `paths: [manifest.json, app/package.json]`, and
  `workflow_dispatch` with a target input for a manual rerun.
- A job compares the version with the version in the parent commit. It
  publishes only a target whose version changed.
- Add `vp run release <version>` (extension) and `vp run release:app
  <version>` (app). Each script sets the version in all files and makes the
  commit "build: release Amasser X.Y.Z" or "build: release Amasser app
  X.Y.Z". A push then publishes.
- Do not edit `cicd.yaml`. project-standards makes it.

### Extension

1. Run `vp check` and `vp test`. Stop on a failure.
2. Run `vp run pack` for the Chrome zip and the Firefox zip.
3. Make a GitHub release `ext-vX.Y.Z` with the two zips.
4. Chrome Web Store: upload and publish with the Chrome Web Store API (v2)
   for the item `nmlpikoganplgciecgaboddhndemaohl`. Get the access token
   from a GCP service account through WIF, so CI has no stored key. Add the
   service account in the Chrome Web Store developer dashboard.
5. AMO: run `web-ext sign --channel listed --upload-source-code <zip>
   --approval-timeout 0`, with the AMO JWT issuer and secret. The source
   zip is `git archive HEAD`. The listing notes tell the reviewer how to
   build it (`vp install`, `vp run pack`).
6. Do not wait for the store reviews. Post the result to the Discord
   release channel, like the other releases.

### Android app

1. Set up Java 21 and the Android SDK. Run `vp install` and `npx cap sync
   android` in `app/`.
2. `versionName` is the version in `app/package.json`. `versionCode` is
   `major * 10000 + minor * 100 + patch`.
3. Run `./gradlew assembleRelease bundleRelease`. Sign with the release
   keystore from the secrets.
4. Make a GitHub release `app-vX.Y.Z` with the APK.
5. Google Play (later): upload the AAB to the internal track with
   `gradle-play-publisher` or `r0adkll/upload-google-play`, through a
   service account. The user promotes a build to production by hand. Add
   this step after the user makes the Play account and the first manual
   upload.

### Keystore

- Make the release keystore once. Keep it in the infrastructure sops file
  and in a backup outside GitHub.
- The same key is the Play upload key (Play App Signing). If the key is
  lost, a sideloaded install cannot update.

### Secrets

- The publish job signs in through WIF as `amasser-publish`. Only this
  repository can use the account. The infrastructure stack
  `gcp/apps/keyforge-amasser` makes it.
- `secrets/amasser.sops.json` in the infrastructure repository holds the AMO
  JWT issuer and secret and the Chrome Web Store publisher ID. CI syncs it to
  the Secret Manager secret `amasser`, which the job reads. This replaces
  GitHub Actions secrets, so the GitHub module needs no change.
- Later, the keystore (base64), its password and the key alias go in the same
  file.
- The Chrome Web Store needs no stored secret. It uses a WIF access token
  with the `chromewebstore` scope.

### Store listings

- Keep the listing text and the screenshots in `store/` in this repository.
- AMO and Play take the listing from the API (AMO through `web-ext`, Play
  through fastlane `supply` metadata or `gradle-play-publisher`). The
  Chrome Web Store API cannot change the listing. The user copies changes
  there by hand.

### iOS (version 2)

- Use fastlane with an App Store Connect API key on a macOS runner. Upload
  to TestFlight. The user submits for review by hand.

## Consequences

- The store version and the repository tags stay apart. The GitHub
  releases `ext-v*` and `app-v*` show the store versions.
- Verify that svu (project-standards) ignores tags that do not start with
  `v`. If it reads `ext-v*` or `app-v*`, change the tag names.
- Verify that the Chrome Web Store API accepts a WIF token for the service
  account. If not, store a service account key in the sops file.
- A version bump is the only manual step for a store release.
