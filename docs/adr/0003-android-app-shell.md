# 0003: The Android app is a native shell of amasser.keyforge.cards

Status: accepted (2026-12-17).

## Context

The user wants to scan decks on a phone (ADR 0001). The rules:

- Deck codes do not go to a keyforge.cards (kf.c) server.
- The phone does not need a desktop browser that is open.

A web page on kf.c cannot call Master Vault (MV). CORS stops the call, and
the page cannot read the MV `auth` cookie. A native app can:

- It reads cookies from its own WebView, also HttpOnly cookies.
- It sends HTTP from native code, so CORS does not apply.

The Sync, Settings and mapping pages already live on
amasser.keyforge.cards (templ and Datastar). The sync engine (`src/sync.ts`,
`src/sites/*`) lives in this repository. The site clients take an injected
`Fetch`, and `Store` takes a `KV` interface.

## Decision

**The app is a Capacitor shell. It loads amasser.keyforge.cards and runs
the Amasser engine in the page with native HTTP and native storage. Android
comes first. iOS comes in version 2.**

### One engine interface

- The scan page and the sync page call one `engine` object: `scan`,
  `queue`, `retry`, `retryAll`, `status`, `onChange`.
- Desktop: the object sends messages to the extension through the existing
  `postMessage` bridge (`src/content-amasser.ts`).
- App: the object runs the engine bundle in the page. It uses `CapacitorHttp`
  for `Fetch`, and `@capacitor/preferences` for `KV`.
- The page does not know which engine it has.

### Scope of version 1

- The app does the scan path only: register in MV, mark as mine on kf.c,
  and file the deck (ADR 0001, ADR 0002).
- The full sync (DoK, TCO) stays on desktop. A full sync in the app would
  run a second sync next to the desktop sync. Decide this with the iOS
  release.

### Sign-in

- MV: the user signs in on keyforgegame.com in a WebView. The app reads the
  `auth` cookie from the native cookie store (`CookieManager` on Android).
  The token stays on the device.
- kf.c: the user signs in on login.keyforge.cards in a WebView. The app gets
  an extension token (`POST /api/extension/token`). The account page shows
  the app as a connected device that the user can revoke.
- Test first that the MV sign-in works in a WebView.

### Finish the queue

- When the queue is not empty, an Android foreground service shows the
  notification "Amasser: syncing 12 of 20" and keeps the process alive.
- Test first that the WebView JavaScript runs with the screen off.
- If it does not run, use a fallback: when the app goes to the background
  with a queue, show the notification "8 decks not synced: open Amasser to
  finish".
- The page shows the banner from ADR 0001.

### Offline

- A service worker caches `/scan` and the engine bundle.
- The queue and the slot picks work offline. They send to MV and kf.c when
  the network returns.
- The other pages need the network.

### Repository layout

```
keyforge-amasser/
  src/                 extension and shared modules
  app/
    package.json       Capacitor and its plugins
    capacitor.config.ts
    vite.config.ts     alias to ../src
    src/               engine glue: fetch.ts, kv.ts, mvlogin.ts, service
    android/           made by `npx cap add android`, kept in git
```

- Import the shared code through the Vite alias. Do not make a pnpm
  workspace package now. `pnpm-workspace.yaml` comes from project-standards.
- Tag app releases `app-v*`, apart from the extension releases.

### Distribution

- Start with a signed APK as a GitHub release.
- The user adds Google Play later. Use Play App Signing with an own upload
  key. A phone with the sideloaded APK must reinstall the Play build once.
- A new personal Play account needs a closed test with 12 testers for 14
  days before the first production release.

### iOS (version 2)

- Apple rejects an app that only shows a website (guideline 4.2). Add native
  screens (the scanner and the queue) before the iOS release.

## Consequences

- The app needs the network to load the site the first time.
- A change to the site or the engine bundle reaches the app without an app
  release.
- The engine must not use `chrome.*` outside `src/bg.ts` and the content
  scripts.
