# Keylay

**Encrypted QR relay for remote multisig Bitcoin coordination**

Protocol: https://github.com/KeylayBTC/msp (the Multisig Session Protocol draft that Keylay is the basis for; see spec §14 for how the shipping app differs)

Keylay enables geographically separated participants in a multisig wallet to set up and use their air-gapped wallets safely together — without accounts, email, phone numbers, or a trusted server. It bridges air-gapped signing devices across locations using an encrypted relay and direct BBQR display or SD card file transfer.

> **Alpha.** Keylay is functional but under active development. Features will expand and the protocol will evolve. Feedback from early users is welcome and shapes the roadmap.

## The Problem It Solves

A multisig wallet with remote co-signers requires participants to exchange xpubs, wallet descriptors, and signed PSBTs. Email or a messaging app exposes the information to third parties. Air-gapped signing devices provide high security, but their use creates a coordination problem: how do you communicate between a cold wallet in one place and a coordinator in another?

Keylay solves the coordination layer without compromising the air gap.

## Primary Workflow: Remote Multisig Setup

**Set up a shared wallet (v0.10.0).** Keylay can now build the wallet itself. Everyone first chooses the wallet they agreed on (for example 2 of 3). In a session, each person opens "Set up a shared wallet", pastes, scans, or uploads the key their device exports for a multisig wallet, and presses "Send my key"; anyone who will build also keeps their own key with "Keep this key here". A session holds two people, so the list stays in the tab between sessions and can be saved to a file. Then there are two routes. **Everyone builds:** every two people swap keys once, and each presses "Build the wallet"; the same keys give the same wallet in every tab, so no one chooses another person's key, and two people who built can send each other their build to have Keylay compare them. **One builder:** one person collects every key, builds, and sends the finished wallet to each cosigner with "Send the finished wallet"; each cosigner's Keylay answers automatically whether it accepted the wallet. Every cosigner then registers the wallet on their own signing device, checks that their key is in it and that it needs the agreed number of signatures, and compares the **whole** first receive address on every device's screen before anyone sends money to it. Keylay computes no addresses itself. Native-segwit multisig (`wsh(sortedmulti(...))`), 2 to 15 keys. Guide: [keylay.org/guide-shared-wallet.html](https://keylay.org/guide-shared-wallet.html).

The same setup also works with coordinator software building the wallet, using Keylay only to relay QR codes:

**Step 1 — Share xpub with coordinator**

The co-signer's cold wallet displays an xpub or key info as an animated QR sequence. The co-signer opens Keylay, clicks Start Scan, and scans it. The data is encrypted within the local browser and relayed to the coordinator's browser, which re-renders the QR frames. The coordinator scans those frames into their coordinator software on their laptop or cold wallet (or downloads and transfers via SD card) and imports the key.

**Step 2 — Send wallet descriptor back**

The coordinator's software or device collects the xpub or key info from all signers, creates the multisig wallet, and exports the full wallet descriptor as an animated QR. The coordinator scans the QR code into Keylay and relays it back to every co-signer. The co-signer's browser renders the descriptor QR frames, which the cold wallet scans to complete multisig setup.

**Step 3 — Coordinate signing**

When a transaction needs signing, the coordinator sends a QR or uploads the `.psbt` file to Keylay. The remote co-signers' browsers receive it, click "Show as QR for Coldcard," and use their cold wallet to scan the displayed QR code. The cold wallet signs and displays the signed PSBT as BBQR. The co-signer scans it back into Keylay and the coordinator downloads the signed binary for combining and publishing.

No payload data touches the relay server in readable form at any point.

## Supported Workflows

| Workflow | How |
|---|---|
| Build a multisig wallet from cosigners' keys | Set up a shared wallet → choose the agreed wallet → "Send my key" → everyone builds, or one builder presses "Build the wallet" and sends "Send the finished wallet" to each cosigner |
| Share xpub → remote coordinator | Scan cold wallet's animated QR → relayed → coordinator scans from browser |
| Receive wallet descriptor from remote coordinator | Coordinator scans descriptor QR → relayed → co-signer's cold wallet scans from browser |
| Send PSBT to remote Coldcard | Upload `.psbt` → relayed → remote clicks "Show as QR" → Coldcard scans BBQR |
| Receive signed PSBT from remote Coldcard | Scan Coldcard's BBQR → relayed → remote downloads binary `.psbt` |
| Local PSBT → Coldcard (no relay) | Upload `.psbt` → "Show as QR" → Coldcard scans directly from screen |
| Any QR → remote display | Scan any QR → relayed and re-rendered for the other person |
| Receive address or other text → the other person | Sign or send something else → paste into the box → "Send pasted text" → shown as text and a QR, labeled by type |

Supports **BC-UR2** and **BBQR** (Coldcard) animated QR formats, plus raw static QR and binary file transfer. BC-UR2 wallets such as Keystone, Passport, Jade, SeedSigner, and Sparrow are reported to work; the flow has been tested end to end with Sparrow + Coldcard Q.

## How It Works

### Session Setup

1. Both parties open the app (hosted at `app.keylay.org`, served locally, or fully self-hosted — see [Choosing How to Run Keylay](#choosing-how-to-run-keylay))
2. Share a secret channel code out-of-band (through a channel you trust — it never touches the server)
3. Both enter the code and choose **Set up a shared wallet** or **Sign or send something else**. Once both have joined, either person can send; there is no sender or receiver role to claim.

### Data Path

1. One person scans a QR or uploads a file from a cold wallet
2. Payload is encrypted client-side with AES-256-GCM (session key derived from X25519 key exchange via HKDF; the channel code authenticates the handshake via HMAC)
3. Encrypted blob is relayed via WebSocket — the server sees only ciphertext
4. The other person's browser decrypts and renders the QR frames and presents the binary file for optional download
5. The other person scans the QR code or transfers the file to coordinator software or a cold wallet

### Security Model

- The channel code is used only for key derivation and is never sent to the server
- The relay never sees plaintext, the raw channel code, file names, or payload contents. It does see each message's transfer format (QR, UR, BBQr, or file) and sequence counter, which travel in the envelope next to the ciphertext. Like any relay, it can also observe connection-layer metadata: IP addresses, message timing, ciphertext sizes and counts, and which two connections are exchanging data. This is inherent to any relayed transport and is stated here so you can weigh it; the planned Nostr transport would remove dependence on a single relay operator, but it would not hide this metadata from whichever relay carries the session
- No accounts, no databases. The hosted relay at `app.keylay.org` writes operational logs limited to truncated IP prefixes (first two octets for IPv4, first two hextets for IPv6) for rate-limit triage and country-level aggregation; logs rotate on a 7-day window. Full IP addresses, channel codes, channel hashes, session content, and message counters are never logged
- Encryption: AES-256-GCM session keys derived from X25519 key exchange (HKDF), bound to the channel and both public keys; every message's type, channel, format, and counter are authenticated alongside the ciphertext. The session code is stretched once with PBKDF2-HMAC-SHA512 (300,000 iterations) and that stretched key derives everything code-dependent — the channel identifier the relay sees, and the HMAC key that authenticates the handshake (protocol v2, since v0.9.0)
- The app hard-fails without encryption: in a browsing context where the Web Crypto API is unavailable, Keylay displays a warning banner and disables the Join button. It never falls back to sending data unencrypted — there is no code path that sends payload data unencrypted (the handshake and control messages, such as the public-key `hello`, are plaintext JSON by design)
- Security reviews so far: five internal, AI-assisted review revisions and one external researcher report (October 2026); no independent audit yet. The internal review is published at [keylay.org/security.html](https://keylay.org/security.html), and the full report of the five revisions is `Keylay_Security_Review_v5.pdf`. The relay findings from the external report are fixed in v0.9.1; open findings are listed on the security page. An independent third-party audit is on the [Roadmap](#roadmap)

## Technology

- Single self-contained HTML file — no build step, no framework, no network-loaded dependencies (nothing fetched from a CDN at runtime)
- Three third-party libraries are vendored and inlined at pinned versions, so the code you audit is exactly the code that runs:
  - QR scanning: [jsQR v1.4.0](https://github.com/cozmo/jsQR)
  - QR generation: [qrcode v1.5.1](https://github.com/soldair/node-qrcode)
  - Zlib compression (BBQr 'Z' encoding): [pako v2.1.0](https://github.com/nodeca/pako) — required because `CompressionStream('deflate')` produces RFC 1950 output (78 9C header) that Coldcard Q rejects; pako's `deflateRaw` with `windowBits: 10` produces the raw DEFLATE format the spec requires
  - Each inlined block is byte-identical to its published release; the sources and SHA-256 hashes are recorded in [PROVENANCE.md](PROVENANCE.md) and published on [keylay.org/verify.html](https://keylay.org/verify.html), and `node tools/verify-vendored.mjs` checks them
- BBQR encode/decode: implemented natively per the [BBQr spec](https://github.com/coinkite/BBQr)
- WebSocket relay (`server.js`) — a single Node.js file, no database or stored server-side state (session state is held in memory only)

## Choosing How to Run Keylay

There are three ways to run Keylay, in increasing order of trust removed from the operator:

**1. Hosted app (convenience tier).** Open [app.keylay.org](https://app.keylay.org). The relay only ever sees ciphertext, but the *application code* is delivered to your browser on every load — you are trusting that the served code matches the published source at that moment. This is the right tier for evaluating Keylay and for threat models where a targeted, per-load code swap by the host is not a concern.

**2. Local app + hosted relay (recommended for higher-threat use).** Serve `index.html` locally from a copy you verified, and let it use the hosted relay. This removes the code-delivery trust entirely — the relay still only sees ciphertext, and the code executing in your browser is the code you audited. **Both peers must run the same protocol version:** v0.9.0 introduced protocol v2, and a v0.9.x client cannot complete a session with a v0.8.x client (the two derive different channel identifiers and never meet). v0.9.0 and v0.9.1 clients do work together — both speak protocol v2, and v0.9.1 changed only the relay. If you self-host, check out the release tag that matches what your peer runs — for the hosted app, that is the latest tag on [keylay.org/verify.html](https://keylay.org/verify.html). No Node.js required:

```bash
python3 -m http.server 8081   # or any static file server
# Open http://localhost:8081/index.html
```

With no local relay running, the app automatically falls back to the hosted relay at `wss://app.keylay.org/ws` and **displays a visible amber status indicator showing that the cloud relay is in use** (a fallback is never silent). This is an intentional, supported mode, not a degraded one.

**3. Full self-hosting.** Run both the app and the relay yourself:

```bash
node server.js                # relay on ws://127.0.0.1:15395
python3 -m http.server 8081   # static server for index.html
# Open http://localhost:8081/index.html
```

The connection status indicator always shows which relay you are connected to: green "Local Server" for your own relay, "Cloud Relay" for the hosted one, and the amber warning state when a local relay was expected but unreachable. To point at a different relay, edit `WS_LOCAL_URL` / `WS_CLOUD_URL` in `index.html` and add the new origin to the `connect-src` entry in the `Content-Security-Policy` meta tag.

> **Self-hosting and the page's security policy.** The page's Content-Security-Policy (CSP — the browser rule list in `index.html` that controls which servers the page may connect to) allows the hosted relay and a local relay at `ws://127.0.0.1:15395`: `connect-src 'self' ws://127.0.0.1:15395 wss://app.keylay.org`. Before v0.9.3 the local relay was blocked and the app silently fell back to the cloud relay; from v0.9.3 to v0.9.x the local relay was `ws://localhost:8080`. If you run `server.js` on another port (`PORT=…`), edit `WS_LOCAL_URL` and `connect-src` to match. A relay at any other address must be added to `connect-src`. The status indicator shows which relay you reached: green "Local Server", "Cloud Relay", or the amber warning.

See `DEPLOYMENT.md` for a complete production setup guide including SSL and process management.

### Why `localhost` and not `file://`

Serve the file over `localhost` rather than double-clicking `index.html`. The [Secure Contexts spec](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts) treats `file://` URLs as potentially trustworthy, and current Chrome and Firefox do expose `crypto.subtle` there — but browser behavior on `file://` is not uniform (Safari and iOS differ), and camera access for QR scanning is separately restricted on `file://` in some browsers. `localhost` is treated as a secure context by all major browsers, so the one-line static server above is the reliable universal path — no self-signed certificate needed. If you do open the app in a context without Web Crypto support, it refuses to join a session and tells you why, rather than degrading.

### Verifying What You Run

For local use, run code pinned to a release, not a live download:

```bash
git clone https://github.com/keylaybtc/keylay
cd keylay
git tag -l            # list release tags
git checkout <tag>    # pin to a release
git log -1            # record the commit hash you are running
```

Git commit hashes are content-addressed, so pinning to a tag and recording its commit hash gives you a stable reference you can compare against what others report and against future releases. For the highest-threat use, review `index.html` itself — it is a single readable file and the complete client — before serving it.

## Roadmap

A summary of [PLANNED_FEATURES.md](PLANNED_FEATURES.md), which has the reasoning behind each item.

Near-term:

- [ ] The findings still open from the October 2026 external report (E4, E8, and part of E9 — see the security page)
- [ ] Comparison-code pairing — a short code both people compare to confirm they reached each other (challenge/response pairing), checked out-of-band before any transfer
- [ ] More wallet guides — step-by-step setup and signing flows for major wallet and coordinator combinations (Sparrow + Coldcard Q and shared-wallet setup guides available)
- [ ] Connection quality indicator and receiver count display
- [ ] Timed capture mode — capture every frame of a fountain-coded QR sequence (BC-UR2 sends more frames than the minimum needed), for exact reproduction workflows

Next:

- [ ] Nostr transport — Nostr relays become the primary channel with WebSocket as fallback. Nostr is still relayed, not peer-to-peer: it removes dependence on a single relay operator, but the relays still see connection metadata
- [ ] Multi-party sessions — more than two participants, with a declared signer count and slot-based key collection, so a whole wallet can be set up in one session (v0.10.0 builds the wallet in the browser, but each session still holds two people)

Longer-term:

- [ ] Persistent / resumable sessions — named sessions with store-and-forward delivery over Nostr, so participants can coordinate asynchronously
- [ ] PWA support (progressive web app — installable from the browser) — mobile use without an app store
- [ ] Memory-hard KDF upgrade — replace PBKDF2 with Argon2id or scrypt for the handshake key derivation (KDF: key-derivation function, the step that stretches the session code into keys). **Blocked on browser support:** the browser's native crypto API (Web Crypto) offers PBKDF2 but no memory-hard KDF, and Keylay will not ship a hand-rolled or third-party implementation of one. This unblocks only if browsers add it natively; it would then be a breaking protocol change requiring a migration plan
- [ ] CSP hash-pinning — replace `'unsafe-inline'` in the Content-Security-Policy with a per-script `sha256-` hash, so the CSP also stops injected inline scripts from executing (today it only limits where they can send data)
- [ ] Independent third-party security audit — so far there have been five internal, AI-assisted review revisions and one external researcher report (October 2026); no independent audit yet. An audit is planned before the project exits alpha

## Disclaimer

Keylay is provided "as is" without warranty of any kind, express or implied. Use at your own risk. The authors are not liable for any loss of funds, keys, data, or privacy resulting from use of this software, including bugs, protocol weaknesses, dependency compromise, or operator error.

This software has not received a formal third-party security audit. Do not use Keylay to coordinate multisig wallets controlling more value than you are willing to lose to undiscovered bugs.

Always verify on your hardware wallet's screen what you are signing. Keylay relays data; it cannot guarantee what your co-signers' devices receive or display, and it cannot substitute for the verification step on your own signing device.

## License

[MIT](LICENSE) — Copyright (c) 2025 Stan Reeves

## Links

- Website: [keylay.org](https://keylay.org)
- App: [app.keylay.org](https://app.keylay.org)
- GitHub: [github.com/keylaybtc](https://github.com/keylaybtc)
- X: [@keylaybtc](https://x.com/keylaybtc)
- Nostr: [npub1amg…qns](https://njump.me/npub1amgnj87xwh9t9zd9u0vy3tw0fjxumt8ajx858ej6qdmm3pj4qnsskjj03e)
