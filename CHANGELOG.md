# Changelog

All notable changes to Keylay are documented in this file.

The format is loosely based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.10.0] — 2026-12-22

Set up a shared wallet (#7). No protocol change: 0.10.0 and 0.9.x clients still connect
to each other, but a 0.9.x client shows the new key and wallet messages as plain text
(see "Older clients" below).

### Added

- **Set up a shared wallet.** A new section of the session screen collects each
  cosigner's key and builds a native-segwit multisig wallet (`wsh(sortedmulti(...))`,
  2 to 15 keys, mainnet or testnet) without hand-editing text.
  - **Two ways to build.** *Everyone builds:* every two participants swap their own
    keys in a session, then each builds the wallet in their own tab, so every key comes
    from the person it belongs to and no participant chooses another's key (recommended
    for up to four keys; a 2 of 3 takes three sessions either way). *One builder:* one
    person collects every key, builds, and sends the finished wallet. When a finished
    wallet reaches a tab that built its own, Keylay compares the two instead of offering
    an import, and names any key or number that differs. Neither route is an MSP setup
    session (MSP assembles in one session of all participants; see spec §6.6 and §14).
  - **Altered chain codes are refused.** An xpub holds a public key and a chain code
    (32 bytes that, with the public key, decide every address). A copy with the real
    public key and a forged chain code passes fingerprint and public-key checks, and every
    device shows the same addresses, but the key's owner can't sign for them. When a key
    this tab holds or sent turns up that way, in a received key, a received finished
    wallet, a key being kept, or a loaded key file, Keylay refuses it and names the key.
    Building with two such copies is refused with the same reason. The note that "your
    key is in this wallet" now compares the chain code too. Keylay can't check the chain
    code of a key it never held; the guide now says why the test spend with each signer
    matters, since it is the check that catches this.
  - **Reads keys as wallets export them**, pasted, scanned (animated UR and BBQr
    included), or uploaded: Coldcard's multisig xpub file, Sparrow's key Export…,
    Nunchuk's multisig key export, SeedSigner's static and animated xpub QR, BlueWallet's
    shared vault key, BSMS files, descriptors, and plain `[fingerprint/path]xpub` lines.
    Passport Core's multisig export, Jade's and Keystone's multisig xpub QR, Keystone's
    multisig xpub file, and Krux's multisig xpub QR are read too; their layouts come from
    each device's firmware source and have not yet been tried on the devices.
    Zpub, Vpub, and similar labels are converted to xpub or tpub.
  - **The person who made an export settles it before it travels.** An export holding
    several keys (a whole wallet's descriptor, for example) asks "Which one is yours?",
    with no default. A key without its fingerprint or path (Sparrow's xpub QR) asks for
    the master fingerprint and account number, and the key is marked "entered by hand".
    A single-signature, nested-segwit, or Taproot key is refused with a plain message
    saying what to export instead.
  - **Three ways to send.** "Send my key" sends exactly one key. "Send the finished
    wallet" sends the descriptor, policy, and name. Either person in a session can use
    both. Everything else goes through the existing relay (Start Scan and Upload File).
  - **Two choices after joining.** "Set up a shared wallet" and "Sign or send something
    else" at the top of the session screen. Each shows its own part of the page and hides
    the other; the camera, when on, shows above both. Anything that arrives from the other
    person opens the part that shows it.
  - **A progress strip**: your key, cosigners' keys, build, send or compare, everyone
    checks. It ticks off what this tab has done or received, and leaves
    "everyone checks" to the devices.
  - **"Where do I find my key?"** under Add a key: the menu path to the multisig key
    export on Coldcard, Passport Core, Jade, SeedSigner, Keystone 3 Pro (Bitcoin-only
    firmware), Krux, Sparrow, Nunchuk, and BlueWallet, and for Trezor, Ledger, and
    BitBox02 through Sparrow.
  - **The wallet you agreed on.** Everyone, builder and cosigners, chooses the agreed
    wallet (for example 2 of 3) at the top of the section. The builder can build only that
    wallet, with exactly that many keys; there is no separate "Signatures required" choice.
    A cosigner's tab refuses a finished wallet that needs a different number of signatures
    or keys, so a builder cannot quietly make it a 1 of 3 or build a 2 of 2 too early. None
    of the other checks catches a lowered threshold: the fingerprints and every device's
    addresses still match. "Send my key" waits until the agreed wallet is chosen, as MSP
    requires consent to the terms before a key is sent. The progress strip counts the list
    against the agreed total, and a saved key list keeps the agreed wallet.
  - **Builds** the one-line descriptor (`/<0;1>/*`), which Sparrow, BlueWallet,
    Coldcard, and Nunchuk import, and Coldcard's setup file. The descriptor can be shown
    as an animated UR or BBQr code, copied, or downloaded. The two-line receive/change
    form is never offered: BlueWallet counts every key twice and Coldcard fails its
    checksum.
  - **Receiving.** A received key is added to the list, marked "received from your
    cosigner". A received wallet shows its policy, name, and every fingerprint, with the
    same display and download buttons. Keylay rebuilds the received wallet from its own
    keys; if the result differs from what arrived by a single character, it is refused.
  - **Automatic confirmation.** When a finished wallet arrives, the receiving tab tells
    the sender what it found: it built the same wallet or a different one, or it accepted
    the wallet (its own key is in it and the numbers are the agreed ones), or it refused
    it and why. The sender sees the answer under "Send it, or compare", and the progress
    strip counts confirmations. The answer comes from the other person's copy of Keylay,
    not their signing device, and a dishonest cosigner could send a false one, so the
    device checks stay.
  - **Keeps the list across sessions.** A session holds two people, so a 2-of-3 takes
    more than one. The keys collected so far stay in the tab when you leave and join the
    next session; "Save keys collected so far" downloads them to a file you can load
    back. "Start over" or closing the tab clears them.
  - **No addresses in the browser.** The page shows, on the build screen and on every
    received wallet, the checks to do before funding: register the wallet on every
    device, check your own fingerprint is in it and that it needs the agreed number of
    signatures, compare the **whole** first receive
    address on every device's screen, and make a small test spend with each signer.
    Comparing only the start and end of the address is not enough (see `security.md`).
- **Paste to send.** "Sign or send something else" has a box for pasted text (a receive
  address, a PSBT copied from Sparrow as base64, a descriptor) and a "Send pasted text"
  button. Pasting sends nothing; the button does, once the other person has joined, and
  the box empties after sending and on leaving. The other person sees the text and a QR,
  labeled by type ("Bitcoin Address", "PSBT (base64)"). A note under the box says to check
  every character of a pasted address against the wallet's screen, since some malware
  swaps a copied address for its own.

### Older clients

- Key, wallet, and confirmation messages travel inside the encryption as a short JSON
  wrapper, with the same outer label as any text, so the relay cannot tell what is being
  sent. A 0.9.x client shows them as plain text. Everyone on app.keylay.org gets 0.10.0
  at once; if you host Keylay yourself, update every copy your cosigners use.

### Security (client)

- **E9, in part: messages bounced back by the relay.** One session key covers both
  directions and the encrypted header records no direction, so a malicious relay can send
  a browser its own message back and it decrypts (finding E9). For "Set up a shared
  wallet" this mattered: a bounced finished wallet showed "Same wallet as the one you
  built", as though the cosigner had built it. Key, wallet, and confirmation messages now
  name their sender's session public key inside the encryption, and a tab refuses one that
  names itself or anyone but the other person in the session, with a warning to leave the
  session. Other data (PSBTs, files, text) is still open to E9, as are the `hello` replay
  and unauthenticated control messages.
- **Private keys and SeedQRs are refused before sending.** Text with an extended private
  key written out (xprv, tprv, zprv, and the rest) or a standard SeedQR (48 or 96 digits)
  is not sent, whether scanned, pasted, or uploaded, and a message says why. Until now
  Start Scan and Upload File sent either, and a received xprv was labeled "Extended Public
  Key"; it is now labeled "Extended Private Key". Not checked: a private key inside a UR
  or BBQr code, and recovery words typed out as words.

### Changed

- **The local relay moved to `ws://127.0.0.1:15395`** (it was `ws://localhost:8080`).
  `server.js` listens on port 15395 by default, and a page served from `localhost` or
  `127.0.0.1` looks for a local relay at that address and port. Chrome and Edge try
  `localhost` as the IPv6 address `::1` first, but the relay listens only on the IPv4
  address 127.0.0.1. When another program listened on IPv6 port 8080 (phpMyAdmin, in
  testing), those browsers reached it instead and fell back to the hosted relay with the
  amber warning; Firefox didn't. Naming the address fixes that, and 8080 is the most
  common second web port. **Self-hosters:** a relay started with plain `node server.js`
  moves to 15395 by itself. A proxy that forwards to 8080 needs either `PORT=8080` when
  the relay starts or the proxy changed to 15395 (`DEPLOYMENT.md`, "Upgrading from before
  0.10.0"). app.keylay.org's relay moves to 15395 too; its proxy forwards there
  (`RELEASING.md`).
- **"Read key" is now "Read pasted text"**, and pasting reads the key at once, so the
  button is needed only after typing or editing by hand.
- **No more Sender and Receiver on the page.** Either person can send with Start Scan
  or Upload File once both have joined. The "You are the Sender" line and the
  Claim Sender Role button are gone. The relay still labels the two connections
  internally; the page ignores the label. (Finding F-04 in `security.md`, that anyone in
  a session can claim the label, no longer gives them anything.)

### Fixed

- When the person who joined first left, the relay handed the sender label to the one
  who stayed, and the page cleared what that person was looking at: a received QR or
  file vanished. It now stays.
- Start Scan now looks unavailable (faded, with a "not allowed" pointer) while you wait
  for the other person to join, and the waiting message says it will work once they are
  here. Before, it looked like a normal button and did nothing when pressed.

### Development

- `tools/wallet-setup.mjs` is inlined in `index.html` as `window.KeylayWallet`, the same
  way as the UR codec. `tools/verify-wallet-sync.mjs` checks the two copies match; CI
  runs it and `tools/wallet-setup-test.mjs` (82 tests).
- `tests/wallet-setup.spec.js`: 19 end-to-end tests, most with two browsers in one session,
  including a relay that bounces a finished wallet back to its sender.
  `tests/fixtures/wallet-setup/forged-chain-code-2of3.json`: a 2 of 3 in which the public
  test key keeps its public key but carries a forged chain code, with its genuine twin and
  Coldcard files, for testing Keylay and signing devices.
  `tests/session.spec.js` checks that both people can send, that the two choices show
  and hide their parts, that received data survives the other person leaving, that pasted
  text is sent only by its button, and that private keys and SeedQRs are refused.
  Modeled Passport Core, Jade, Keystone, and Krux exports (test keys, laid out from each
  firmware's source) are in `tests/fixtures/wallet-setup/` and tested end to end.
- The camera loop moved, unchanged, from the Start Scan handler into `beginCameraScan()`
  so both scan buttons share it.

## [0.9.3] — 2026-12-17

Client fixes, the three open client findings from the October 2026 external report
(E5, E6, E7), and contributed tooling. No protocol change: 0.9.x clients interoperate.

### Security (client)

- **E5 — replay-counter race.** Incoming data messages are now handled one at a time.
  Before, two copies of a message arriving while the first was still being decrypted
  could both be accepted, and an older message could move the receive counter backward
  and re-admit replays. A rejected message no longer changes what is on screen.
- **E6 — received file names.** A received binary file is accepted only if it is a PSBT;
  anything else is refused before it is shown or offered for saving. A PSBT is saved
  under a name Keylay chooses (`keylay-psbt-<time>.psbt`), never the sender's. The
  sender's name is shown only as a label, with control and right-to-left override
  characters removed.
- **E7 — bounded UR/CBOR decoding.** The QR decoder checks every declared length and item
  count against the data present, caps nesting, refuses indefinite and 64-bit lengths,
  rejects malformed or oversized animated-QR parts (more than 1,000 parts or 1 MB), and
  bounds the work crafted fountain parts can cause. Crafted inputs that took 12 seconds
  or hung the tab now fail in milliseconds (`tools/ur-bounds-test.mjs`).

### Fixed

- **Animated QR codes from SeedSigner** (and other devices that keep sending "fountain"
  frames after the first pass) now read reliably. The scanner used to keep only the first
  N frames, so missing one at the start stalled the capture for good.
- **Self-hosting uses the local relay.** The page's security policy blocked
  `ws://localhost:8080`, so a self-hosted setup silently fell back to the hosted relay
  (#4, contributed by SonicWizard).

### Development

- Continuous integration on GitHub Actions: vendored-library, codec-sync, crypto, and
  codec checks plus the browser suite in Chromium, Firefox, and WebKit (#6, contributed by
  SonicWizard). `npm test` works again (#5, contributed by SonicWizard).

## [0.9.2] — 2026-11-27

Client and relay fixes. No protocol change: 0.9.0, 0.9.1 and 0.9.2 clients interoperate.

### Documentation

- `DEPLOYMENT.md` now covers the listen address, `TRUST_PROXY` and the proxy header it
  depends on (external finding E4), with lines for Caddy, Nginx and a new Apache example
  that also stops Apache serving the relay's own files when its checkout is the web root.

### Fixed

- **A third person joining a full two-person session no longer retries forever.** The
  relay refuses the join with "Session is full"; the client used to treat the close as
  a network drop and reconnect about once a second indefinitely, flashing "Determining
  role…". It now tries once, returns to the join screen, and shows the refusal with the
  code kept so the person can try again later. The same applies to other refusals
  (invalid code, rate limit).
- **Reconnects are now bounded.** The retry counter was reset whenever a socket opened,
  even if the relay then refused the join, so the 10-attempt limit never took effect
  (part of external finding E9). It is now reset only when the relay admits the client
  to the session. A peer reconnecting after a network drop still retries with backoff
  if its old connection is briefly holding the slot, and gives up after 10 attempts
  (about three minutes).
- **Refusal messages are shown.** The reason the relay gave was cleared before it was
  displayed, so the join screen showed nothing.

### Relay

- **Listens only on 127.0.0.1 by default.** The relay used to accept connections on
  every network address, so anyone could reach port 8080 directly, without TLS and
  without passing through the reverse proxy. That also made `TRUST_PROXY=1` unsafe,
  because a direct client could send its own `X-Real-IP` header and evade the per-IP
  cap. The new `HOST` setting controls this; set `HOST=0.0.0.0` only if clients must
  connect to the port directly. **Self-hosters who connect to port 8080 from another
  machine must set `HOST` when they upgrade.**
- **Startup warnings for unsafe proxy settings.** The relay logs a NOTE when it is
  behind a local proxy with `TRUST_PROXY` off (every client then counts as one address,
  so the per-IP cap of 10 limits the whole relay), and a WARNING when `TRUST_PROXY=1`
  is set while it listens on a public address.
- A full session is now closed with WebSocket close code 4001 ("Session full") instead
  of a bare close. 0.9.2 clients also recognize the older relay's bare close, so the
  client fix works before the relay is updated.

## [0.9.1] — 2026-10-27

Relay-only hardening release. `server.js` changed; the client is unchanged apart from
the version number. No protocol change: 0.9.0 and 0.9.1 clients interoperate.

### Security (relay)

- **Connection error handling.** Each client connection now handles its own socket
  errors, so a malformed frame closes only that connection.
- **Session isolation.** A disconnect now updates only the session that connection
  belonged to.
- **Join validation and limits.** Session codes must match the client's 32-character
  channel format; one session per connection; connections that do not join within
  30 seconds are closed; IPv6 clients are counted per /64 for the per-address limit.

---

## [0.9.0] — 2026-09-23

Protocol **v2** — this is a **wire-breaking** release. A v2 client cannot complete a
session with a v1 client: the channel identifier, handshake authentication, session-key
derivation, and per-message authenticated header all changed. Both peers must run 0.9.0.
Because the crypto changes and the UR file-handling work are shipped together, this is a
single hash / website / Nostr cycle rather than two.

### Security (protocol v2)

- **Channel identifier is now derived from a stretched key, not from the raw code.** The
  identifier the relay sees is `SHA-256("keylay-v2-channel|" || K_code)`, where `K_code` is
  the session code run through PBKDF2-HMAC-SHA512 (300,000 iterations, fixed domain salt).
  Previously it was `SHA-256(code)`, which a relay operator could invert offline to recover
  a short code in about a day; deriving it from the stretched `K_code` removes that offline
  shortcut. [S12]
- **Handshake HMAC key and session-key salt now come from the same stretched `K_code`.** A
  single stretch feeds every code-derived value (channel id, handshake HMAC key, and the
  HKDF salt for the session key), rather than hashing the raw code separately for each. [S12]
- **The AES-GCM session key is bound to the channel and both public keys.** Session-key
  HKDF now uses `info = "keylay-v2-pair|" || channelHash || sorted(both X25519 public keys)`,
  so a key agreed for one channel/pair cannot be transplanted to another. [A3]
- **Every message carries an authenticated envelope header.** AES-GCM additional
  authenticated data is now `"keylay-v2|" || type || channelHash || format || counter`, so
  the message type, channel, payload format, and replay counter are all cryptographically
  bound to the ciphertext; a relay that alters any of them causes decryption to fail rather
  than being silently accepted. [S3]
- **Handshake KDF upgraded to PBKDF2-HMAC-SHA512.** SHA-512 raises the cost to a GPU
  attacker at no meaningful cost to a legitimate client, and the 10-character code length is
  sufficient given the stretch. [SHA-512 rider]
- **Still open, accepted by design: the PBKDF2 salt is a fixed constant (S11).** Two peers share
  nothing but the session code before they connect, so the channel identifier must be derivable from
  the code alone — which means the stretching salt must be a public constant. A relay that logs many
  channel identifiers can therefore still sweep the code space once against all of them, rather than
  once per session. What v2 changes is the price of that sweep: each candidate code now costs a full
  PBKDF2-HMAC-SHA512 stretch instead of a single SHA-256. This is inherent to the design and will not
  be "fixed"; it is why code length and alphabet matter and why the app warns on weak codes. A
  memory-hard KDF (Argon2id or scrypt) would raise the per-guess cost further but would not remove
  the amortization; it also remains blocked on browser support — the browser's native crypto API
  (Web Crypto) offers PBKDF2 only, and Keylay will not ship a hand-rolled or third-party
  implementation of a memory-hard KDF. [S11]
- **Decompression-bomb guard on BBQr 'Z' payloads.** Inflation is capped at 8 MB (far above
  any real PSBT) and aborts rather than allocating unboundedly on a malicious frame. [S4]
- **Vendored-library provenance is now verifiable.** All three inlined libraries (jsQR 1.4.0,
  qrcode 1.5.1, pako 2.1.0) are byte-identical to their published releases; the QR encoder,
  which previously did not match its published build, has been reconciled. Sources and SHA-256
  hashes are recorded in `PROVENANCE.md` and on keylay.org/verify.html, and
  `node tools/verify-vendored.mjs` checks them (it also runs as a release preflight). [S5]

### Added (UR file handling)

- **Native UR (BC-UR) codec — decode and encode, no library dependency.** Keylay now
  reassembles animated UR fountain sequences (bytewords + fountain codes + minimal CBOR) in
  original, readable code inlined in `index.html`, rather than a ~200 KB polyfilled bundle. It
  is validated against `@ngraveio/bc-ur` and `embit` as oracles (77 assertions, including
  `chooseFragments` matching bit-for-bit, byte-identical part strings, and descriptor
  checksums matching a known BIP-380 vector); see `tools/UR-CODEC.md`.
- **Received UR sequences now decode to real files, not raw UR text.** A received
  `ur:crypto-psbt` / `ur:psbt` downloads as a binary `.psbt`; `ur:bytes` (a finalized
  transaction) as `.txn`; an output descriptor (`ur:output-descriptor`, `crypto-output`, or a
  `crypto-account` wrapping one) decodes to the standard `wsh(sortedmulti(...))#checksum`
  descriptor string a coordinator like Sparrow imports — reconstructed natively from the
  tagged-CBOR tree, xpubs rebuilt via base58check, checksum per BIP-380. [TF5]
- **Decoded view for received data.** A text setup artifact (output descriptor) is shown in
  a selectable box so you can copy just the parts you need into a coordinator. A binary
  signing artifact (PSBT / raw tx) is not rendered — it shows a "Binary PSBT, N bytes"
  notice with **Download** and an optional **Copy as base64** (the paste-into-Sparrow
  bridge). PSBTs are verified on the signing device, not by eye in this app. [Phase A]
- **Show a received/uploaded item as a scannable animated QR, with a format toggle.** A PSBT
  or descriptor can be displayed for an air-gapped device to scan off the screen in two
  formats, offered as a toggle (the one you're *not* viewing appears as a button): **UR —
  loop** (a fixed set of frames looped; read by UR wallets — Nunchuk, BlueWallet, Keystone,
  Passport, Jade, SeedSigner, Sparrow; a pass-through of the arrived frames when the data came
  in as UR) and **BBQr** (read by Coldcard, BlueWallet, Sparrow; Nunchuk does not read BBQr).
  Format and payload are independent — a descriptor rides in BBQr as file-type `U`, a PSBT as
  `P`. Each is integrity-checked before display, and a long descriptor gets an animated
  sequence instead of one dense static QR. [TF2]
  - *A fountain-code (rateless) UR streaming mode was tried and removed:* BC-UR fountain parts
    were rejected by every wallet tested (Nunchuk and BlueWallet both fail on them, though
    BlueWallet reads looping UR and BBQr fine), and no wallet was found that reliably imports
    an unbounded fountain. Keylay emits only the looping pure fragments, which UR decoders
    accept.
- **Save-format dialog now offers the decoded options that were previously stubbed.** For a
  scanned PSBT: binary `.psbt` and base64. For an output descriptor (including the legacy
  `crypto-output` tree): plain text. BSMS remains intentionally out of scope — it is saved
  verbatim when received, never generated — and unsupported types fall back to raw UR.

### Fixed

- **Local QR display without a peer; send-panel controls tidied.** Uploading a file no longer
  requires a connected peer — you can load a PSBT or descriptor and show it as a QR for a
  hardware wallet sitting right next to you, no relay involved. (Start Scan still needs a peer,
  since it relays.) The sender's local UR QR now appears on the *first* click (the display
  container was staying hidden); the "Show as…" status now says to point your signing device
  at the screen rather than the ambiguous "hold your signer up until it reads them all"; the
  Clear button now hides the Show-as-… and Save buttons and wipes the display (it previously
  left them behind); and a duplicate Clear handler was removed.
- **Stale data-type label no longer lingers after leaving or swapping roles.** The scanned/
  received type label (e.g. "Output Descriptor") was only partially cleared: `lastScannedData`
  was never reset, so the label persisted next to the Start Scan / Claim Sender Role buttons
  after leaving and rejoining a channel or changing roles. Leave and role change now clear all
  scanned/received data state and hide every data-dependent control and label.
- **Receive panel clarified.** The "Received:" label now names the decoded *content* (e.g.
  "Multisig Wallet Setup", "Output Descriptor") rather than the UR container, so a text file
  in `ur:bytes` no longer reads "Transaction". The decoded box shows a single instruction
  directly above it (was two, one pointing the wrong way). The animated-QR status now reads
  "N frames cycling" and states N is the total number of frames (not how many have been read).
  The format button offers the *alternate* format from the one already on screen, removing a
  redundant control and a confusing frame-count mismatch.
- **A text file wrapped in `ur:bytes` is no longer mislabeled binary.** `ur:bytes` is a
  generic container that BlueWallet/Coldcard use for a plain-text multisig setup file and
  that others use for a raw (binary) transaction. Keylay treated all `ur:bytes` as binary, so
  a setup file showed a "binary — download only" notice instead of readable text. The decoded
  bytes are now sniffed: PSBT magic or non-text bytes stay binary (raw tx → `.txn`); valid
  printable UTF-8 (a setup file, descriptor, or BSMS) is shown as text, saved as `.txt`, and
  labeled by content (e.g. "Multisig Wallet Setup").
- **Data-type labels now name the content, consistently.** The classifier previously mixed
  content ("PSBT", "Output Descriptor") with transport ("QR Code", "BBQR", "UR Data"), so a
  plain-text descriptor even showed "QR Code". It now always names the content — PSBT, Output
  Descriptor, Wallet Descriptor, Extended Public Key, Bitcoin Address, Transaction, BSMS —
  detecting plain descriptors, base64/hex PSBTs, xpubs, and addresses, peeking the BBQr
  file-type byte, and falling back to a plain "Text" only when the content is unknowable.
- **Send-side type label moved into the "Sent" confirmation.** The standalone type label that
  sat awkwardly beside the Start Scan / Claim Sender Role buttons is gone; the content type is
  now reported in the green "Sent (encrypted): <type>" toast. The send toast names the type
  only — never a payload/address substring, which could match a poisoned look-alike. The
  receiver's type now reads as a "Received: <type>" header above its action buttons.
- **Grouped session codes now connect.** The code is displayed grouped for readability
  (`7k4m · 2xqt · b9`), but the join path only trimmed outer whitespace and lowercased — it
  did not remove the grouping separators. One participant entering the grouped form and another
  entering the plain form derived different channel identifiers and never connected, with no
  error, just an endless "connecting" spinner. `joinChannel` now treats a code's letters and
  digits as its content and removes every non-alphanumeric character before deriving anything,
  so any display grouping (or any separator a user improvises) canonicalizes to one channel and
  the app's own `·`-grouped display round-trips. Content is deliberately not restricted to the
  generator's alphabet, so user-chosen memorable codes keep working (looksLowEntropy still only
  warns); a non-ASCII look-alike letter is likewise not alphanumeric and is dropped, so a code
  carrying one fails to connect rather than silently forming a different channel. This was the
  app-side manifestation of spec defect KL-SPEC-003 (code normalization was under-specified).

### Notes

- `crypto-hdkey` and `crypto-seed` have no native decoder yet; those download as raw UR text.
  PSBTs, transactions, and output descriptors (crypto-output / crypto-account) decode natively.

---

## [0.8.0] — 2026-08-14

Security review follow-up (Phase 0 of the combined remediation plan). No wire-protocol
change — `keylay-v1` clients and these clients still interoperate.

### Security

- **Session code is no longer accepted from the URL (`?code=`).** A code placed in the query string traveled with the page request to the app host and could be recorded in its access logs, the browser's history, or the `Referer` header — which contradicts the property that the session code never reaches the server. The code is now entered manually only. Links that previously pre-filled the code via `?code=` will no longer pre-fill it. [S1]
- **Ephemeral X25519 handshake keys are now generated non-extractable.** The private key was never exported, so this is functionally invisible, but marking it non-extractable makes forward secrecy enforced by the browser itself rather than by clearing the key reference, and prevents an injected script from exporting the live private key. [S2]

### Fixed

- **UR capture progress no longer counts mixed fountain frames.** A part whose sequence number exceeds the pure-part total is no longer stored or counted, so the capture status can no longer contradict itself (e.g. showing "UR: 7/7 frames — Need: 3"). [TB2]
- **Current-generation UR type names are now recognized.** Type detection accepts both the legacy `crypto-*` names and the current names that drop the prefix — `ur:psbt`, `ur:output-descriptor`, `ur:hdkey`, `ur:account-descriptor`, `ur:address`, `ur:seed` — so a device emitting current names receives the correct label, file extension, and save-format handling instead of generic fallback. [TB3]

### Added

- **Non-blocking warning for obviously weak hand-typed session codes.** When a manually entered code has very few distinct characters or is a strictly sequential run, a soft warning suggests using "Generate Random." The random generator is unaffected, and the warning never blocks joining. [S6]

---

## [0.7.2] — 2026-07-27

### Fixed

- **Production connections mislabeled as "Local Server".** The connection logic hardcoded the `'local'` label for the first connection attempt. On a page served from `localhost` — where the first attempt genuinely targets `ws://localhost:8080` — that label was correct, but on `app.keylay.org` the first and only attempt is the cloud relay, so every production session ever made displayed "🟢 Local Server • Encrypted." The production path now labels its connection correctly ("Cloud Relay • Encrypted"), and its failure message no longer tells hosted users to start a local server. Reported by a user who noticed their phone claiming a local server.

---

## [0.7.1] — 2026-07-27

### Fixed

- **False-positive compatibility warning on iOS 17.4+.** The browser-support check now distinguishes between two failure modes: a non-secure context (`http://` or `file://` URL, where `crypto.subtle` is undefined by spec) and a genuinely unsupported browser. Previously both cases showed the same "browser unsupported" banner, causing iOS 17.6 users to see the warning when accessing the app over HTTP or opening it as a local file. The banner now correctly tells HTTPS users their browser is fine and explains the HTTPS requirement instead.

- **Auto-reconnect on transient disconnects.** A network blip, server hiccup, or brief iOS background suspension no longer dumps both peers back to the join screen. The app now retries silently in the background with exponential backoff (1 s → 2 s → 4 s → 8 s → 16 s → 30 s, up to 10 attempts / ~5 minutes). Each reconnect performs a fresh X25519 handshake and derives a new session key. If all retries are exhausted the user is returned to the join screen with the session code pre-filled.

- **Session code preservation.** The session code is now kept or cleared based on the reason for leaving, not unconditionally wiped on every exit:
  - Transient disconnect or reconnect failure: code kept, reconnect attempted.
  - 60-minute hard cap: code kept — user can immediately start a new session on the same channel.
  - User clicks Leave: code kept — user may want to return or share it.
  - 15-minute idle timeout: code cleared — session was abandoned; leaving the code visible on a shared device is a security liability.

- **Idle timeout with network already down.** Previously, if the WS was already closed when the 15-minute idle timer fired (e.g. after a long iOS background suspension), `leaveChannel()` was called without the code-capture step, silently clearing the session code. The direct path now consistently matches the onclose path.

- **Receiver controls hidden for plain-address QR.** When the sender relayed a plain-text QR (e.g. a bare Bitcoin address scanned from a Coldcard), the receiver's Download and Copy buttons stayed hidden because only the BBQR, UR, and binary branches showed `#receiverControls`. The plain-QR branch now shows the controls, and a Copy button has been added alongside Download for all received text payloads.

- **Third-party join disrupting active session.** If a third party entered the session code and clicked Join Session while two peers were already active, their hello (sent in `broadcastHello()` immediately after `ws.onopen`) could reach the server before the session-full close handshake completed. The server forwarded it, and both active peers — seeing a signature-valid hello with an unknown pubkey — treated it as a peer reconnect and reset their session keys. The server now validates that hello and data messages originate from a registered session member before forwarding. The client-side reset guard is also tightened.

- **QR not square on high-DPR mobile.** Added `max-width: 100%; height: auto; aspect-ratio: 1 / 1` to `#qrCanvas` and `#qrDisplayImg`. Previously the canvas had no width constraint and could render non-square on narrow high-density screens when the browser's layout engine scaled width independently of height.

- **BBQR PSBT encoding for large files.** Replaced `btoa(String.fromCharCode(...bytes))` with a chunked encoder that avoids the JS engine spread-argument limit (~65 535). For PSBTs with many inputs the spread could silently truncate the byte array, producing a valid-but-incomplete PSBT that Coldcard rejected with "no key path information."

### Changed

- **Cloud-relay fallback is now visibly flagged.** When the app is served from `localhost` and the local relay attempt fails, rolling over to the hosted relay no longer shows the standard green "Cloud Relay" pill. A distinct amber status state — "⚠️ Local relay unreachable — using cloud relay (app.keylay.org) • Encrypted" — is shown instead (light- and dark-mode styles), the connecting status says why the relay changed, and an unconditional `console.warn` records the fallback. The indicator persists across reconnects and resets on leave/rejoin. A deliberate cloud connection still shows the normal pill.

- **Footer privacy claim corrected.** "No IPs logged" → "No full IPs logged," matching the truncated-IP (/16 prefix) logging disclosed in the security review and README.

- **README rewritten for accuracy.** Corrected the secure-context explanation (`file://` is potentially trustworthy per spec; `localhost` remains the universal recommendation), replaced "no external dependencies" with "vendored and inlined at pinned versions," scoped the relay metadata claim to application-layer with connection-layer visibility conceded, documented the three run modes as explicit trust tiers with a verification section, and reconciled the roadmap with keylay.org.

- **Timeout warnings.** A non-blocking orange banner now appears 2 minutes before either timeout fires:
  - *Idle warning* (fires at 13 min): includes a "Keep session alive" button that resets the idle timer and dismisses the banner. Auto-dismisses if data activity resumes.
  - *60-minute cap warning* (fires at 58 min): informational only; the hard cap cannot be extended.

- **`leaveChannel()` no longer clears the code input.** Code preservation is now the caller's responsibility, making the policy explicit at each call site rather than buried inside a shared teardown function.

- **Session start time persists across reconnects.** The 60-minute hard cap is measured from the original `sessionStart`, not from each individual WebSocket connection. Reconnecting at minute 55 does not reset the clock.

---

## [0.7.0] — Unreleased

First public release. Pre-publication development history is internal and is not retroactively documented here.

### Features

- End-to-end encryption for all relayed data: AES-256-GCM session keys derived from X25519 key exchange via HKDF, with PBKDF2-SHA256 (300,000 iterations) deriving the HMAC key that authenticates the handshake.
- BBQR encode and decode (Coldcard format), supporting H, Z, and 2 BBQr encodings. Zlib decompression uses the browser-native `DecompressionStream` API — no external library.
- BC-UR2 decode (Keystone, Passport, Jade, Foundation animated QR formats).
- Binary PSBT relay: senders can upload a `.psbt` file; receivers download the original bytes with the correct filename and extension.
- "Show as QR for Coldcard" — receivers can render an incoming PSBT locally as animated BBQR for direct Coldcard scanning, no relay round-trip needed.
- Save-format dialog with context-aware options based on the detected QR data type (`crypto-output`, `crypto-psbt`, `crypto-hdkey`, `crypto-account`, `bbqr`).
- Configurable channel code with auto-fallback from a local relay (`ws://localhost:8080`) to the public relay (`wss://app.keylay.org/ws`).
- Single self-contained HTML file: no build step, no framework, no runtime dependencies on external CDNs. Inlined libraries: [jsQR](https://github.com/cozmo/jsQR) for scanning, [qrcode.js](https://github.com/soldair/node-qrcode) for generation.

### Security hardening

- **Content-Security-Policy** meta tag with `default-src 'none'`, narrow allowlists per resource type, and `connect-src` restricted to same-origin and `wss://app.keylay.org`. All five prior inline `onclick=` handlers migrated to `addEventListener` so the policy is tightenable later. Hash-pinning of inline `<script>` blocks remains tracked as the lone open hardening item; see `PLANNED_FEATURES.md`.
- **WebSocket frame-size cap** (`MAX_PAYLOAD_BYTES`, 256 KB) enforced at the protocol layer.
- **Per-connection rate limit** via token bucket: burst 5, sustained 1 message/second.
- **Concurrency caps**: 10 concurrent connections per IP, 100 concurrent globally, both enforced before session admission.
- **Session lifetime**: 15-minute idle timeout (bumped on every data/hello message) and a 60-minute hard maximum, both enforced server-side. The client mirrors both timeouts and wipes `sessionKey`, `ephemeralKeyPair`, `hmacKey`, and counters on expiry.
- **Pre-handshake buffer cap**: client-side message buffer bounded to 32 entries with oldest-drop-on-overflow.
- **WebSocket liveness**: ping every 30 seconds; sockets that fail to pong before the next sweep are terminated.
- **Truncated-IP logging**: `server.js` writes only /16 (IPv4) or /32-hextet (IPv6) prefixes to its log; full addresses are held in memory only for the per-IP cap and are never persisted.

### Documentation

- README's privacy claim rewritten from the imprecise "no metadata collected" to a precise enumeration of what is logged (truncated prefixes for rate-limit triage and country-level aggregation, on a 7-day window) and what is never logged (channel codes, channel hashes, session content, message counters).
- New `DEPLOYMENT.md` covering systemd unit, reverse proxy + TLS via Caddy or nginx, optional security headers, log handling, and the deploy/update loop.
- New disclaimer section in README and a footer notice in the app pointing users to it.

### Known limitations

- Alpha software. No formal third-party security audit has been performed.
- Hash-pinning of inline scripts under CSP is deferred until either a build step exists to recompute hashes per edit, or the inline blocks stabilize. See `PLANNED_FEATURES.md`.
- Meta-tag CSP cannot honor `frame-ancestors`, `report-uri`, or `sandbox`. Setting `frame-ancestors 'none'` via an HTTP header at the static-hosting layer is recommended for deployments that control that layer; see `DEPLOYMENT.md`.
