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
- `passport-multisig-export-modeled.json` — Passport Core's multisig export (Manage Account →
  Connect Wallet → Sparrow → Multisig), laid out exactly as Passport firmware
  `wallets/multisig_json.py` (`create_multisig_json_wallet`, Foundation-Devices/passport2
  f51b2ca4, checked Dec 19, 2026) writes it: `p2wsh_p2sh`, not Coldcard's `p2sh_p2wsh`, and
  no `account`. Over QR it travels inside `ur:bytes`. Same test keys. Not from a device.
- `jade-export-xpub-multisig-modeled.cbor.hex` — the CBOR body of Jade's `ur:crypto-account`
  (Options → Wallet → Export Xpub, Wallet: Multisig), built as Jade firmware `main/bcur.c`
  (`bcur_build_cbor_crypto_account`, Blockstream/Jade 6c415a5, checked Dec 19, 2026) builds
  it: tag 401 (wsh) around one hdkey, no use-info on mainnet. Same test key. Not from a device.
- `keystone-export-xpub-multisig-modeled.cbor.hex` — the CBOR body of Keystone 3 Pro's
  multisig `ur:crypto-account` (Bitcoin-only firmware; Wallet Profile → Show/Export xPub →
  MultiSig Wallet), built as `rust/apps/bitcoin/src/multi_sig/mod.rs`
  (`export_xpub_by_crypto_account`, KeystoneHQ/keystone3-firmware 500d3aa, checked Dec 19,
  2026) builds it: is-private false, use-info, origin with depth. Same test key. Not from a device.
- `keystone-export-xpub-multisig-sd-modeled.json` — the file Keystone saves to microSD from
  the same screen, laid out as `gui_export_pubkey_widgets.c` (`CreateExportPubkeyComponent`)
  writes it. The key is written here as an xpub; the module test also tries it as a Zpub,
  since which one the firmware stores was not settled from the source.
- `krux-xpub-multisig-modeled.txt` — Krux's xpub QR text with a multisig wallet loaded,
  as `key.py` (`key_expression`, selfcustody/krux eeef77d, checked Dec 19, 2026) writes it:
  `[fingerprint/48h/0h/0h/2h]xpub…`. Same test key. Not from a device.
- `forged-chain-code-2of3.json` — a 2 of 3 in which the public test key (abandon … about,
  73c5da0a at 48'/0'/0'/2') keeps its real public key but carries a forged chain code
  (SHA-256 of a fixed label; built in Python, independently of Keylay's code), with the
  genuine twin, both descriptors (checksums confirmed with an independent BIP-380
  implementation), and both Coldcard setup files. A signer holding the test seed should
  accept the genuine wallet and refuse the forged one. Never fund either.
- `abandon-about-keys.json` — keys at several paths from the public BIP-39 test
  mnemonic, generated with embit (an independent Python library): single-sig,
  nested segwit, Taproot, testnet, a second account, and a Zpub. Stand-ins for
  Sparrow's bare-xpub QR and for wrong-kind exports.

Still needed: real exports, made from test seeds, to confirm the modeled ones (Coldcard Q,
Passport Core, Jade, Keystone, Krux).

| Device / wallet | Export | File here |
|---|---|---|
| Coldcard Q | multisig xpub export (`ccxp-….json`, SD card) | modeled from firmware source: `coldcard-ccxp-export-modeled.json`; real export pending |
| SeedSigner | static xpub QR (`[fp/path]Zpub…`) | `seedsigner-export-xpub-static.txt` |
| SeedSigner | animated UR xpub QR (`ur:crypto-account`) | `seedsigner-export-xpub-animated-decoded.txt` |
| Nunchuk | key export, multisig option | `nunchuk-export-xpub-multisig.txt` |
| BlueWallet | "share" of one key in a multisig vault | `bluewallet-share-multisig-key.txt` |
| Sparrow | key Export… (BSMS record) | modeled from Sparrow source: `sparrow-keystore-export-bsms-modeled.txt` |
| Sparrow | xpub QR (bare xpub, no fingerprint or path) | modeled with `abandon-about-keys.json` |
| Passport Core | multisig export (`ur:bytes` JSON, or microSD file) | modeled from firmware source: `passport-multisig-export-modeled.json` |
| Jade | multisig xpub QR (`ur:crypto-account`) | modeled from firmware source: `jade-export-xpub-multisig-modeled.cbor.hex` |
| Keystone 3 Pro | multisig xpub QR (`ur:crypto-account`) and microSD file | modeled from firmware source: `keystone-export-xpub-multisig-modeled.cbor.hex`, `keystone-export-xpub-multisig-sd-modeled.json` |
| Krux | xpub QR with a multisig wallet loaded | modeled from firmware source: `krux-xpub-multisig-modeled.txt` |
