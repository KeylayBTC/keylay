// Tests for wallet-setup.mjs. Run: node tools/wallet-setup-test.mjs
// Expected values come from outside this code: the MSP assembly vector and its
// Python verifier (descriptor checksums), and an independent Python base58check
// (the Zpub/tpub/Vpub strings). Test keys only; never fund.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  readKeyExport, chooseKey, completeKey, buildWallet, describeKey,
  decodeXpub, base58Decode, base58Encode,
} from './wallet-setup.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = name => readFileSync(join(here, '../tests/fixtures/wallet-setup', name), 'utf8');
const vector = JSON.parse(fixture('msp-assembly-2of3.json'));

let pass = 0, fail = 0;
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail); }
}
function throws(name, fn, pattern) {
  try { fn(); fail++; console.log('FAIL', name, '(did not throw)'); }
  catch (e) { ok(name, pattern.test(e.message), `(message: ${e.message})`); }
}

// ---- fixed test data ----
const [ALICE, BOB, CAROL] = vector.inputs.key_contributions.map(c => c.key); // 397a4a50, c8e3b3d3, 70ecd03a
const xpubOf = expr => expr.split(']')[1];
const ALICE_XPUB = xpubOf(ALICE);
// From an independent Python base58check (same key material, other version bytes):
const ALICE_ZPUB = 'Zpub75SQ4dJWBC6DYmRkpiBCzaqMbEXAanwi7BiXG6e62QYbGvwNoKn3nczYsqpVTRrV3LagucYFEk8o4mLvPJz37oLrbCu9piRNYzQs8ih5grb';
const ALICE_YPUB = 'Ypub6kc8kxdb2WYjhUEdzMPanVjrRGNieAxDC5CJUhkCeQAiDq89YfcVAZLQrdruTXCZdhTtA8wgn5nFBUjMfca2KZfFisCjEobtHGMDk8UQU45';
const ALICE_TPUB = 'tpubDFFQrJ3v29QLhQ4zfX84xFdurdHfUanBWKci8bdvEXiKHqQibpujbpVBGm2dRgGynVp19ersyJsEsCze3YrJGHKH5f9Cw1ydhmc7XeVzkiG';
const ALICE_VPUB = 'Vpub5n7LqxcqaTvJ9afHVH2iAETLuMwNpJyiSjde8X4YWP354XgTnh7oJNMzo1z9ToEoQn7TuiA1Q6ibXctfWXKyvrcT7r7TV59RU6AHaQm9s1j';
// Checksums from the MSP Python verifier's descriptor_checksum:
const CHECKSUM = { template: 'jy43mxww', multipath: 'dyk6a86r', receive: '8ujwt5th', change: 'zfe54jml' };

const single = expr => { const r = readKeyExport(expr); return r.key; };

// ---- 1. the MSP assembly vector ----
const keys = [ALICE, BOB, CAROL].map(single);
ok('each vector key reads as one key', keys.every(Boolean));
const wallet = buildWallet({ keys, threshold: 2 });
ok('template descriptor matches MSP vector byte for byte', wallet.templateDescriptor === vector.expect.descriptor_template,
  `\n got  ${wallet.templateDescriptor}\n want ${vector.expect.descriptor_template}`);
ok('keys sorted as the vector sorts them', JSON.stringify(wallet.keys.map(k => k.expression)) === JSON.stringify(vector.intermediate.key_expressions_sorted));
ok('multipath descriptor checksum', wallet.descriptor.endsWith('/<0;1>/*))#' + CHECKSUM.multipath));
ok('receive descriptor checksum', wallet.receiveDescriptor.endsWith('/0/*))#' + CHECKSUM.receive));
ok('change descriptor checksum', wallet.changeDescriptor.endsWith('/1/*))#' + CHECKSUM.change));
ok('policy text', wallet.policy === '2 of 3' && wallet.network === 'main');
ok('input order does not change the wallet', buildWallet({ keys: [keys[2], keys[0], keys[1]], threshold: 2 }).descriptor === wallet.descriptor);

// ---- 2. whole-wallet exports (BSMS, descriptors): several keys, person picks ----
const layouts = {
  'BSMS round 2 (A)': vector.expect.bsms_round2_file,
  'receive descriptor (C)': wallet.receiveDescriptor,
  'receive and change lines (D)': wallet.receiveDescriptor + '\n' + wallet.changeDescriptor,
  'multipath descriptor (E)': wallet.descriptor,
  'Coldcard setup file': wallet.coldcardSetupFile,
};
for (const [name, text] of Object.entries(layouts)) {
  const r = readKeyExport(text);
  ok(`${name}: asks the person to pick among 3 keys`, r.choice === 'pick' && r.candidates.length === 3, JSON.stringify(r.message));
  ok(`${name}: rebuilding gives the same wallet`, buildWallet({ keys: r.candidates, threshold: 2 }).templateDescriptor === vector.expect.descriptor_template);
}

// ---- 3. Nunchuk dummy-wallet workaround: real key plus a throwaway key ----
const dummyWallet = buildWallet({ keys: [keys[0], keys[1]], threshold: 2 }).receiveDescriptor;
const nunchuk = readKeyExport(dummyWallet);
ok('dummy wallet: asks to pick between 2 keys', nunchuk.choice === 'pick' && nunchuk.candidates.length === 2);
ok('dummy wallet: picking by fingerprint (any case) returns that key', chooseKey(nunchuk, '397A4A50').xpub === ALICE_XPUB);
throws('dummy wallet: unknown fingerprint is refused', () => chooseKey(nunchuk, 'deadbeef'), /No single key/);

// ---- 4. single-cosigner exports ----
const coldcardJson = JSON.stringify({
  xfp: '397A4A50', account: '0',
  p2sh_p2wsh_deriv: "m/48'/0'/0'/2'", p2sh_p2wsh: ALICE_YPUB,   // nested segwit: ignored
  p2wsh_deriv: "m/48'/0'/0'/2'", p2wsh: ALICE_ZPUB,
});
let r = readKeyExport(coldcardJson);
ok('Coldcard-style JSON (synthetic): one key, picked automatically', r.choice === 'auto' && r.key.fingerprint === '397a4a50');
ok('Coldcard-style JSON: Zpub converted to standard xpub', r.key && r.key.xpub === ALICE_XPUB);

r = readKeyExport(JSON.stringify({ xfp: '397A4A50', bip48_2: { deriv: "m/48'/0'/0'/2'", xpub: ALICE_XPUB, _pub: ALICE_ZPUB } }));
ok('Coldcard generic-JSON shape (synthetic): one key', r.choice === 'auto' && r.key.expression === ALICE);

r = readKeyExport(`wsh(cosigner(${ALICE}))\nwpkh(${ALICE})`);
ok('crypto-account text (synthetic): picks the wsh key, ignores single-sig', r.choice === 'auto' && r.key.expression === ALICE);

r = readKeyExport(ALICE.replace(/'/g, 'h'));
ok("path written with h instead of ' is accepted", r.choice === 'auto' && r.key.expression === ALICE);

// ---- 5. testnet ----
r = readKeyExport(`[397a4a50/48'/1'/0'/2']${ALICE_VPUB}`);
ok('testnet Vpub becomes tpub', r.choice === 'auto' && r.key.xpub === ALICE_TPUB && r.key.network === 'test' && r.key.notes.length === 0);
ok('describeKey says testnet', r.key && describeKey(r.key) === 'Device 397a4a50 · multisig account 0 · testnet');
throws('mainnet and testnet keys cannot be mixed', () => buildWallet({ keys: [keys[1], keys[2], r.key], threshold: 2 }), /same network/);

// ---- 6. exports that must be refused, with a reason ----
r = readKeyExport(`[397a4a50/48'/0'/0'/1']${ALICE_XPUB}`);
ok('wrong path label: refused', r.choice === 'none' && r.problems.some(p => /path label is wrong/.test(p)));
const damaged = ALICE_XPUB.slice(0, 40) + (ALICE_XPUB[40] === 'a' ? 'b' : 'a') + ALICE_XPUB.slice(41);
r = readKeyExport(`[397a4a50/48'/0'/0'/2']${damaged}`);
ok('mistyped xpub: refused as damaged', r.choice === 'none' && r.problems.some(p => /checksum/.test(p)));
r = readKeyExport(`sh(wsh(sortedmulti(2,${ALICE},${BOB})))`);
ok('nested segwit wallet: refused with guidance', r.choice === 'none' && /native segwit/.test(r.message));

throws('same key twice', () => buildWallet({ keys: [keys[0], keys[0], keys[1]], threshold: 2 }), /added twice/);
throws('threshold 0', () => buildWallet({ keys, threshold: 0 }), /between 1 and 3/);
throws('threshold above key count', () => buildWallet({ keys, threshold: 4 }), /between 1 and 3/);
throws('one key is not multisig', () => buildWallet({ keys: [keys[0]], threshold: 1 }), /at least two/);

// ---- 7. Coldcard setup file contents ----
const cc = wallet.coldcardSetupFile.split('\n');
ok('Coldcard file: policy, derivation, format lines', cc.includes('Policy: 2 of 3') && cc.includes("Derivation: m/48'/0'/0'/2'") && cc.includes('Format: P2WSH'));
ok('Coldcard file: one uppercase XFP line per key', ['397A4A50', '70ECD03A', 'C8E3B3D3'].every(f => cc.some(l => l.startsWith(f + ': xpub'))));
ok('Coldcard file: wallet name kept to 20 safe characters', buildWallet({ keys, threshold: 2, name: 'Family vault <2026> & more!!' }).name === 'Family vault 2026  m');

// ---- 8. base58 ----
let roundTrips = true;
for (let i = 0; i < 200; i++) {
  const bytes = Uint8Array.from({ length: (i % 40) + 1 }, (_, j) => (j < i % 3 ? 0 : (i * 31 + j * 17) & 0xff));
  if (base58Decode(base58Encode(bytes)).join() !== bytes.join()) roundTrips = false;
}
ok('base58 round-trips, including leading zero bytes', roundTrips);
ok('decodeXpub reads depth and child number', (() => { const d = decodeXpub(ALICE_XPUB); return d.depth === 4 && d.childNumber === 0x80000002; })());


// ---- 9. real exports (Dec 10) ----
const BLUEWALLET = fixture('bluewallet-share-multisig-key.txt');
const NUNCHUK = fixture('nunchuk-export-xpub-multisig.txt');
r = readKeyExport(BLUEWALLET);
ok('BlueWallet share: one key, read automatically', r.choice === 'auto' && r.key.fingerprint === '80c457c4' && r.key.path === "48'/0'/0'/2'");
r = readKeyExport(BLUEWALLET.replace('80c457c4', '80c457c5'));
ok('BlueWallet share with a mistyped fingerprint: refused by its descriptor checksum', r.choice === 'none' && /checksum/.test(r.message));
r = readKeyExport(NUNCHUK);
ok('Nunchuk multisig export: one key, read automatically', r.choice === 'auto' && r.key.fingerprint === 'e71df599');
const mixed = buildWallet({ keys: [readKeyExport(BLUEWALLET).key, readKeyExport(NUNCHUK).key, keys[0]], threshold: 2 });
ok('BlueWallet + Nunchuk + vector key build one 2-of-3 wallet', mixed.policy === '2 of 3' && mixed.keys.length === 3);
r = readKeyExport(NUNCHUK.slice(0, 70) + '\n' + NUNCHUK.slice(70));
ok('key broken across two lines when copied: still read', r.choice === 'auto' && r.key.fingerprint === 'e71df599');

// ---- 10. keys missing a fingerprint or path (Sparrow's xpub QR, and similar) ----
const AA = JSON.parse(fixture('abandon-about-keys.json'));
const K = AA.keys, AA_FP = AA.fingerprint;
const WSH0 = K["m/48'/0'/0'/2'"];
r = readKeyExport(WSH0);
ok('bare xpub: asks for fingerprint and account', r.choice === 'complete' && r.partial.needs.join() === 'fingerprint,account', r.message);
let done = completeKey(r.partial, { fingerprint: '73C5DA0A' });
ok('bare xpub completed: standard origin form, marked as typed by hand',
  done.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}` && done.enteredByHand && done.notes.some(n => /typed by hand/.test(n)));
r = readKeyExport(K["m/48'/0'/0'/2' as Zpub"]);
ok('bare Zpub: completed to the same standard xpub', r.choice === 'complete' && completeKey(r.partial, { fingerprint: AA_FP }).xpub === WSH0);
r = readKeyExport(K["m/48'/0'/1'/2'"]);
ok('second account: path uses the account given', r.choice === 'complete' && completeKey(r.partial, { fingerprint: AA_FP, account: 1 }).path === "48'/0'/1'/2'");
r = readKeyExport(K["m/48'/1'/0'/2' (testnet)"]);
done = r.choice === 'complete' && completeKey(r.partial, { fingerprint: AA_FP });
ok('bare tpub: testnet path chosen from the key', done && done.path === "48'/1'/0'/2'" && done.network === 'test');
throws('completing with a non-fingerprint is refused', () => completeKey(readKeyExport(WSH0).partial, { fingerprint: 'xyz' }), /8-character/);
throws('completing with 00000000 is refused', () => completeKey(readKeyExport(WSH0).partial, { fingerprint: '00000000' }), /8-character/);
r = readKeyExport(`[${AA_FP}]${WSH0}`);
ok('fingerprint but no path: asks only for the account', r.choice === 'complete' && r.partial.needs.join() === 'account' && r.partial.fingerprint === AA_FP);
r = readKeyExport(`[00000000/48'/0'/0'/2']${WSH0}`);
ok('fingerprint 00000000: treated as missing, path kept', r.choice === 'complete' && r.partial.needs.join() === 'fingerprint' && r.partial.path === "48'/0'/0'/2'");
r = readKeyExport(`Master fingerprint: 73C5DA0A\nDerivation: m/48'/0'/0'/2'\nxpub: ${WSH0}`);
ok('labeled fields copied from a key-details screen: read automatically', r.choice === 'auto' && r.key.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}`);
r = readKeyExport(`Fingerprint: 73C5DA0A\n${WSH0}`);
ok('labeled fingerprint without a path: asks only for the account', r.choice === 'complete' && r.partial.needs.join() === 'account');
r = readKeyExport(`${WSH0}\n${K["m/48'/0'/1'/2'"]}`);
ok('two bare xpubs: refused, asks for one key with its fingerprint', r.choice === 'none' && /several keys without fingerprints/.test(r.message));

// ---- 11. the wrong kind of key: refused, with what to export instead ----
const wrongKind = [
  ['bare single-sig key', K["m/84'/0'/0'"], /single-signature/],
  ['bare nested-segwit multisig key', K["m/48'/0'/0'/1'"], /nested segwit/],
  ['bare Taproot multisig key', K["m/48'/0'/0'/3'"], /Taproot/],
  ['Nunchuk-style single-sig export', `[${AA_FP}/84'/0'/0']${K["m/84'/0'/0'"]}`, /single-signature/],
  ['nested-segwit key with its path', `[${AA_FP}/48'/0'/0'/1']${K["m/48'/0'/0'/1'"]}`, /nested segwit/],
  ['single-sig wallet descriptor', `wpkh([${AA_FP}/84'/0'/0']${K["m/84'/0'/0'"]}/0/*)`, /single-signature/],
];
for (const [name, text, pattern] of wrongKind) {
  r = readKeyExport(text);
  ok(`${name}: refused, says what it is and to export the P2WSH key`, r.choice === 'none' && pattern.test(r.message) && /P2WSH/.test(r.message), r.message);
}


// ---- 12. a preliminary (throwaway) wallet descriptor: one real key among several ----
const prelim = buildWallet({ keys: [readKeyExport(BLUEWALLET).key, completeKey(readKeyExport(WSH0).partial, { fingerprint: AA_FP })], threshold: 2 }).receiveDescriptor;
r = readKeyExport(prelim);
ok('preliminary 2-of-2 descriptor: asks to pick, offers no default', r.choice === 'pick' && r.key === null && r.candidates.length === 2);
ok('preliminary descriptor: the owner picks the BlueWallet key by fingerprint', chooseKey(r, '80C457C4').fingerprint === '80c457c4');


// ---- 13. SeedSigner static xpub export (Dec 10): origin plus a Zpub ----
const SEEDSIGNER = fixture('seedsigner-export-xpub-static.txt');
r = readKeyExport(SEEDSIGNER);
ok('SeedSigner static export: one key, Zpub converted to xpub', r.choice === 'auto' && r.key.fingerprint === '73899086' && r.key.xpub.startsWith('xpub6DZ4hpS3eeeZ'));
const fourSources = buildWallet({ keys: [readKeyExport(BLUEWALLET).key, readKeyExport(NUNCHUK).key, r.key], threshold: 2 });
ok('BlueWallet + Nunchuk + SeedSigner exports build one 2-of-3 wallet', fourSources.policy === '2 of 3');


// ---- 14. formats taken from the wallets' own source code (Dec 10) ----
// Coldcard firmware, shared/multisig.py export_multisig_xpubs(): ccxp-XXXXXXXX.json with
// p2sh (m/45h), p2sh_p2wsh (Ypub), p2wsh (Zpub), *_desc templates, account, xfp.
r = readKeyExport(fixture('coldcard-ccxp-export-modeled.json'));
ok('Coldcard ccxp export (layout from firmware source): picks the P2WSH key, Zpub converted',
  r.choice === 'auto' && r.key.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}`, r.message);
// Sparrow, io/Bip129.java exportKeystore(): "BSMS 1.0", "00", [fp/path]xpub, label.
r = readKeyExport(fixture('sparrow-keystore-export-bsms-modeled.txt'));
ok('Sparrow keystore Export… (BSMS record, layout from Sparrow source): one key, read automatically',
  r.choice === 'auto' && r.key.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}`, r.message);
r = readKeyExport(WSH0);
ok('bare xpub: the message points Sparrow users to Export… and to the Master fingerprint field', /Export…/.test(r.message) && /Master fingerprint/.test(r.message));
// SeedSigner animated UR export, as Keylay decodes it (captured Dec 10 with the fountain fix).
r = readKeyExport(fixture('seedsigner-export-xpub-animated-decoded.txt'));
ok('SeedSigner animated export: the same key as its static export', r.choice === 'auto' && r.key.expression === readKeyExport(SEEDSIGNER).key.expression);


// ---- 15. more signers, formats taken from their firmware source (Dec 19) ----
// Each is filled with the same public test-mnemonic key as the Coldcard fixture.
// Passport Core, wallets/multisig_json.py create_multisig_json_wallet(): Coldcard-style JSON
// with p2sh, p2wsh_p2sh (note: not p2sh_p2wsh), p2wsh (Zpub), *_deriv with ', and xfp; no
// account field. Sent as ur:bytes over QR, or saved as {xfp}-sparrow-multisig.json.
r = readKeyExport(fixture('passport-multisig-export-modeled.json'));
ok('Passport Core multisig export (layout from firmware source): picks the P2WSH key, Zpub converted',
  r.choice === 'auto' && r.key.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}`, r.message);
// Keystone 3 Pro (Bitcoin-only firmware), gui_export_pubkey_widgets.c
// CreateExportPubkeyComponent(): p2wsh first, then p2sh_p2wsh, p2sh, account "0", xfp.
const KEYSTONE_SD = fixture('keystone-export-xpub-multisig-sd-modeled.json');
r = readKeyExport(KEYSTONE_SD);
ok('Keystone multisig xpub file (layout from firmware source): picks the P2WSH key',
  r.choice === 'auto' && r.key.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}`, r.message);
const AA_ZPUB = JSON.parse(fixture('coldcard-ccxp-export-modeled.json')).p2wsh;
r = readKeyExport(KEYSTONE_SD.replace(WSH0, AA_ZPUB));
ok('Keystone multisig xpub file with the key written as a Zpub: same key',
  r.choice === 'auto' && r.key.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}`, r.message);
// Krux, key.py key_expression(): [fingerprint/48h/0h/0h/2h]xpub, with h for hardened.
r = readKeyExport(fixture('krux-xpub-multisig-modeled.txt'));
ok('Krux multisig xpub QR text (layout from firmware source): one key, read automatically',
  r.choice === 'auto' && r.key.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}`, r.message);
// Jade (bcur.c bcur_build_cbor_crypto_account) and Keystone (rust multi_sig
// export_xpub_by_crypto_account) both send ur:crypto-account with one wsh key. Keylay's UR
// decoder turns that into this line (checksum confirmed with an independent Python BIP-380
// implementation); tests/wallet-setup.spec.js checks the decoding.
r = readKeyExport(`wsh([${AA_FP}/48'/0'/0'/2']${WSH0})#mjmhwqv9`);
ok('Jade and Keystone crypto-account, as Keylay decodes it: one key, checksum verified',
  r.choice === 'auto' && r.key.expression === `[${AA_FP}/48'/0'/0'/2']${WSH0}`, r.message);


// ---- 16. chain codes: a copy of a key with its real public key and a forged chain code ----
// forged-chain-code-2of3.json: the abandon-about test key at 48'/0'/0'/2' with its chain code
// replaced (built in Python, independently of this module). Its fingerprint and public key are
// genuine, so checks that look only at those pass; its addresses are ones the seed can't sign.
const FORGED = JSON.parse(fixture('forged-chain-code-2of3.json'));
const genuineCopy = readKeyExport(`[73c5da0a/48'/0'/0'/2']${FORGED.genuine_xpub}`);
const forgedCopy = readKeyExport(`[73c5da0a/48'/0'/0'/2']${FORGED.forged_xpub}`);
ok('a key carries its chain code: the test key\'s matches the fixture',
  genuineCopy.choice === 'auto' && genuineCopy.key.chainCodeHex === FORGED.genuine_chain_code, genuineCopy.message);
ok('the forged copy has the same public key and a different chain code',
  forgedCopy.choice === 'auto' && forgedCopy.key.publicKeyHex === genuineCopy.key.publicKeyHex
  && forgedCopy.key.chainCodeHex === FORGED.forged_chain_code && forgedCopy.key.chainCodeHex !== genuineCopy.key.chainCodeHex, forgedCopy.message);
let altered = '';
try { buildWallet({ keys: [genuineCopy.key, forgedCopy.key], threshold: 2 }); } catch (e) { altered = e.message; }
ok('both copies in one list: refused as altered, not as a plain duplicate',
  altered === 'Two copies of the same public key (device 73c5da0a) carry different chain codes, so one of them was altered. Don\'t use either; ask the key\'s owner to export it again.', altered);
const forgedKeys = [forgedCopy.key, ...FORGED.other_keys.map(t => readKeyExport(t).key)];
const genuineKeys = [genuineCopy.key, ...FORGED.other_keys.map(t => readKeyExport(t).key)];
ok('the fixture\'s two descriptors are what this module builds from those keys',
  buildWallet({ keys: forgedKeys, threshold: 2, name: 'Keylay forged' }).descriptor === FORGED.descriptor_forged
  && buildWallet({ keys: genuineKeys, threshold: 2, name: 'Keylay genuine' }).descriptor === FORGED.descriptor_genuine
  && buildWallet({ keys: forgedKeys, threshold: 2, name: 'Keylay forged' }).coldcardSetupFile === FORGED.coldcard_file_forged);
r = readKeyExport(FORGED.descriptor_forged);
ok('the forged descriptor still reads as three keys, the altered one with the forged chain code',
  r.choice === 'pick' && r.candidates.length === 3 && r.candidates.some(k => k.chainCodeHex === FORGED.forged_chain_code), r.message);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
