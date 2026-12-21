// ============================================================================
// wallet-setup.mjs — read cosigner key exports and build a multisig wallet
// ----------------------------------------------------------------------------
// Source of truth for the "Set up a shared wallet" feature. Same pattern as
// ur-native.mjs: this file is tested in Node (tools/wallet-setup-test.mjs) and
// pasted into index.html as one block, `window.KeylayWallet`, with the import
// line below replaced by:  const { sha256, descriptorChecksum } = window.KeylayUR;
//
// What it does:
//   readKeyExport(text)  — find the cosigner keys in whatever a wallet or device
//                          exported: Coldcard JSON, a Coldcard multisig setup
//                          file, a BSMS file, a descriptor (including a whole
//                          wallet's descriptor, e.g. Nunchuk's dummy-wallet
//                          workaround), decoded UR crypto-account text, or a
//                          plain [fingerprint/path]xpub line.
//   chooseKey(result, fp)— when an export holds several keys, the person who
//                          made it picks theirs by fingerprint.
//   completeKey(partial, {fingerprint, account})
//                        — when an export has the key but not its fingerprint
//                          or path (Sparrow's xpub QR), the key's owner types the
//                          8-character fingerprint; the path is read from the key.
//   buildWallet({...})   — sort the keys and build the wallet descriptor
//                          (byte-exact with MSP spec §6.6a for the template
//                          form) plus the files wallets import.
//
// Only public keys pass through here. Nothing is sent anywhere.
// Not computed here: addresses (that needs secp256k1 math the browser doesn't
// provide). The first receive address is read from each signing device's own
// screen and compared between people — the check that matters anyway.
// Scope of v1: native segwit multisig, wsh(sortedmulti(...)), BIP-48 keys.
// ============================================================================

import { sha256, descriptorChecksum } from './ur-native.mjs';

// ---------- extended public keys (xpub) ----------

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** Version bytes of every xpub variant we accept, and what each one means. */
const XPUB_VERSIONS = {
  '0488b21e': { network: 'main', label: 'xpub' },
  '049d7cb2': { network: 'main', label: 'ypub' },
  '04b24746': { network: 'main', label: 'zpub' },
  '0295b43f': { network: 'main', label: 'Ypub' },
  '02aa7ed3': { network: 'main', label: 'Zpub' },
  '043587cf': { network: 'test', label: 'tpub' },
  '044a5262': { network: 'test', label: 'upub' },
  '045f1cf6': { network: 'test', label: 'vpub' },
  '024289ef': { network: 'test', label: 'Upub' },
  '02575483': { network: 'test', label: 'Vpub' },
};
const STANDARD_VERSION = { main: '0488b21e', test: '043587cf' };

const toHex = u8 => Array.from(u8, b => b.toString(16).padStart(2, '0')).join('');
const fromHex = hex => Uint8Array.from(hex.match(/../g).map(h => parseInt(h, 16)));

/** @param {string} str @returns {Uint8Array} */
function base58Decode(str) {
  const bytes = [];
  for (const ch of str) {
    let carry = BASE58.indexOf(ch);
    if (carry < 0) throw new Error(`"${ch}" is not a valid character in an extended public key`);
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  for (const ch of str) { if (ch !== '1') break; bytes.push(0); }
  return Uint8Array.from(bytes.reverse());
}

/** @param {Uint8Array} bytes @returns {string} */
function base58Encode(bytes) {
  const digits = [];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = '';
  for (const byte of bytes) { if (byte !== 0) break; out += '1'; }
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58[digits[i]];
  return out;
}

const checksum4 = payload => sha256(sha256(payload)).slice(0, 4);

/**
 * Decode any xpub variant (xpub, tpub, Zpub, Vpub, ...) and check its checksum.
 * @returns {{ network: 'main'|'test', variant: string, depth: number,
 *             childNumber: number, publicKeyHex: string, chainCodeHex: string,
 *             standard: string }}
 *          `standard` is the same key re-encoded as xpub (mainnet) or tpub (testnet).
 *          `chainCodeHex` is the 32-byte chain code, which with the public key decides
 *          every child key and address; the fingerprint and path are only labels.
 */
function decodeXpub(text) {
  const raw = base58Decode(text);
  if (raw.length !== 82) throw new Error('not an extended public key (wrong length)');
  const payload = raw.slice(0, 78);
  if (toHex(checksum4(payload)) !== toHex(raw.slice(78))) {
    throw new Error('the key is damaged: its checksum does not match (a character may have been mistyped)');
  }
  const version = XPUB_VERSIONS[toHex(payload.slice(0, 4))];
  if (!version) throw new Error('not an extended public key this tool knows (unknown version prefix)');
  const publicKey = payload.slice(45, 78);
  if (publicKey[0] !== 0x02 && publicKey[0] !== 0x03) throw new Error('the key bytes are not a valid public key');
  const childNumber = new DataView(payload.buffer, payload.byteOffset + 9, 4).getUint32(0, false);
  const std = Uint8Array.from([...fromHex(STANDARD_VERSION[version.network]), ...payload.slice(4)]);
  return {
    network: version.network,
    variant: version.label,
    depth: payload[4],
    childNumber,
    publicKeyHex: toHex(publicKey),
    chainCodeHex: toHex(payload.slice(13, 45)),
    standard: base58Encode(Uint8Array.from([...std, ...checksum4(std)])),
  };
}

// ---------- key paths ----------

/** "48h/0'/0H/2'" or "m/48'/0'/0'/2'" -> [{index: 48, hardened: true}, ...] */
function parsePath(pathText) {
  const parts = pathText.replace(/^m\/?/, '').split('/').filter(Boolean);
  return parts.map(p => {
    const m = p.match(/^(\d+)(['hH]?)$/);
    if (!m) throw new Error(`"${p}" is not a valid step in a key path`);
    const index = Number(m[1]);
    if (index >= 0x80000000) throw new Error(`"${p}" is out of range in a key path`);
    return { index, hardened: m[2] !== '' };
  });
}
const pathToString = steps => steps.map(s => s.index + (s.hardened ? "'" : '')).join('/');

/** BIP-48 native-segwit multisig path: m/48'/coin'/account'/2'. */
function bip48Wsh(steps) {
  if (steps.length !== 4 || !steps.every(s => s.hardened)) return null;
  if (steps[0].index !== 48 || steps[3].index !== 2 || steps[1].index > 1) return null;
  return { network: steps[1].index === 0 ? 'main' : 'test', account: steps[2].index };
}

// ---------- one cosigner key ----------

/**
 * Validate one key found in an export and put it in standard form.
 * @param {string} fingerprintText 8 hex digits
 * @param {string} pathText origin path, with or without a leading "m/"
 * @param {string} xpubText any xpub variant
 * @param {string} context the script around it: 'wsh', 'sh-wsh', 'single-sig', 'none', ...
 * @returns {CosignerKey}
 *
 * @typedef {object} CosignerKey
 * @property {string} fingerprint  8 lowercase hex digits
 * @property {string} path         e.g. "48'/0'/0'/2'" (no leading m/)
 * @property {string} xpub         standard xpub or tpub
 * @property {'main'|'test'} network
 * @property {string} expression   "[fingerprint/path]xpub" as it goes in a descriptor
 * @property {string} publicKeyHex for duplicate detection
 * @property {string} chainCodeHex with publicKeyHex, the key material: a copy of a key whose
 *                                 public key matches but whose chain code differs is forged
 * @property {boolean} multisigPath true when the path is BIP-48 native-segwit multisig
 * @property {string} context
 * @property {string[]} notes      plain-language warnings to show the person
 * @property {boolean} enteredByHand true when the owner typed the fingerprint or account
 */
function makeKey(fingerprintText, pathText, xpubText, context) {
  if (!/^[0-9a-fA-F]{8}$/.test(fingerprintText)) throw new Error(`"${fingerprintText}" is not a fingerprint (8 hex digits)`);
  if (/^0{8}$/.test(fingerprintText)) throw new Error('the fingerprint is missing (00000000)');
  const steps = parsePath(pathText);
  const decoded = decodeXpub(xpubText);
  checkPathMatchesKey(steps, decoded);
  const notes = [];
  const bip48 = bip48Wsh(steps);
  if (!bip48) notes.push(`The path m/${pathToString(steps)} is not the usual multisig path (m/48'/0'/0'/2'). Some wallets will not accept it.`);
  else if (bip48.network !== decoded.network) notes.push('The path says one network (mainnet or testnet) and the key says the other.');
  const fingerprint = fingerprintText.toLowerCase();
  const path = pathToString(steps);
  return {
    fingerprint, path, xpub: decoded.standard, network: decoded.network,
    expression: `[${fingerprint}/${path}]${decoded.standard}`,
    publicKeyHex: decoded.publicKeyHex,
    chainCodeHex: decoded.chainCodeHex,
    multisigPath: !!bip48, context, notes, enteredByHand: false,
  };
}

/** The key itself records how deep it is and its last path step; the label must agree. */
function checkPathMatchesKey(steps, decoded) {
  if (decoded.depth === 0) throw new Error('this is a master key, not an account key');
  if (decoded.depth !== steps.length) {
    throw new Error(`the path m/${pathToString(steps)} has ${steps.length} steps but the key is ${decoded.depth} steps deep, so the path label is wrong`);
  }
  const last = steps[steps.length - 1];
  if (decoded.childNumber !== ((last.index | (last.hardened ? 0x80000000 : 0)) >>> 0)) {
    throw new Error(`the key was not derived at the path m/${pathToString(steps)}, so the path label is wrong`);
  }
}

const HARDENED = 0x80000000;

/** Plain-language name for what a key is for, from its path. */
function explainPath(steps) {
  const [purpose, , , script] = steps.map(s => s.index);
  if (purpose === 48 && script === 1) return 'This is a multisig key for nested segwit (P2SH-P2WSH).';
  if (purpose === 48 && script === 3) return 'This is a multisig key for Taproot.';
  if (purpose === 84) return 'This is a single-signature key (native segwit).';
  if (purpose === 49) return 'This is a single-signature key (nested segwit).';
  if (purpose === 44) return 'This is a single-signature key (legacy).';
  if (purpose === 86) return 'This is a single-signature key (Taproot).';
  return `This key's path, m/${pathToString(steps)}, is not a multisig path.`;
}
const EXPORT_AGAIN = "Export the multisig key for native segwit instead (often labeled \"multisig\" or \"P2WSH\"; its path is m/48'/0'/0'/2').";

/** Same idea when there is no path label: judge by depth and last step alone. */
function explainBareKey(decoded) {
  if (decoded.depth === 3) return 'This looks like a single-signature account key.';
  if (decoded.depth === 4 && decoded.childNumber === (HARDENED | 1) >>> 0) return 'This looks like a multisig key for nested segwit (P2SH-P2WSH).';
  if (decoded.depth === 4 && decoded.childNumber === (HARDENED | 3) >>> 0) return 'This looks like a multisig key for Taproot.';
  return 'This is not a multisig account key.';
}

/**
 * A key that arrived without its fingerprint, its path, or both. Only the
 * key's owner can supply the fingerprint; the path of a BIP-48 native-segwit
 * key is fixed except for the account number.
 * @typedef {object} PartialKey
 * @property {string} xpub standard xpub or tpub
 * @property {'main'|'test'} network
 * @property {string|null} fingerprint
 * @property {string|null} path
 * @property {('fingerprint'|'account')[]} needs
 */
function makePartial(xpubText, fingerprintText, pathText) {
  const decoded = decodeXpub(xpubText);
  if (pathText) {
    const steps = parsePath(pathText);
    checkPathMatchesKey(steps, decoded);
    if (!bip48Wsh(steps)) throw new Error(`${explainPath(steps)} ${EXPORT_AGAIN}`);
  } else if (!(decoded.depth === 4 && decoded.childNumber === (HARDENED | 2) >>> 0)) {
    throw new Error(`${explainBareKey(decoded)} ${EXPORT_AGAIN}`);
  }
  const fingerprint = fingerprintText && !/^0{8}$/.test(fingerprintText) ? fingerprintText.toLowerCase() : null;
  const needs = [];
  if (!fingerprint) needs.push('fingerprint');
  if (!pathText) needs.push('account');
  return { xpub: decoded.standard, network: decoded.network, fingerprint, path: pathText ? pathToString(parsePath(pathText)) : null, needs };
}

/**
 * Finish a PartialKey with what its owner types in.
 * @param {PartialKey} partial
 * @param {{ fingerprint?: string, account?: number }} answers
 * @returns {CosignerKey} marked enteredByHand
 */
function completeKey(partial, { fingerprint = '', account = 0 } = {}) {
  const fp = partial.fingerprint || String(fingerprint).trim();
  if (!/^[0-9a-fA-F]{8}$/.test(fp) || /^0{8}$/.test(fp)) {
    throw new Error('Enter the 8-character master fingerprint your wallet or device shows for this key (digits 0-9 and letters a-f).');
  }
  if (!Number.isInteger(account) || account < 0 || account >= HARDENED) throw new Error('The account number must be a whole number, usually 0.');
  const path = partial.path || `48'/${partial.network === 'main' ? 0 : 1}'/${account}'/2'`;
  const key = makeKey(fp, path, partial.xpub, 'none');
  return {
    ...key,
    enteredByHand: true,
    notes: [...key.notes, 'Part of this key was typed by hand. A wrong fingerprint or account still builds a wallet, but this key cannot sign for it; the device check before funding catches that.'],
  };
}

/** Plain-language description of a key, for the screen. */
function describeKey(key) {
  const bip48 = bip48Wsh(parsePath(key.path));
  const kind = bip48 ? `multisig account ${bip48.account}` : `path m/${key.path}`;
  return `Device ${key.fingerprint} · ${kind}${key.network === 'test' ? ' · testnet' : ''}`;
}

// ---------- reading exports ----------

const KEY_EXPRESSION = /\[([0-9a-fA-F]{8})((?:\/\d+['hH]?)*)\]([1-9A-HJ-NP-Za-km-z]{100,120})/g;
const BARE_XPUB = /(?<![1-9A-HJ-NP-Za-km-z\]])[xyzXYZtuvUV]pub[1-9A-HJ-NP-Za-km-z]{100,115}(?![1-9A-HJ-NP-Za-km-z])/g;
const HAS_ORIGIN = /\[[0-9a-fA-F]{8}/;
const TRAILING_CHECKSUM = /^(.*?)#([qpzry9x8gf2tvdw0s3jn54khce6mua7l]{8})\s*$/;

/** Which script a descriptor line wraps its keys in. */
function scriptContext(line) {
  const s = line.trim().toLowerCase();
  if (s.startsWith('wsh(')) return 'wsh';
  if (s.startsWith('sh(wsh(')) return 'sh-wsh';
  if (/^(wpkh|pkh|tr|sh\(wpkh)\(/.test(s)) return 'single-sig';
  if (s.startsWith('sh(')) return 'sh';
  return 'none';
}

/** Collects what a scan finds: complete keys, keys missing a fingerprint or path, and problems. */
function newScan() { return { found: [], partials: [], problems: [] }; }

function addKey(scan, fp, path, xpub, context) {
  try {
    if (/^0{8}$/.test(fp) || path === '') scan.partials.push(makePartial(xpub, fp, path || null));
    else scan.found.push(makeKey(fp, path, xpub, context));
  } catch (e) {
    const text = e.message.charAt(0).toUpperCase() + e.message.slice(1).replace(/\.?$/, '.');
    scan.problems.push(/^0{8}$/.test(fp) ? text : `Key ${fp.toLowerCase()}: ${text}`);
  }
}

/**
 * Descriptors, BSMS files, decoded crypto-account text, and plain
 * [fingerprint/path]xpub lines. A line ending in a descriptor checksum is
 * verified first: the xpub's own checksum does not cover the fingerprint or path.
 */
function scanDescriptorText(text, scan) {
  for (const line of text.split(/\r?\n/)) {
    const c = line.match(TRAILING_CHECKSUM);
    if (c) {
      const expected = descriptorChecksum(c[1].trim());
      if (expected && expected !== c[2]) {
        scan.problems.push("A descriptor in this export is damaged: its checksum doesn't match, so something in it was changed or mistyped.");
        continue;
      }
    }
    const context = scriptContext(line);
    for (const m of line.matchAll(KEY_EXPRESSION)) addKey(scan, m[1], m[2].replace(/^\//, ''), m[3], context);
  }
}

/** Coldcard's multisig setup file: "Derivation: m/..." lines and "XFP: xpub" lines. */
function scanColdcardSetupFile(text, scan) {
  let derivation = null;
  for (const line of text.split(/\r?\n/)) {
    const d = line.match(/^\s*#?\s*derivation\s*:\s*(\S+)/i);
    if (d) { derivation = d[1]; continue; }
    const k = line.match(/^\s*([0-9a-fA-F]{8})\s*:\s*(\S+)/);
    if (!k) continue;
    if (!derivation) { scan.problems.push(`The key for ${k[1]} has no derivation path in the file.`); continue; }
    addKey(scan, k[1], derivation, k[2], 'wsh');
  }
}

/**
 * Coldcard-style JSON and similar: an xpub value with a path beside it, and the
 * fingerprint from the same object or the nearest enclosing one. Handles
 * {"xfp", "p2wsh_deriv", "p2wsh"}, {"bip48_2": {"deriv", "xpub"}}, and
 * {"xfp", "path", "xpub"} shapes.
 */
function scanJson(value, scan, inheritedFp = null) {
  if (Array.isArray(value)) { value.forEach(v => scanJson(v, scan, inheritedFp)); return; }
  if (!value || typeof value !== 'object') return;
  const fp = value.xfp || value.fingerprint || value.master_fingerprint || inheritedFp;
  const tryKey = (pathText, xpubText, context) => {
    if (typeof pathText !== 'string' || typeof xpubText !== 'string') return;
    addKey(scan, fp ? String(fp) : '00000000', pathText, xpubText, context);
  };
  for (const [name, v] of Object.entries(value)) {
    const base = name.endsWith('_deriv') ? name.slice(0, -'_deriv'.length) : null;
    if (base && typeof value[base] === 'string') {
      tryKey(v, value[base], base === 'p2wsh' ? 'wsh' : base === 'p2sh_p2wsh' ? 'sh-wsh' : 'other');
    }
  }
  const pathText = value.deriv || value.derivation || value.path;
  if (pathText && typeof value.xpub === 'string') tryKey(pathText, value.xpub, 'none');
  for (const v of Object.values(value)) if (v && typeof v === 'object') scanJson(v, scan, fp);
}

/** Text copied from a wallet's key-details screen: "Fingerprint: …", "Derivation: …", the xpub. */
function scanLabeledFields(text, scan) {
  const xpubs = text.match(BARE_XPUB) || [];
  if (xpubs.length !== 1) return;
  const fp = text.match(/(?:master[\s_-]*)?(?:fingerprint|xfp)\s*[:=]?\s*["']?([0-9a-fA-F]{8})\b/i);
  const path = text.match(/(?:derivation(?:[\s_-]*path)?|deriv|path)\s*[:=]\s*["']?(m(?:\/\d+['hH]?)+)/i);
  if (!fp && !path) return;
  addKey(scan, fp ? fp[1] : '00000000', path ? path[1] : '', xpubs[0], 'none');
}

/** An xpub on its own, with no fingerprint or path (Sparrow's xpub QR). */
function scanBareXpubs(text, scan) {
  for (const x of text.match(BARE_XPUB) || []) addKey(scan, '00000000', '', x, 'none');
}

function scanAll(input) {
  const scan = newScan();
  if (input.startsWith('{') || input.startsWith('[{')) {
    let parsed = null;
    try { parsed = JSON.parse(input); } catch { /* not JSON after all */ }
    if (parsed) scanJson(parsed, scan);
  } else if (/^\s*(policy|format)\s*:/im.test(input) && /^\s*[0-9a-fA-F]{8}\s*:/m.test(input)) {
    scanColdcardSetupFile(input, scan);
  } else if (HAS_ORIGIN.test(input)) {
    scanDescriptorText(input, scan);
  } else {
    scanLabeledFields(input, scan);
    if (!scan.found.length && !scan.partials.length && !scan.problems.length) scanBareXpubs(input, scan);
  }
  return scan;
}

/**
 * Find the cosigner key(s) in an export.
 * @param {string} text the export as text (a file's contents, a scanned QR's
 *        text, or decoded UR crypto-account text)
 * @returns {{ choice: 'auto'|'pick'|'complete'|'none', key: CosignerKey|null,
 *             candidates: CosignerKey[], partial: PartialKey|null,
 *             problems: string[], message: string }}
 *   'auto':     exactly one multisig key; `key` is it.
 *   'pick':     several people's keys (e.g. a whole wallet's descriptor); the
 *               person who made the export picks theirs with chooseKey().
 *   'complete': one key missing its fingerprint and/or path; the key's owner
 *               supplies them with completeKey(). `partial.needs` says what.
 *   'none':     nothing usable; `message` says why and what to do instead.
 */
function readKeyExport(text) {
  const input = String(text).replace(/^﻿/, '').trim();
  let scan = scanAll(input);
  if (!scan.found.length && !scan.partials.length) {
    // A key broken across lines or padded with spaces when it was copied.
    const compact = input.replace(/\s+/g, '');
    if (compact !== input) {
      const retry = scanAll(compact);
      if (retry.found.length || retry.partials.length) scan = retry;
    }
  }
  const { found, partials, problems } = scan;

  // Keep keys usable in a native-segwit multisig wallet; one entry per distinct key.
  const usable = [];
  for (const k of found) {
    if (['sh-wsh', 'sh', 'single-sig', 'other'].includes(k.context)) continue;
    if (k.context === 'none' && !k.multisigPath) continue;
    if (!usable.some(u => u.publicKeyHex === k.publicKeyHex)) usable.push(k);
  }
  const result = (choice, extra) => ({ choice, key: null, candidates: usable, partial: null, problems, message: '', ...extra });

  if (usable.length === 1) return result('auto', { key: usable[0] });
  if (usable.length > 1) {
    return result('pick', { message: `This export contains ${usable.length} keys. Pick yours: match the fingerprint your device or wallet shows for your key.` });
  }
  if (partials.length === 1) {
    const p = partials[0];
    const asks = p.needs.includes('fingerprint')
      ? "If your wallet can export the key for a multisig wallet, use that instead: it includes both (in Sparrow, the Export… button on the key's panel under Settings). Otherwise enter your key's 8-character master fingerprint, shown with the key in your wallet or on your device (in Sparrow, \"Master fingerprint\" on the same panel)."
      : '';
    const account = p.needs.includes('account')
      ? " The path is read from the key itself (m/48'/0'/account'/2'); the account is 0 unless you chose another when you made the key."
      : '';
    const what = p.needs.length === 2 ? 'its fingerprint or path' : p.needs[0] === 'fingerprint' ? 'its fingerprint' : 'its path';
    return result('complete', { partial: p, message: `This export has the key but not ${what}. ${asks}${account}`.trim() });
  }
  if (partials.length > 1) {
    return result('none', { message: 'This export has several keys without fingerprints. Export just your own key, with its fingerprint.' });
  }

  let message = 'No multisig key found in this export.';
  const wrongKind = found.find(k => !usable.includes(k));
  if (wrongKind) {
    message = wrongKind.context === 'sh-wsh' || wrongKind.context === 'sh'
      ? `This is a key from a nested segwit (P2SH) wallet. ${EXPORT_AGAIN}`
      : wrongKind.context === 'single-sig' ? `This is a single-signature wallet's key. ${EXPORT_AGAIN}`
      : `${explainPath(parsePath(wrongKind.path))} ${EXPORT_AGAIN}`;
  } else if (problems.length) {
    message = problems[0];
  }
  return result('none', { message });
}

/** For a 'pick' result: return the candidate with this fingerprint. */
function chooseKey(result, fingerprint) {
  const fp = String(fingerprint).trim().toLowerCase();
  const matches = result.candidates.filter(k => k.fingerprint === fp);
  if (matches.length !== 1) throw new Error(`No single key with fingerprint ${fp} in this export.`);
  return matches[0];
}

// ---------- building the wallet ----------

const MAX_KEYS = 15; // P2WSH sortedmulti allows 20 (BIP-383); Coldcard and most devices stop at 15.

/**
 * Build a native-segwit multisig wallet from cosigner keys.
 * @param {{ keys: CosignerKey[], threshold: number, name?: string }} args
 * @returns {{ policy: string, network: 'main'|'test', keys: CosignerKey[],
 *             descriptor: string, receiveDescriptor: string, changeDescriptor: string,
 *             templateDescriptor: string, coldcardSetupFile: string, name: string }}
 *   descriptor: one line covering receive and change (BIP-389 "/<0;1>/*").
 *   receiveDescriptor / changeDescriptor: the older two-line form.
 *   templateDescriptor: the BSMS/BIP-388 form ("/**"), byte-exact with MSP §6.6a.
 */
function buildWallet({ keys, threshold, name = '' }) {
  const n = keys.length;
  if (n < 2) throw new Error('A multisig wallet needs at least two keys.');
  if (n > MAX_KEYS) throw new Error(`At most ${MAX_KEYS} keys: most signing devices cannot register a larger wallet.`);
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > n) {
    throw new Error(`The number of signatures required must be between 1 and ${n}.`);
  }
  const networks = new Set(keys.map(k => k.network));
  if (networks.size !== 1) throw new Error('Some keys are mainnet and some are testnet. All keys must be on the same network.');
  const seen = new Map();
  for (const k of keys) {
    if (seen.has(k.publicKeyHex)) {
      // Same public key, different chain code: one copy was altered. Its addresses would be
      // ones the owner's device cannot sign for, while every fingerprint check still passes.
      if (seen.get(k.publicKeyHex).chainCodeHex !== k.chainCodeHex) {
        throw new Error(`Two copies of the same public key (device ${k.fingerprint}) carry different chain codes, so one of them was altered. Don't use either; ask the key's owner to export it again.`);
      }
      throw new Error(`The same key was added twice (device ${k.fingerprint}). Each cosigner must contribute a different key.`);
    }
    seen.set(k.publicKeyHex, k);
  }
  const fps = keys.map(k => k.fingerprint);
  if (new Set(fps).size !== fps.length) {
    // Allowed (two accounts on one device), but it defeats the point of multisig for most people.
    keys = keys.map(k => fps.filter(f => f === k.fingerprint).length > 1
      ? { ...k, notes: [...k.notes, `Device ${k.fingerprint} holds more than one key in this wallet.`] } : k);
  }

  const sorted = [...keys].sort((a, b) => (a.expression < b.expression ? -1 : a.expression > b.expression ? 1 : 0));
  const withChecksum = body => `${body}#${descriptorChecksum(body)}`;
  const descriptorWith = suffix => withChecksum(`wsh(sortedmulti(${threshold},${sorted.map(k => k.expression + suffix).join(',')}))`);
  const network = [...networks][0];
  const walletName = (name || `Keylay ${threshold}of${n}`).replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 20).trim() || `Keylay ${threshold}of${n}`;

  return {
    policy: `${threshold} of ${n}`,
    network,
    keys: sorted,
    name: walletName,
    descriptor: descriptorWith('/<0;1>/*'),
    receiveDescriptor: descriptorWith('/0/*'),
    changeDescriptor: descriptorWith('/1/*'),
    templateDescriptor: descriptorWith('/**'),
    coldcardSetupFile: coldcardSetupFile(walletName, threshold, sorted),
  };
}

/** Coldcard's multisig setup file format (also imported by Sparrow and others). */
function coldcardSetupFile(name, threshold, sortedKeys) {
  const lines = [
    '# Multisig setup file created by Keylay (keylay.org)',
    '#',
    `Name: ${name}`,
    `Policy: ${threshold} of ${sortedKeys.length}`,
  ];
  const paths = new Set(sortedKeys.map(k => k.path));
  if (paths.size === 1) lines.push(`Derivation: m/${sortedKeys[0].path}`);
  lines.push('Format: P2WSH', '');
  for (const k of sortedKeys) {
    if (paths.size > 1) lines.push(`Derivation: m/${k.path}`);
    lines.push(`${k.fingerprint.toUpperCase()}: ${k.xpub}`);
  }
  return lines.join('\n') + '\n';
}

export {
  readKeyExport, chooseKey, completeKey, buildWallet, describeKey,
  // exported for tests
  decodeXpub, base58Decode, base58Encode, parsePath, makeKey,
};
