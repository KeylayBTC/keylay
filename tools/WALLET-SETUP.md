# Wallet setup module — reading key exports and building the wallet

`wallet-setup.mjs` turns cosigner key exports, in whatever format each wallet or device
produces, into one multisig wallet descriptor and the files wallets import. It is
**Keylay's own code**. Since v0.10.0 it is inlined in `index.html` the same way as the UR
codec (see `UR-CODEC.md`): wrapped in an IIFE (a function that runs immediately and hands
back its public functions) as `window.KeylayWallet`, with the ESM `export` turned into a
`return`, and the `import` line replaced by

```js
const { sha256, descriptorChecksum } = window.KeylayUR;
```

`verify-wallet-sync.mjs` checks that the inlined block is this file, byte for byte apart
from those two changes. After editing this file, paste it into `index.html` again the same
way and run that check. The "Set up a shared wallet" screen in `index.html` is the only
caller; `tests/wallet-setup.spec.js` tests it end to end.

Only public keys pass through it. It sends nothing anywhere. **Test keys only in the
fixtures; never fund a wallet built from them.**

## Public functions

| Function | What it does |
|---|---|
| `readKeyExport(text)` | Finds the cosigner key(s) in an export. Returns `choice`: `auto` (one multisig key, in `key`), `pick` (several keys, in `candidates`), `complete` (one key missing its fingerprint and/or path, in `partial`), or `none` (with `message` saying why and what to export instead). |
| `chooseKey(result, fingerprint)` | For `pick`: returns the candidate with that fingerprint. The person who made the export picks before sending; a builder handed a multi-key file picks using the fingerprint its owner reads to them. Never a default. |
| `completeKey(partial, { fingerprint, account })` | For `complete`: the key's owner supplies the 8-character master fingerprint and, if needed, the account number (default 0). The result is marked `enteredByHand`. |
| `buildWallet({ keys, threshold, name })` | Sorts the keys and builds the wallet. Refuses duplicate keys, mixed mainnet/testnet, fewer than 2 or more than 15 keys, and an out-of-range threshold. Two copies of one public key with different chain codes are refused as altered, with their own message. |
| `describeKey(key)` | One line for the screen, e.g. `Device 397a4a50 · multisig account 0`. |

## What it reads

| Input | Example / source | Result |
|---|---|---|
| Key with origin | Nunchuk export (multisig option): `[e71df599/48'/0'/0'/2']xpub…` | `auto` |
| Key with origin, as a Zpub | SeedSigner static xpub QR: `[73899086/48'/0'/0'/2']Zpub…` | `auto`; Zpub converted to xpub |
| One key in a `wsh(...)` wrapper, with checksum | BlueWallet "share" of a vault key: `wsh([80c457c4/48'/0'/0'/2']xpub…)#zgme3t7c` | `auto`; checksum verified |
| `wsh(cosigner(...))` lines | UR `crypto-account` as Keylay decodes it (SeedSigner, Keystone) | `auto`; the native-segwit line is used |
| Coldcard multisig xpub export | `ccxp-XXXXXXXX.json`: `p2sh` (m/45h), `p2sh_p2wsh` (Ypub), `p2wsh` (Zpub), `*_desc` templates, `account`, `xfp` (layout from Coldcard firmware `shared/multisig.py`) | `auto`; the P2WSH key is used, Zpub converted to xpub |
| Coldcard generic JSON | `{"xfp", "bip48_2": {"deriv", "xpub"}}` | `auto` |
| Passport Core multisig export | Manage Account → Connect Wallet → Sparrow → Multisig: Coldcard-style JSON with `p2wsh_p2sh` (not `p2sh_p2wsh`) and no `account` (layout from Passport firmware `wallets/multisig_json.py`); `ur:bytes` over QR | `auto`; the P2WSH key is used |
| Keystone multisig xpub file | Show/Export xPub → MultiSig Wallet → microSD: `p2wsh` first, then `p2sh_p2wsh`, `p2sh`, `account`, `xfp` (layout from `gui_export_pubkey_widgets.c`) | `auto` |
| Jade, Keystone multisig xpub QR | UR `crypto-account` with one `wsh` key, decoded by Keylay to `wsh([fp/48'/0'/0'/2']xpub…)#…` (layouts from Jade `main/bcur.c` and Keystone `multi_sig/mod.rs`) | `auto` |
| Krux xpub QR, multisig wallet loaded | `[fp/48h/0h/0h/2h]xpub…` (Krux `key.py`) | `auto` |
| Sparrow key export | Settings → the key's panel → Export… (BSMS record: `BSMS 1.0`, `00`, `[fp/path]xpub`, label; layout from Sparrow `io/Bip129.java`) | `auto` |
| SeedSigner animated QR | UR `crypto-account`, decoded by Keylay to `wsh([73899086/48'/0'/0'/2']xpub…)#…` | `auto` |
| A whole wallet's descriptor | BSMS file, receive/change pair, multipath descriptor, Coldcard setup file, a throwaway "dummy" wallet | `pick` |
| Bare xpub, Zpub, tpub, Vpub | Sparrow's xpub QR (the key panel's QR button) | `complete`: fingerprint and account asked; the message points Sparrow users to Export… instead |
| `[fingerprint]xpub` with no path | | `complete`: account asked |
| Fingerprint `00000000` | What Keylay's UR decoder prints when an export omits it | `complete`: fingerprint asked |
| Labeled text | `Fingerprint: …` / `Derivation: …` / the xpub, copied from a key-details screen | `auto` or `complete` |
| Single-sig, nested-segwit, or Taproot keys | paths 84', 49', 44', 86'; `…/1'`; `…/3'`; `wpkh`, `sh(wsh(…))`, `tr` | `none`, naming what it is and asking for the P2WSH multisig key |

Also accepted: hardened steps written `'` or `h`, upper- or lower-case fingerprints,
derivation suffixes after the key (`/0/*`, `/<0;1>/*`, `/**`), and a key broken across
lines or padded with spaces when copied.

## Checks

- **xpub checksum** (base58check) catches a mistyped key.
- **Descriptor checksum** (BIP-380), when present, catches a mistyped fingerprint or path,
  which the xpub checksum does not cover.
- **Path against key:** an xpub records its own depth and last path step; a label that
  disagrees is refused. For a bare key, the same two facts identify a BIP-48 native-segwit
  multisig key (depth 4, last step `2'`), so only the account number is unknown.
- **Not checkable here:** whether a fingerprint or account typed by hand is right. A wrong
  one still builds a wallet that the key cannot sign for. Registering the wallet on each
  signing device catches it, and so does comparing the **whole** first receive address
  shown on every device screen. Matching only the first and last few characters can be
  defeated by a dishonest builder who tries key variations until they match.

## What it produces (`buildWallet`)

- `descriptor`: one line for receive and change, `wsh(sortedmulti(m,…/<0;1>/*,…))#checksum` (BIP-389).
- `receiveDescriptor`, `changeDescriptor`: the older two-line form (`/0/*`, `/1/*`).
- `templateDescriptor`: the BSMS/MSP form (`/**`), byte-exact with MSP spec §6.6a and its
  `assembly.json` vector.
- `coldcardSetupFile`: Coldcard's multisig setup file (`Name`, `Policy`, `Derivation`,
  `Format: P2WSH`, one `XFP: xpub` line per key), also imported by Sparrow and others.

**Which output each wallet imports** (read from each project's source code on
2026-12-10, not yet run; Nunchuk from the 2026-10-08 import test):

| Output | Sparrow | BlueWallet | Coldcard | Nunchuk |
|---|---|---|---|---|
| `descriptor` (one line, `/<0;1>/*`) | yes (Output Descriptor import; checksum verified) | yes | yes | yes |
| `receiveDescriptor` alone | yes | yes | yes | yes |
| receive and change as two lines | yes (reads the first) | **no**: counts every key twice | **no**: joins the lines into one, so the checksum fails | yes |
| `coldcardSetupFile` | yes (Coldcard Multisig import) | yes | yes | not checked |
| BSMS Round-2 | only with the correct first address, which this module can't compute | not read | not checked | yes |

So the screen offers `descriptor` first and `coldcardSetupFile` second, and never the
two-line pair. Coldcard refuses any setup file or descriptor that doesn't include its own
key, which is the on-device check this design relies on.

Not produced: addresses. Computing them needs secp256k1 arithmetic the browser doesn't
provide natively, so the BSMS Round-2 file (whose fourth line is the first address) is
left out. Devices show the addresses.

## Run the test

```bash
node tools/wallet-setup-test.mjs     # expect: 82 passed, 0 failed
node tools/verify-wallet-sync.mjs    # expect: PASS (index.html carries this exact code)
```

No packages to install. Expected values come from outside this code: the MSP
`assembly.json` vector and its Python verifier (descriptor checksums), an independent
Python base58check (Zpub/tpub/Vpub strings), keys generated with embit (an independent
Python bitcoin library) from the public BIP-39 test mnemonic, real exports from
BlueWallet, Nunchuk, and SeedSigner (static and animated), and Coldcard and Sparrow
exports built from those projects' source code. See `tests/fixtures/wallet-setup/README.md`.

## Not yet

- A real Coldcard Q export. The Coldcard and Sparrow export fixtures are built from those
  projects' source code with independently generated keys, not captured from devices.
- In `ur-native.mjs`: `decodeCryptoAccount` prints `00000000` when an output's origin omits
  the fingerprint instead of using the account's fingerprint (this module then asks the
  owner). SeedSigner includes the fingerprint; other devices are unchecked. `crypto-hdkey`
  is not decoded.
- Nested segwit, Taproot, and more than 15 keys.

## Chain codes

Every key object carries `publicKeyHex` and `chainCodeHex`. Together they are the key material: the chain code, with the public key, decides every child key and address, while the fingerprint and path are labels anyone can write. A copy of a key with the real public key and a forged chain code passes any check that looks only at the fingerprint or the public key, and every device registering it shows the same addresses, yet the owner's device cannot sign for them. `buildWallet` refuses two such copies; the page refuses a received key, a received finished wallet, a key being kept, or a loaded key file when it carries a key the tab already holds or sent with a different chain code. `tests/fixtures/wallet-setup/forged-chain-code-2of3.json` is the test case.
