# Keylay Development Plan

This is the detailed public plan for Keylay. The README's Roadmap section and the status section on [keylay.org](https://keylay.org) are summaries of this file; if they ever disagree, tell us — consistency between them is a stated goal, not an accident.

Keylay is alpha software built by a small team. Items here are intentions with reasoning attached, not commitments with dates. Where a design has a known hard problem, the problem is written down here before the feature ships — if you spot a flaw in the reasoning, [we want to hear it](mailto:contact@keylay.org).

The plan is grouped as **Near-term** (the next client release and work already under way), **Next** (the larger transport and session changes), and **Longer-term**.

---

## Near-term

**Set up a shared wallet without hand-editing.** Today, building a multisig wallet from several people's keys means collecting each key in whatever form that person's device or wallet exports it, then editing text by hand into the single line (an output descriptor) that coordinators and signing devices import. Every wallet exports keys differently: some give the full key origin (fingerprint and derivation path), some give a bare extended public key, and some share a key only inside a whole multisig wallet. Keylay will read each of these forms, ask for anything missing, refuse keys of the wrong kind with a plain explanation, and build the wallet line and a Coldcard-style setup file. Sending will offer three separate actions: "Send my key", "Send the finished wallet", and "Send something else", so a key on its way to the person building the wallet is never confused with the finished wallet coming back. Tracked in [#7](https://github.com/KeylayBTC/keylay/issues/7); the key-reading code and its tests are on the `wallet-setup` branch.

**Remaining findings from the October 2026 external report.** E4, E8, and the rest of E9 are listed under *Security hardening* below.

**Comparison-code pairing.** A short code both people compare to confirm they reached each other (challenge/response pairing), checked out-of-band before any transfer, reducing reliance on channel-code secrecy alone. The app does not have this yet.

**More wallet guides.** Step-by-step setup and signing flows for major wallet and coordinator combinations, building on the existing Sparrow + Coldcard Q guide.

**Timed capture mode for fountain-coded QR sequences.** BC-UR2 fountain codes emit more frames than the minimum needed for reconstruction. Today Keylay stops as soon as the message is complete; a capture-all-frames mode (time-boxed, with a manual stop) would support exact reproduction workflows.

**Connection quality indicator and receiver count.** Surface latency and how many peers are connected to a channel.

## Security hardening (open findings)

These are the findings still open from the external researcher report received October 16, 2026 (details on the [security page](https://keylay.org/security.html) and in `security.md`). E5, E6, and E7 were fixed in v0.9.3. None of the open findings breaks confidentiality: the relay still cannot read payloads.

- **E8 — weak-code warning misses human patterns (medium/low).** The low-entropy warning does not catch common patterns such as `bitcoin2024`; because the KDF salt is fixed (S11), such codes are the realistic exposure.
- **E9 — relay-initiated manipulations (low).** A malicious relay can reflect a client's own ciphertext back to it (the authenticated header has no direction), replay old `hello` messages after a reconnect (there is no key confirmation), and forge the unauthenticated `peer_left` and role control messages. (The endless reconnect loop a hostile relay could cause was fixed in v0.9.2: the client now gives up after 10 attempts, about three minutes.)

Also open, outside the client: **E4 (medium, deployment)** — behind a reverse proxy without `TRUST_PROXY`, the per-IP cap collapses into a global cap, and with `TRUST_PROXY` set but a proxy that does not overwrite `X-Real-IP`, the header can be spoofed. v0.9.2 added operator guidance to `DEPLOYMENT.md`, made the relay listen only on 127.0.0.1 by default, and added startup warnings; the outcome still depends on each operator's setup. And the relay's 100-connection global cap can still be filled by a determined attacker using about 10 IPv4 addresses or many IPv6 /64 ranges; mitigations (a higher cap, a per-/48 cap) are planned.

## Next — Nostr transport and multi-party sessions

**Nostr transport.** Nostr relays replace the single WebSocket relay as the default channel, with WebSocket retained as fallback. This removes dependence on a single relay operator: no one operator can take the coordination layer down. It does not hide metadata — whichever Nostr relay carries a session still sees connection metadata such as IP addresses, timing, and message sizes.

*Design constraint, stated up front:* NIP-04 is deprecated, and NIP-44's standard key exchange uses persistent Nostr identity keys. Adopting either as-is would silently break Keylay's forward-secrecy model, which depends on ephemeral per-session X25519 keys. The Nostr transport will therefore carry Keylay's own ephemeral handshake inside event payloads, using Nostr only as a dumb transport — not adopt NIP-44 key exchange.

**Multi-party sessions.** Sessions with more than two participants: a declared signer count and numbered slots — each participant submits cosigner data to a slot, enabling in-browser descriptor assembly without separate per-signer sessions.

## Longer-term

**Persistent / resumable sessions (store-and-forward).** Named sessions where encrypted messages persist on relays until participants reconnect, enabling asynchronous coordination — co-signers act hours apart. The DH handshake completes asynchronously too (it's two messages; simultaneity isn't required).

*Security consequence, stated up front:* persistence moves the forward-secrecy boundary. Ciphertext accumulates on relays while the session key lives on-device, so a mid-session device compromise would expose that session's stored traffic. The design answer is a symmetric ratchet within the session — per-message keys derived from a hash chain seeded by the X25519 session key, with chain state deleted as messages are processed, so stored ciphertext ages out of reach. The existing replay counters double as ratchet indices. A ratchet gives forward secrecy within a session but not post-compromise security; a fresh ephemeral re-handshake restores that. These limits will be documented, not glossed.

*Reliability caveat:* public relays prune events on their own schedules; delivery guarantees require retention-selected or dedicated relays.

**PWA support.** Installable mobile use without an app store (PWA: progressive web app).

**Memory-hard KDF.** PBKDF2-HMAC-SHA512 (300,000 iterations) is deliberately conservative but not memory-hard; Argon2id or scrypt would raise the cost of GPU-accelerated offline guessing of the session code. **This is blocked on browser support, not scheduled.** The browser's native crypto API (Web Crypto) provides PBKDF2 and nothing memory-hard, and Keylay will not ship a hand-rolled or third-party implementation of a KDF — the review-equals-runtime guarantee depends on every cryptographic primitive coming from the browser. If browsers add Argon2id natively, this becomes a breaking protocol change that ships with a migration plan, not as a silent swap. Note that it would not remove the fixed-salt amortization disclosed as S11 on the security page; that is inherent to deriving a rendezvous identifier from a shared code.

**CSP hash-pinning for inline scripts.** The app ships as a single file with inline `<script>` blocks, so the Content-Security-Policy currently includes `script-src 'unsafe-inline'` — meaning the CSP restricts where an injected script could exfiltrate data, but does not stop one from executing. The fix is replacing `'unsafe-inline'` with per-block `sha256-` hash entries. This is deliberately deferred: every edit to an inline script invalidates its hash, so pinning before the code stabilizes (or before a build step automates rehashing) would make each release error-prone. Until it lands, this is an acknowledged, disclosed gap — see `security.md` and the [security page](https://keylay.org/security.html).

**Independent third-party security audit.** So far Keylay has had five internal, AI-assisted review revisions and one external researcher report (October 2026); no independent audit yet. The internal review is published in full. An independent audit is planned before Keylay exits alpha.

## Under consideration

Smaller items, unscheduled: adjustable QR animation speed; sharing a channel via QR code; inline help explaining each save format (Raw UR, plain-text descriptor, BSMS/BIP-129, base64 PSBT, JSON) and which wallets accept it.

## Recently completed

- Client security fixes (v0.9.3): the three client findings E5–E7 from the October 2026 external report — incoming messages are handled one at a time, so a replay can no longer slip past the counter (E5); a received binary file must be a PSBT and is saved under a name Keylay chooses (E6); the QR decoder bounds every declared length, nesting depth, and animated-QR size (E7)
- Animated QR codes from SeedSigner and other devices that keep sending fountain frames now read reliably (v0.9.3)
- Self-hosting: the page's security policy now allows a local relay at `ws://localhost:8080` (v0.9.3, contributed); `npm test` and continuous integration across Chromium, Firefox, and WebKit (contributed)
- Bounded reconnects and visible refusals (v0.9.2): a third person joining a full session, or a relay that keeps closing connections, no longer causes an endless reconnect loop; the relay listens only on 127.0.0.1 by default and warns about unsafe proxy settings; `DEPLOYMENT.md` covers `TRUST_PROXY` (E4 guidance)
- Relay hardening (v0.9.1, relay-only; protocol unchanged, so v0.9.0 and v0.9.1 clients work together): fixes for the three relay findings in the October 2026 external report — a malformed WebSocket frame can no longer crash the relay (E1); a disconnect now updates only the session that connection joined, instead of resetting every active session (E2); join codes must be 32 lowercase hex characters, each connection may join one session, a connection that has not joined within 30 seconds is closed, and IPv6 addresses are counted per /64 for the per-IP cap (E3)
- End-to-end encryption: AES-256-GCM, ephemeral X25519, HKDF, HMAC-authenticated handshake
- Protocol v2 (v0.9.0): channel identifier derived from the stretched code, authenticated per-message header, session key bound to channel and both public keys, PBKDF2-HMAC-SHA512
- Native UR (BC-UR) encode and decode, no library dependency (v0.9.0); received PSBTs, transactions, and output descriptors decode to real files, with base64 PSBT and plain-text descriptor save formats
- BBQR encode/decode (Coldcard)
- Hosted relay at `wss://app.keylay.org/ws` — rate limiting, session lifetime enforcement, truncated-IP logging
- Auto-reconnect (v0.7.1): if the network drops, the app reconnects to the relay automatically (with exponential backoff) and both sides run a fresh handshake. If a different key appears from a peer while a session is already active, the app ignores it and keeps the current session; a peer that genuinely restarted with a new key must reload to start over.
- Cloud-relay fallback indicator — an amber status state visibly flags when a localhost relay attempt failed and the app rolled over to the hosted relay (v0.7.1)
- Save dialog with context-aware format options

---

*Last updated: 2026-12-13*
