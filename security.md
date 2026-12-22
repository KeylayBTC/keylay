# Security Review Summary — v5

**Subject:** Keylay Encrypted QR Relay — index.html, server.js
**Security page:** security.html (keylay.org/security)
**Review scope:** Cryptographic correctness, protocol claims, relay trust model, server hardening
**Methodology:** Manual source review, claim-vs-code differential analysis (internal revisions R1–R5); the October 2026 external report was reproduced by the researcher against a local server only
**Original review:** April 2, 2026
**This revision:** October 2026 (external researcher report; app v0.9.1). Status of findings updated December 2026 for app v0.9.3.
**Changes since R5:** An independent researcher privately reported nine findings (E1–E9) on October 16, 2026 — the first outside review of Keylay. The three relay findings (E1–E3) are resolved in v0.9.1, a relay-only release: `server.js` changed, `index.html` changed only in its version string, and the protocol is unchanged (v0.9.0 and v0.9.1 clients interoperate; both are protocol v2). Since then, v0.9.2 added operator guidance for E4 and ended the reconnect loop in E9, and v0.9.3 resolved E5, E6, and E7 in the client. E4, E8, and the rest of E9 are open. None of them breaks confidentiality: the relay still cannot read payloads. Details in "External researcher report (October 2026, app v0.9.1)" below.
**Reviewed against:** app v0.9.1 (protocol v2). The R5 line-by-line checks were run against v0.9.0; v0.9.1 changed only `server.js` (plus the client's version string). The v0.9.2 and v0.9.3 fixes were checked by the maintainers' automated tests (`tools/ur-bounds-test.mjs`, `tests/received-data.spec.js`, `tests/ur-capture.spec.js`), not by a new review revision.
**Status:** Internal review — not a formal third-party security audit. Also covers one external researcher report (October 2026), which is likewise not an audit.

---

## What was checked

Every security property stated in the Keylay security page was traced to its corresponding code path and evaluated independently. The review covered:

- Session code generation and entropy
- Session code normalization (lowercase, non-alphanumerics stripped, minimum length checked after normalization)
- Code stretching (PBKDF2-HMAC-SHA512) and derivation of every code-dependent value from the stretched key
- Channel identifier derivation from the stretched key
- HMAC handshake authentication
- Ephemeral X25519 key pair generation and lifecycle
- HKDF session key derivation and participant binding
- AES-256-GCM message encryption, IV generation, and AAD construction
- Replay counter enforcement and counter-advance ordering
- Handshake state machine and concurrency handling
- Server-side rate limiting: payload cap, token bucket, per-IP cap, global cap, liveness sweep
- Session idle and max-lifetime timers (client and server)
- Pre-handshake message buffer cap
- Server-side logging and IP truncation
- Content Security Policy scope and claims

---

## What was confirmed

The core cryptographic and operational claims check out against the deployed code, with one qualification from the October 2026 external report, still open: a malicious relay can still reflect a client's own ciphertext back to it, replay old `hello` messages after a reconnect, and forge unauthenticated control messages (E9). It does not break confidentiality. (A second qualification, a race in replay protection, E5, was resolved in v0.9.3.) With that noted:

- The relay sees only AES-GCM ciphertext and a derived channel hash (plus each envelope's transfer format and counter, which are authenticated but not encrypted) — never plaintext or the raw session code. Since v0.9.0 the channel hash is derived from the PBKDF2-stretched code, not the raw code, so inverting it costs one full stretch per guess.
- The HMAC handshake prevents relay key substitution without code knowledge. (It has no key-confirmation step, so a relay can replay an old `hello` after a reconnect — see E9, open.)
- Forward secrecy holds as implemented. Ephemeral X25519 private keys are set to null immediately after session key derivation. Learning the code after a session ends does not decrypt past traffic.
- No session key is transmitted. Both peers derive the AES-256-GCM key locally from X25519 shared bits processed through HKDF, with the stretched code as the HKDF salt and the info field binding the key to the channel identifier and the sorted pair of ephemeral public keys.
- The authenticated header (AAD = protocol tag, message type, channel identifier, payload format, counter) prevents replay of recorded ciphertext and relay-side alteration of any header field. The receive-side counter is advanced only after successful decryption. Before v0.9.3, concurrent message handlers could move the receive counter backward and re-admit a replay (E5); since v0.9.3 incoming messages are handled one at a time. Because the header records no direction, a relay can also reflect a client's own ciphertext back to it (E9, open).
- Unencrypted data messages are explicitly rejected by the client.
- The server correctly enforces two-peer session limits.
- No full IP addresses are logged — truncateIp() reduces every address to its /16 prefix before any log entry is written.
- Server enforces rate and size limits: maxPayload 256 KB, per-connection token bucket (burst 5, sustained 1 msg/s), per-IP cap of 10, global cap of 100. Since v0.9.1, IPv6 addresses count per /64 for the per-IP cap (E3). These limits raise the cost of flooding the relay; they are not a guarantee of availability (see E4 and the global-cap note under "What remains open").
- Sessions expire after 15 minutes idle or 60 minutes maximum, enforced on both server and client.

---

## What was found and resolved — complete history

### Revision 1 → 2

**D-01: PBKDF2 iteration count mismatch — resolved.**
security.html claimed the current deployment uses 100,000 iterations; target V1 is 300,000. The code had been using 300,000 all along. Security page updated.

**D-02: Replay protection described as absent — resolved.**
security.html claimed "Replay protection is not yet deployed." Counter-bound AAD and strict monotonic counter enforcement were already deployed. Security page updated. (October 2026: the external report found a race in this enforcement — see E5, resolved in v0.9.3.)

**D-03: Hello wire format described incorrectly — resolved.**
security.html described hello as carried inside a data envelope. The code sends `{type:"hello", pubkey, sig}` directly. Security page updated.

**F-01: Counter advanced before decryption — resolved.**
The client was advancing its replay counter before decryption completed. A relay injecting a message with a fabricated counter value could consume the counter slot without a valid payload, causing subsequent legitimate messages to be rejected. Fixed: recvCounter is now assigned inside the try block, after `await decrypt()` returns successfully.

**F-03: Server channel-hash logging — resolved.**
The relay server was logging the channel hash (derived from the session code) and full message objects. Log output is now limited to message type and peer count.

**F-07: Modular bias in code generator — resolved.**
The 31-character alphabet does not divide evenly into 256, so the first eight characters were generated slightly more often. Rejection sampling now discards any byte value ≥ 248 before applying modulo 31. The generator is now correct by construction.

---

### Revision 2 → 3

**F-02: No server rate limiting or message size enforcement — resolved.**
The relay now enforces maxPayload 256 KB (frame-layer rejection), a per-connection token bucket (burst 5, sustained 1 msg/s), per-IP connection cap of 10, and global connection cap of 100. A ping/pong liveness sweep runs every 30 seconds.

**F-05: No Content Security Policy — resolved (partial).**
CSP added in v0.7. connect-src limited to 'self' and wss://app.keylay.org; object-src, base-uri, and form-action all 'none'. The scope of protection is now accurately described in security.html (see D-05 below).

**F-06: No server-side session expiry — resolved.**
Sessions now expire on two independent timers: 15-minute idle (bumped on each data or hello message) and 60-minute maximum from first join. Both server and client enforce these timers independently. Key material is wiped on expiry via leaveChannel().

**Client pre-handshake buffer cap — resolved.**
messageBuffer is now bounded to MAX_BUFFERED_MESSAGES (32) with oldest-drop-on-overflow behavior.

**Full IP addresses in server logs — resolved.**
truncateIp() reduces every IP to its /16 prefix (first two octets for IPv4, first two hextets for IPv6) before any log entry is written.

**D-04: Peer-key-change behavior changed; security.html not updated — resolved.**
security.html stated: "If a peer reconnects with a different ephemeral public key while a session is active, the session key is cleared, counters are reset, and a full handshake is forced before data flows again." The code no longer does this — it silently ignores the incoming hello instead.

The change was deliberate: the prior reset-on-key-change behavior was a denial-of-service vector, since any peer knowing the code could force continuous session resets by sending hellos with fresh ephemeral keys. Silent ignore closes that vector. A peer that genuinely restarted with a new key must now reload to start over. (This is separate from network drops: since v0.7.1 the app reconnects to the relay automatically and both sides run a fresh handshake.) security.html has been updated to accurately describe the current behavior.

**D-05: CSP confirmation overstated XSS protection — resolved.**
security.html stated: "A successful XSS injection no longer has unrestricted access to the DOM, session key variables, and decrypted payloads." With `script-src 'unsafe-inline'` present in the deployed policy, an injected inline script can still execute and read in-memory cryptographic state. The claim was false for DOM and JS state access.

What the CSP correctly restricts: connect-src limits where the page can send data, so an injected script cannot exfiltrate to an arbitrary external host. object-src, base-uri, and form-action are all 'none'. These are real protections — but they do not prevent an injected script from reading sessionKey, hmacKey, or decrypted plaintext from memory. security.html has been updated to accurately describe both what the CSP does and does not protect, and to disclose the 'unsafe-inline' limitation.

**F-04: Unauthenticated role claiming — disclosed.**
Any connected peer can send `{type: "claim"}` to take the sender role, demoting the current sender to receiver. This is within the stated threat model (code knowledge equals membership) and is now documented in security.html.

---

### Revision 3 → 4 (August 2026 internal code review, app v0.8.0)

An in-depth internal code review checked the deployed client against every claim on this page. Two security findings were fixed before v0.8.0 shipped; four low-severity findings were disclosed as open with scheduled fixes (their disposition is in Revision 4 → 5).

**S1: Session code exposed via the URL — resolved in v0.8.0.**
The app read and pre-filled a session code from a `?code=` URL parameter. A code in the URL rides the HTTP request to the app host and can land in access logs, browser history, or the Referer header — contradicting the property that the raw code never touches the server. The URL parameter was removed; the code is entered manually only. Severity: medium.

**S2: Ephemeral private key exportable — resolved in v0.8.0.**
The per-session X25519 private key was generated extractable. Nothing exported it, but extractability let a successful XSS export the live private key, and forward secrecy relied on nulling the reference rather than browser enforcement. The key is now generated non-extractable. Severity: low–medium.

**S6: No warning on low-entropy typed codes — resolved in v0.8.0.**
Length was enforced but entropy was not, so a user could type an obviously weak code (e.g. all-same or sequential characters). A soft, non-blocking warning now nudges toward the generator. Severity: informational.

**S3: Envelope `format` field not authenticated — open at R4; resolved in v0.9.0 (see Revision 4 → 5).**
The GCM additional authenticated data binds the counter but not the `format` field; a relay can flip it and the client still decrypts and runs the relay-chosen branch. Demonstrated in a harness. Fix (bind `format` + channel identifier + protocol version into the AAD) is wire-breaking and batched into protocol v2. Severity: low, contained.

**S11: Fixed PBKDF2 salt enables multi-target amplification — open at R4; reclassified accepted-by-design in R5 (see Revision 4 → 5).**
The salt is a global constant, so key-stretching for a given code is identical across all sessions; a relay logging many handshakes can sweep the keyspace once against all captured sessions rather than per session. Fix (derive the salt per session from the channel identifier) is wire-breaking and batched with S3. Severity: low.

**S4: Relayed decompression not output-bounded — open at R4; resolved in v0.9.0.**
A relayed BBQR compressed payload is inflated with no output ceiling; a small crafted frame can expand enormously (≈1000× measured). Member-gated and download-triggered, but a compromised co-signer could crash a counterpart's tab. Fix: cap inflate output and reject implausible ratios. Severity: low.

**S5: One vendored library lacks verifiable provenance — open at R4; resolved in v0.9.0.**
Two of three inlined libraries hash to their published upstream builds; the QR encoder does not, so the "review-equals-runtime" guarantee is unprovable for it at its pinned version. No tampering evidence. Fix: reconcile to the canonical build (or document build inputs) and add to a provenance table. Severity: low.

---

### Revision 4 → 5 (September 2026, protocol v2, app v0.9.0)

Protocol v2 is a wire-breaking change: a v0.9.x client cannot complete a session with a v0.8.x client. It closes three of the four findings left open in R4 and one found during its own design. Scope of R5: the protocol v2 cryptographic path and the four finding fixes were reviewed line-by-line against the v0.9.0 source and exercised with the test harnesses in `tools/`; claims confirmed in R4 that v2 did not touch (server limits, logging, CSP, timers) were re-checked by inspection only.

**S12: Channel identifier invertible offline — found during v2 design, resolved in v0.9.0.**
Through v0.8.0 the channel identifier the relay sees was `SHA-256(code)`, truncated. A relay operator holding that value could run an offline guessing attack on the 10-character code at hash speed — roughly a day on one GPU for the generator's alphabet. Knowing the code does not by itself decrypt traffic (the session key also needs the ephemeral X25519 exchange), but it defeats the property that the relay learns nothing about the code. Fix: the code is stretched once with PBKDF2-HMAC-SHA512 (300,000 iterations, fixed domain salt) to `K_code`, and the channel identifier is `SHA-256("keylay-v2-channel|" || K_code)` truncated to 32 hex characters. The same `K_code` derives the handshake HMAC key and serves as the HKDF salt for the session key, so no value visible to the relay is computed from the raw code. Each guess now costs a full stretch. Severity: medium (relay-operator threat model).

**S3: Envelope `format` field not authenticated — resolved in v0.9.0.**
AES-GCM additional authenticated data is now `"keylay-v2|" || type || channelHash || format || counter`. Flipping any of these causes decryption to fail; verified by `tools/v2-crypto-test.mjs`.

**S4: Relayed decompression not output-bounded — resolved in v0.9.0.**
BBQr `Z` (compressed) payloads are inflated in streaming mode and aborted once output exceeds 8 MB, far above any real PSBT.

**S5: One vendored library lacks verifiable provenance — resolved in v0.9.0.**
The QR encoder has been reconciled to its published build. All three inlined libraries (jsQR 1.4.0, qrcode 1.5.1, pako 2.1.0) are byte-identical to their published releases; sources and SHA-256 hashes are in `PROVENANCE.md` and on keylay.org/verify.html, and `node tools/verify-vendored.mjs` confirms them (it also runs as a release preflight).

**Also in v2:** the session key's HKDF info now includes the channel identifier as well as both public keys, so a key agreed for one channel and pair cannot be transplanted to another; the stretching hash moved from SHA-256 to SHA-512, which is costlier per guess on GPU hardware at no meaningful cost to a legitimate client; and session-code normalization is now defined (lowercase, every character outside `[a-z0-9]` removed, 10-character minimum checked after removal), so grouped or punctuated renderings of the same code reach the same channel.

**S11: Fixed PBKDF2 salt — reclassified: OPEN, accepted by design.**
R4 described a fix ("derive the salt per session from the channel identifier"). Under v2 that is circular — the channel identifier is itself derived from the stretched code — and on reflection no per-session salt is possible at this layer: two peers share nothing but the code before they connect, so the identifier they rendezvous on must be derivable from the code alone, which means the salt must be a public constant. The consequence stands as stated in R4: a relay that logs many channel identifiers can sweep the code space once against all of them rather than once per session. What v2 changes is the price of that sweep — one PBKDF2-HMAC-SHA512 stretch per candidate instead of one SHA-256 — and the app's soft warning on weak hand-typed codes (S6) plus the generator's 10-character, 31-symbol alphabet are the levers that keep the sweep expensive. A memory-hard KDF would raise the per-guess cost further but would not remove the amortization; see "PBKDF2 is not memory-hard" below for why it is not scheduled. Severity: low.

---

### External researcher report (October 2026, app v0.9.1)

On October 16, 2026, an independent security researcher privately reported nine findings by email. The findings were reproduced only against a local server and responsibly disclosed. This is the first outside review of Keylay; it is a researcher's report, not an audit. We thank them for their careful report and responsible disclosure. (Credit will be updated at the reporter's request.)

**None of these findings breaks confidentiality: the relay still cannot read payloads.** The three relay findings are resolved in v0.9.1, a relay-only release (`server.js` changed for the first time since the v0.7.x era; `index.html` changed only in its version string; protocol unchanged). The three client findings E5–E7 are resolved in v0.9.3. v0.9.2 added operator guidance for E4 and fixed the reconnect loop in E9. E4, E8, and the rest of E9 are open; all are client-side except E4.

**E1: Relay crash on a malformed WebSocket frame — resolved in v0.9.1.**
There was no per-socket `error` handler, so a malformed WebSocket frame (oversized, invalid UTF-8, or with reserved bits set) sent by any visitor crashed the relay process. Fix: every connection now has its own error handler. Severity: critical (availability).

**E2: One disconnect reset every session — resolved in v0.9.1.**
On any disconnect, the relay looped over every session and sent `peer_left` to all of them, so a single anonymous connect-and-disconnect reset every active session. Fix: each connection is bound to the single session it joined, and only that session is updated. Severity: high (availability).

**E3: Join and connection limits too loose — resolved in v0.9.1.**
`join` accepted codes of any type and length and unlimited sessions per connection; a connection that never joined but answered pings held a slot indefinitely; and the per-IP cap was keyed on the full IPv6 address, so one IPv6 user could open many "different" addresses. Fix: channel codes must be 32 lowercase hex characters; one session per connection; a 30-second deadline to join; IPv6 addresses counted per /64. Severity: high (availability/resources).

**E4: Per-IP cap depends on reverse-proxy configuration — open.**
Behind a reverse proxy without `TRUST_PROXY` set, every connection appears to come from the proxy, so the per-IP cap collapses into a global cap. With `TRUST_PROXY` set but a proxy that does not overwrite `X-Real-IP`, a client can spoof that header. This is a deployment issue. v0.9.2 added operator guidance to `DEPLOYMENT.md` (listen address, `TRUST_PROXY`, and the proxy header it depends on), made the relay listen only on 127.0.0.1 by default so clients cannot bypass the proxy, and logs startup warnings for unsafe combinations. It stays open because the outcome depends on each operator's configuration. Severity: medium (deployment).

**E5: Replay-counter race — resolved in v0.9.3.**
Concurrent message handlers could move the receive counter backward, re-admitting a replayed message. This contradicted the "strict monotonic" counter claim (see D-02 and "What was confirmed"). Fix: incoming data messages are handled one at a time, in arrival order; the counter is checked before anything on screen changes and advanced only after the message decrypts. Severity: medium.

**E6: Received filename not sanitized — resolved in v0.9.3.**
A received binary file was saved under a filename chosen by the peer, unsanitized, with no check that the content is a PSBT. A malicious cosigner could deliver a misleadingly named file. Fix: a received binary file must be a PSBT or it is refused before it is shown or offered for saving; a PSBT is saved as `keylay-psbt-<time>.psbt`; the sender's filename is shown only as a label, with control and bidirectional-override characters removed and its length capped. Severity: medium.

**E7: UR/CBOR decoder unbounded — resolved in v0.9.3.**
The UR/CBOR decoder placed no bounds on declared lengths or nesting depth, so a crafted QR code or pasted text could hang or crash the tab. Fix: every declared length and item count is checked against the data present; nesting is capped at 32 levels; indefinite and 64-bit lengths are refused; multi-part URs are limited to 1,000 parts and 1 MB; fountain parts that combine more than 64 fragments are ignored and the number of stored mixed parts is capped. Crafted inputs that took 12 seconds or hung the tab now fail in milliseconds (`tools/ur-bounds-test.mjs`, run in CI). Severity: medium.

**E8: Low-entropy warning misses human patterns — open.**
The soft warning added for S6 does not catch common human patterns such as `bitcoin2024`. Because the KDF salt is fixed (S11), such codes are the realistic exposure to an offline sweep. Severity: medium/low.

**E9: Relay-initiated manipulations — partly resolved in v0.9.2 and v0.10.0; the rest open.**
A malicious relay can reflect a client's own ciphertext back to it (the authenticated header records no direction); replay old `hello` messages after a reconnect (there is no key confirmation); and send forged `peer_left` and role control messages, which are not authenticated. A relay that accepts and then immediately closes connections caused an endless reconnect loop at about one attempt per second; v0.9.2 fixed this part (the retry counter is reset only when the relay admits the client, so the client gives up after 10 attempts, about three minutes). In v0.10.0, "Set up a shared wallet" messages (keys, finished wallets, and confirmations) name their sender's session public key inside the encryption, and a tab refuses one that names itself (a reflected message) or anyone other than the person in the session, with a warning to leave the session. Without this, a reflected finished wallet showed "Same wallet as the one you built", as though the cosigner had built it. Reflection of other data (PSBTs, files, text), the `hello` replay, and unauthenticated control messages remain open. Severity: low (relay-initiated).

**Also reported (publicly, not embargoed):** the self-hosting CSP bug — `connect-src 'self' wss://app.keylay.org` blocks `ws://localhost:8080`, so a self-hosted relay is blocked and the app falls back to the cloud relay; `npm test` resolution; and CI (continuous integration — automated testing on each change). All three are resolved by contributed fixes: the CSP (#4, in v0.9.3), `npm test` (#5), and CI (#6).

---

## What remains open

Four findings are open. None of them breaks confidentiality.

One is disclosed as accepted by design:

**S11 — fixed KDF salt.** Inherent to deriving a rendezvous identifier from a shared code; see Revision 4 → 5 above. Not scheduled for change.

Three are from the October 2026 external report, planned for a later release (see "External researcher report" above):

**E4 — per-IP cap depends on reverse-proxy configuration** (medium, deployment). Operator guidance shipped in v0.9.2; the outcome depends on each operator's setup.

**E8 — low-entropy warning misses human patterns** (medium/low, client).

**E9 — relay-initiated reflection, hello replay, unauthenticated control messages** (low, client). The reconnect-loop part was fixed in v0.9.2, and reflection of "Set up a shared wallet" messages in v0.10.0.

Also open:

**Relay global connection cap.** Not fixed, stated honestly: the relay's 100-connection global cap can still be filled by a determined attacker using about 10 IPv4 addresses (10 connections each) or many IPv6 /64 ranges. Mitigations (a higher cap, a per-/48 cap) are planned.

The following are tracked as longer-term hardening, not bugs in the current implementation:

**Inline scripts not hash-pinned under CSP.** Replacing `'unsafe-inline'` with explicit sha256 hash entries for each inline block requires a build step to compute and recompute hashes on every edit. Until this is done, the CSP protects exfiltration paths but not in-memory state from a successful XSS.

**meta-tag CSP limitations.** frame-ancestors, report-uri, and sandbox are not honored in a `<meta>` CSP. Setting `frame-ancestors 'none'` via an HTTP response header at the static-hosting layer is recommended to prevent clickjacking.

**PBKDF2 is not memory-hard.** Argon2id or scrypt would be more resistant to GPU-accelerated offline guessing of the session code. **This is blocked on browser support, not scheduled:** neither is available in the browser's native crypto API (Web Crypto), and Keylay will not ship a hand-rolled or third-party (including WASM) implementation of a protocol primitive — the review-equals-runtime guarantee depends on every cryptographic primitive coming from the browser. It becomes actionable only if browsers add a memory-hard KDF natively, and would then be a breaking protocol change with a migration plan. v0.9.0 moved the stretch to SHA-512 as the available interim step; raising the generated code length is the other lever.

---

## Setting up a shared wallet: what Keylay checks and what it cannot

v0.10.0 adds "Set up a shared wallet", which collects cosigners' keys and builds the wallet descriptor (the one-line definition of the wallet that wallets and signing devices import). It is new code and has not been part of any review revision.

It offers two routes. **Everyone builds:** every two participants swap their own keys in a session, and each builds the wallet in their own tab, so every key comes from the person it belongs to and no participant chooses another's key. **One builder:** one person collects every key, builds, and sends the finished wallet; the others' tabs check it as below, but the builder chooses which keys go in, so each participant's protection against a swapped key depends on every other participant's device check. Neither route is an MSP setup session: MSP specifies symmetric assembly (every participant assembles the descriptor from keys received directly, and no participant sends a descriptor to another) in one session of all participants, which Keylay cannot run while its relay connects two people at a time (MSP §1.3, §6.6, §14).

**What Keylay checks.** Each key's own checksum (catches a mistyped key); the descriptor checksum when an export has one (catches a mistyped fingerprint or path, which the key's checksum does not cover); that the path label matches the key's depth and last step; the kind of key (single-signature, nested-segwit, and Taproot keys are refused); duplicate keys; and mainnet mixed with testnet. A received finished wallet is rebuilt from the keys inside it, and is refused unless the rebuilt wallet matches what arrived exactly. In a tab that has built its own wallet, a received one is compared with it instead of offered for import, and any difference (a key in one and not the other, a key recorded with a different fingerprint or path, different numbers) is named. A key can be sent only after the person has chosen the agreed wallet. A key this tab holds or sent that turns up, in a received key or finished wallet, with the right public key but a different chain code (the 32 bytes in an xpub that, with the public key, decide every child key and address) is refused as altered; until 0.10.0 the own-key note compared only the public key. Everyone chooses the wallet the group agreed on (m of n) before building: the builder can build only that wallet, with exactly that many keys, and a cosigner's tab refuses a finished wallet that needs a different number of signatures or keys. A cosigner who skips the choice is shown the wallet's numbers and asked to check them by hand. Key, wallet, and confirmation messages name their sender's session public key inside the encryption; one that names this tab (a message the relay sent back) or anyone but the other person is refused (E9 above). When a finished wallet arrives, the receiving tab sends back what it found: the same wallet or a different one (if it built its own), accepted with the receiver's own key in it and the agreed numbers, or refused with the reason; the sender sees it. Labels and names from the other person are shown as plain text, with control and right-to-left override characters removed.

**What Keylay cannot check.**

- *Whose key it is.* Keylay cannot tell whether a key belongs to the person who sent it, or whether a fingerprint or account number typed by hand is right. Keys completed by hand are marked "entered by hand". Nor can it check the chain code of a key this tab never held.
- *A key with an altered chain code.* A wallet can carry someone's real public key with a forged chain code. Fingerprint and public-key checks pass and every device shows the same addresses, but that key's device cannot sign for any of them. Signing devices must compare the chain code of their own key when they register a wallet. Coldcard's pending change, PR #894 (December 2026), adds that check; until it ships, Coldcard compares only the public key. SeedSigner's multisig address verification does not use the seed at all. `tests/fixtures/wallet-setup/forged-chain-code-2of3.json` is a test wallet for this case.
- *Whether a confirmation is true.* A confirmation comes from the other person's copy of Keylay, not from their signing device, and a dishonest cosigner could send a false "same" or "accepted". It replaces none of the device checks below.
- *Addresses.* The page has no code for the elliptic-curve math that turns keys into addresses, and none will be added. Keylay never shows a receive address.
- *A dishonest builder (one-builder route).* Whoever presses "Build the wallet" and sends it decides what goes into it. A dishonest builder could send different cosigners different wallets, or swap someone's key for one of their own while keeping that person's fingerprint as the label, since a fingerprint in a descriptor is only a label. They can also try many keys until the first few and last few characters of the first receive address look like the real one. Matching fingerprints, or matching only the start and end of the address, does not catch this. A builder could also lower the number of signatures needed, building a 1 of 3 from the right three keys: every cosigner's fingerprint is in it and every device shows the same addresses, so only the numbers show it. On the everyone-builds route no one decides for anyone else; what remains is a participant who sends different keys to different people, which makes the builds differ and is caught by the comparison below or by Keylay's own comparison where two builds meet.

**The check that does.** Before anyone sends money to the wallet: every cosigner registers it on their own signing device and confirms their own key is in it and that it needs the agreed number of signatures (Coldcard refuses a wallet that does not include its own key), and each cosigner's Keylay refuses a finished wallet whose numbers differ from the ones that cosigner chose; the group compares the **whole** first receive address shown on every device's screen, character by character (a photo of each device's screen sent to the group works); and each signer spends a small test amount before more goes in. The test spend is the only one of these that catches an altered chain code. The page shows these steps on the build screen and on every received wallet.

---

## What this review is and is not

To date: five internal, AI-assisted review revisions and one external researcher report (October 2026); no independent audit yet.

The five internal revisions are AI-assisted reviews by the maintainers — a thorough manual analysis with direct access to the source. They constitute a detailed technical review but not a formal third-party security audit. No symbolic verification, fuzzing, or independent reproducibility testing was performed for them. The October 2026 external report is the first outside look at the code; the researcher reproduced the findings against a local server only. It is valuable independent input, but it is also not an audit.

The full technical report, including annotated code paths, severity ratings, and the complete finding history from Revisions 1–5, is published at [keylay.org/Keylay_Security_Review_v5.pdf](https://keylay.org/Keylay_Security_Review_v5.pdf). The October 2026 external report's findings are summarized in this file and on the security page.

---

*Status update: December 2026 (app v0.10.0, protocol v2; no new review revision). v0.10.0 adds "Set up a shared wallet"; its limits, including the dishonest-builder case and the whole-address check, are described above and on security.html. Partly resolved in v0.10.0: E9 reflection, for "Set up a shared wallet" messages only. Also in v0.10.0: text with an extended private key written out (xprv and the like) or a standard SeedQR is refused before it is sent, however it was entered (scanned, pasted, or uploaded); before, Start Scan and Upload File sent it. A private key inside a UR or BBQr code, and recovery words typed out as words, are not checked. Prior: December 2026 (app v0.9.3, protocol v2; no new review revision). Resolved in v0.9.3: E5 replay-counter race, E6 unsanitized received filename, E7 unbounded UR/CBOR decoder, and the self-hosting CSP bug (contributed). Partly resolved in v0.9.2: E9 reconnect loop; operator guidance for E4. Open: E4 (deployment), E8, E9 reflection, hello replay, and unauthenticated control messages. security.html updated to match.) Prior: October 2026 (external researcher report, received October 16, 2026 — app v0.9.1, protocol v2. Resolved in v0.9.1, relay only: E1 relay crash on malformed frame, E2 one disconnect reset every session, E3 loose join and connection limits. Open: E4 reverse-proxy per-IP cap (deployment), E5 replay-counter race, E6 unsanitized received filename, E7 unbounded UR/CBOR decoder, E8 weak-code warning gaps, E9 relay-initiated manipulations. None breaks confidentiality.) Prior: September 2026 (R5 — app v0.9.0, protocol v2. Resolved in v0.9.0: S12 channel identifier invertible offline, S3 unauthenticated `format` field, S4 unbounded relayed decompression, S5 vendored-library provenance. Open, accepted by design: S11 fixed KDF salt. security.html updated to match.) Prior: August 2026 (R4 — app v0.8.0. Resolved in v0.8.0: S1 URL code exposure, S2 exportable ephemeral key, S6 low-entropy-code warning. Disclosed open, scheduled: S3 unauthenticated `format` field and S11 fixed KDF salt (protocol v2); S4 unbounded relayed decompression and S5 vendored-library provenance (next release). security.html updated to match. Prior: R3 April 2026 — all then-open items resolved; R1/R2 April 2026.)*
