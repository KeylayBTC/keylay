// ur-bounds-test.mjs — crafted inputs against the UR/CBOR decoder (external finding E7).
// Each one must fail fast with an error, not hang, allocate wildly, or overflow the stack.
// No dependencies. Usage:  node tools/ur-bounds-test.mjs
import {
  cborRead, cborDecodePart, cborEncodePart, URDecoder, UREncoder, FountainDecoder,
  chooseFragments, bytewordsEncode, crc32,
} from './ur-native.mjs';

let pass = 0, fail = 0;
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, detail); }
}
function rejects(name, fn, pattern, maxMs = 200) {
  const t0 = Date.now();
  try { fn(); fail++; console.log('FAIL', name, '(no error)'); return; }
  catch (e) {
    const ms = Date.now() - t0;
    ok(name, pattern.test(e.message) && ms < maxMs, `(${e.constructor.name}: ${e.message}; ${ms} ms)`);
  }
}
const u8 = (...a) => Uint8Array.from(a);

// --- declared lengths larger than the data ---
rejects('byte string declaring 4 GB with 3 bytes present', () => cborRead(u8(0x5a, 0xff, 0xff, 0xff, 0xff, 1, 2, 3), 0), /truncated/);
rejects('text string declaring more than is present', () => cborRead(u8(0x78, 0x10, 0x41), 0), /truncated/);
rejects('array declaring 4 billion items', () => cborRead(u8(0x9a, 0xff, 0xff, 0xff, 0xff, 0), 0), /truncated/);
rejects('map declaring 4 billion entries', () => cborRead(u8(0xba, 0xff, 0xff, 0xff, 0xff, 0, 0), 0), /truncated/);
rejects('length bytes cut off', () => cborRead(u8(0x1a, 0x00), 0), /truncated/);
rejects('empty input', () => cborRead(new Uint8Array(0), 0), /truncated/);
rejects('indefinite-length array', () => cborRead(u8(0x9f, 0x01, 0xff), 0), /unsupported length/);
rejects('64-bit length', () => cborRead(u8(0x5b, 0, 0, 0, 0, 0, 0, 0, 1, 0), 0), /unsupported length/);

// --- nesting ---
rejects('10,000 nested arrays (stack overflow before the fix)', () => cborRead(new Uint8Array(10000).fill(0x81), 0), /nested too deeply/);
rejects('10,000 nested tags', () => cborRead(Uint8Array.from([...new Uint8Array(10000).fill(0xc1), 0x00]), 0), /nested too deeply/);
ok('32 levels of nesting still decode', (() => { const b = new Uint8Array(33).fill(0x81); b[32] = 0x00; return Array.isArray(cborRead(b, 0).value); })());

// --- fountain part headers ---
const frag = new Uint8Array(10).fill(7);
const part = (seqNum, seqLen, msgLen, checksum = 1, f = frag) => cborEncodePart(seqNum, seqLen, msgLen, checksum, f);
ok('a well-formed part decodes', cborDecodePart(part(1, 3, 25)).seqLen === 3);
rejects('trailing bytes after the part', () => cborDecodePart(Uint8Array.from([...part(1, 3, 25), 0x00])), /trailing/);
rejects('sequence number 0', () => cborDecodePart(part(0, 3, 25)), /sequence number/);
rejects('part count inconsistent with message length', () => cborDecodePart(part(1, 900, 25)), /does not match/);
rejects('message over 1 MB', () => cborDecodePart(part(1, 200001, 2000001)), /message length/);
rejects('more than 1,000 parts', () => cborDecodePart(part(1, 1001, 10010)), /too many parts/);
rejects('empty fragment', () => cborDecodePart(part(1, 1, 1, 1, new Uint8Array(0))), /empty fragment|does not match/);

// --- through the UR decoder, as a scanned frame would arrive ---
const urFrame = (bytes) => 'ur:bytes/1-3/' + bytewordsEncode(bytes);
rejects('crafted frame via URDecoder: nested 10,000 deep', () => new URDecoder().receivePart(urFrame(new Uint8Array(10000).fill(0x81))), /nested too deeply/);
rejects('crafted frame via URDecoder: 4 GB fragment claim', () => new URDecoder().receivePart(urFrame(u8(0x85, 0x01, 0x03, 0x18, 0x19, 0x01, 0x5a, 0xff, 0xff, 0xff, 0xff))), /truncated/);

// --- fountain work stays bounded against high-degree mixed parts ---
if (!process.env.SKIP_FOUNTAIN) {
const seqLen = 1000, fragLen = 10, msgLen = seqLen * fragLen;
const message = Uint8Array.from({ length: msgLen }, (_, i) => i & 0xff);
const checksum = crc32(message);
const highDegree = [];
for (let seq = seqLen + 1; highDegree.length < 1500 && seq < 200000; seq++) {
  if (chooseFragments(seq, seqLen, checksum).length > 200) highDegree.push(seq);
}
const dec = new FountainDecoder();
const t0 = Date.now();
for (const seq of highDegree) {
  dec.receivePart({ seqNum: seq, seqLen, msgLen, checksum, fragment: new Uint8Array(fragLen) });
}
const ms = Date.now() - t0;
ok(`1,500 crafted high-degree parts processed in under 3 s (took ${ms} ms)`, highDegree.length === 1500 && ms < 3000);
ok('unresolved mixed parts stay bounded', dec.mixedParts.length <= 2 * seqLen + 64);
}

// --- normal sequences still decode, including with missed frames ---
const enc = new UREncoder('bytes', Uint8Array.from([0x59, 0x01, 0x2c, ...new Uint8Array(300).fill(9)]), 50);
const frames = Array.from({ length: 40 }, () => enc.nextPart());
const d2 = new URDecoder();
for (const f of frames.filter((_, i) => i % 3 !== 0)) { if (d2.isComplete()) break; d2.receivePart(f); }
ok('a normal 7-part sequence with every third frame missed still decodes', d2.isSuccess());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
