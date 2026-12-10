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
- `abandon-about-keys.json` — keys at several paths from the public BIP-39 test
  mnemonic, generated with embit (an independent Python library): single-sig,
  nested segwit, Taproot, testnet, a second account, and a Zpub. Stand-ins for
  Sparrow's bare-xpub QR and for wrong-kind exports.

Still needed: one real export from each supported device or wallet, made from a
test seed. The test file currently builds Coldcard-JSON, crypto-account, and
Nunchuk-style inputs synthetically from the three keys above; real exports
replace those guesses.

| Device / wallet | Export | File here |
|---|---|---|
| Coldcard Q | multisig xpub export (JSON, SD card) | pending |
| SeedSigner | static xpub QR (`[fp/path]Zpub…`) | `seedsigner-export-xpub-static.txt` |
| SeedSigner | animated UR xpub QR (`ur:crypto-account`) | pending: Keylay's scanner can't capture it yet (ignores fountain parts) |
| Nunchuk | key export, multisig option | `nunchuk-export-xpub-multisig.txt` |
| BlueWallet | "share" of one key in a multisig vault | `bluewallet-share-multisig-key.txt` |
| Sparrow | xpub QR (bare xpub, no fingerprint or path) | real QR pending; modeled with `abandon-about-keys.json` |
