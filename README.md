<p align="center">
  <img src="assets/hermeias-patch.png" alt="HERMEiAS — Purple Onion, Signal & Network Operations" width="260">
</p>

<h1 align="center">TorNode</h1>

A one-click desktop app for self-hosting a Tor relay, bridge, or exit node.

## Screenshots

<p align="center">
  <img src="assets/screenshots/01-node-type.png" width="720" alt="Node type selection screen">
  <br><br>
  <img src="assets/screenshots/02-review.png" width="720" alt="Config review screen">
  <br><br>
  <img src="assets/screenshots/03-dashboard.png" width="720" alt="Running relay dashboard with live log">
</p>

## What it does

1. Detects a local Tor install; on Windows, offers to download the official
   Tor Expert Bundle straight from `torproject.org` over HTTPS (same source
   Tor Browser itself updates from).
2. Walks you through a short wizard: pick **bridge** (recommended — helps
   censored users, lowest operator exposure), **middle/guard relay**
   (adds network capacity, publicly listed, no exit traffic), or **exit
   relay** (highest value to the network, but you may receive abuse
   complaints tied to your IP — requires an explicit risk acknowledgment).
3. Generates a `torrc` from your answers (nickname, ports, bandwidth caps,
   exit policy) into the app's own data directory — it never touches any
   existing Tor install's config.
4. Starts/stops the `tor` process and streams its log live in the app.
5. Tracks how much data you've contributed: it reads cumulative traffic
   from Tor's local ControlPort (cookie-authenticated, loopback-only) and
   persists a lifetime total across relay/app restarts — shown on the
   dashboard as "Data contributed."

## Running it

```bash
npm install
npm start
```

## Packaging installers

```bash
npm run dist
```

Produces an NSIS installer (Windows), DMG (macOS), or AppImage (Linux) via
electron-builder.

To regenerate the README screenshots after a UI change:

```bash
npx electron scripts/capture-screenshots.js
```

## Notes on operator risk

- **Bridge / middle relay**: very low legal exposure — you're not the exit
  point for anyone else's traffic.
- **Exit relay**: you *are* the visible source IP for other people's
  traffic leaving the Tor network. Read the Tor Project's
  [exit-relay legal FAQ](https://community.torproject.org/relay/community-resources/eff-tor-legal-faq/)
  before enabling one, and consider dedicated hosting/ISP terms that permit
  it (some residential ISPs and consumer terms of service prohibit running
  an exit node from home).
- On Linux/macOS the app expects `tor` (and `obfs4proxy` for bridges) to be
  installed via your package manager rather than downloading a binary
  itself — this keeps the app from silently fetching+executing arbitrary
  code on those platforms.
