# Fixtures for tools/wallet-setup-test.mjs

**Test keys only. Never fund any wallet built from these keys.**

- `msp-assembly-2of3.json` — copied unchanged from the MSP repository,
  `vectors/v1/assembly.json` (KeylayBTC/msp, MIT). Three cosigner keys from fixed
  test seeds and the exact wallet descriptor they must produce (spec §6.6a).

- `bluewallet-share-multisig-key.txt` — real BlueWallet export (Dec 10, 2026):
  sharing one cosigner key from a multisig vault, a disposable test key.
- `nunchuk-export-xpub-multisig.txt` — real Nunchuk export (Dec 10, 2026): a test
  key exported with the multisig option.
- `seedsigner-export-xpub-static.txt` — real SeedSigner export (Dec 10, 2026): the
  static (single-frame) xpub QR, a test key with its origin and a Zpub.
- `seedsigner-export-xpub-animated-decoded.txt` — real SeedSigner export (Dec 10, 2026):
  the animated UR xpub QR, captured by Keylay's scanner after the fountain fix and decoded
  by Keylay. Same key as the static export.
- `coldcard-ccxp-export-modeled.json` — a Coldcard multisig xpub export, laid out exactly as
  Coldcard firmware `shared/multisig.py` (`export_multisig_xpubs`, checked Dec 10, 2026)
  writes it, filled with keys from the public test mnemonic below. Not from a device.
- `sparrow-keystore-export-bsms-modeled.txt` — Sparrow's key export (Settings → key panel →
  Export…), laid out exactly as Sparrow `io/Bip129.java` (`exportKeystore`, checked Dec 10,
  2026) writes it, with the same test keys. Not from a device.
- `abandon-about-keys.json` — keys at several paths from the public BIP-39 test
  mnemonic, generated with embit (an independent Python library): single-sig,
  nested segwit, Taproot, testnet, a second account, and a Zpub. Stand-ins for
  Sparrow's bare-xpub QR and for wrong-kind exports.

Still needed: a real Coldcard Q export, made from a test seed, to confirm the modeled one.

| Device / wallet | Export | File here |
|---|---|---|
| Coldcard Q | multisig xpub export (`ccxp-….json`, SD card) | modeled from firmware source: `coldcard-ccxp-export-modeled.json`; real export pending |
| SeedSigner | static xpub QR (`[fp/path]Zpub…`) | `seedsigner-export-xpub-static.txt` |
| SeedSigner | animated UR xpub QR (`ur:crypto-account`) | `seedsigner-export-xpub-animated-decoded.txt` |
| Nunchuk | key export, multisig option | `nunchuk-export-xpub-multisig.txt` |
| BlueWallet | "share" of one key in a multisig vault | `bluewallet-share-multisig-key.txt` |
| Sparrow | key Export… (BSMS record) | modeled from Sparrow source: `sparrow-keystore-export-bsms-modeled.txt` |
| Sparrow | xpub QR (bare xpub, no fingerprint or path) | modeled with `abandon-about-keys.json` |
