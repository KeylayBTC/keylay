#!/usr/bin/env node
// verify-wallet-sync.mjs — confirm the window.KeylayWallet block inlined in index.html
// is the same code as tools/wallet-setup.mjs, the file wallet-setup-test.mjs tests.
// See WALLET-SETUP.md: the inlined block is wallet-setup.mjs wrapped in an IIFE (a
// function that runs immediately), with its one `import` line replaced by
//   const { sha256, descriptorChecksum } = window.KeylayUR;
// and the ESM `export { ... }` replaced by a `return { ... }` naming the same functions.
// Usage:  node tools/verify-wallet-sync.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const source = readFileSync(join(root, 'tools', 'wallet-setup.mjs'), 'utf8');

const IMPORT = "import { sha256, descriptorChecksum } from './ur-native.mjs';";
const INLINE_IMPORT = 'const { sha256, descriptorChecksum } = window.KeylayUR;';
const OPEN = 'window.KeylayWallet = (function () {\n';

function fail(message) {
  console.log(`FAIL ${message}`);
  process.exit(1);
}

if (html.split(OPEN).length !== 2) fail('expected exactly one KeylayWallet block in index.html');
if (source.split(IMPORT).length !== 2) fail('expected exactly one import line in wallet-setup.mjs');

const start = html.indexOf(OPEN);
const close = html.indexOf('\n  })();', start);
const end = close === -1 ? -1 : html.lastIndexOf('\n    return {', close);
const exportAt = source.lastIndexOf('\nexport {');
if (close === -1 || end === -1 || exportAt === -1) {
  fail('could not locate the KeylayWallet block in index.html or the export in wallet-setup.mjs');
}

// Names listed in `export { ... }` and in `return { ... }`, comments removed.
const names = text => text.replace(/\/\/[^\n]*/g, '').match(/[A-Za-z_$][\w$]*/g) || [];
const exported = names(source.slice(exportAt + '\nexport {'.length, source.indexOf('}', exportAt)));
const returned = names(html.slice(end + '\n    return {'.length, html.indexOf('}', end)));
if (exported.join(',') !== returned.join(',')) {
  fail(`index.html returns { ${returned.join(', ')} } but wallet-setup.mjs exports { ${exported.join(', ')} }`);
}

const inlined = html.slice(start + OPEN.length, end).trimEnd();
const body = source.slice(0, exportAt).trimEnd().replace(IMPORT, INLINE_IMPORT);
if (inlined === body) {
  console.log('PASS index.html KeylayWallet block matches tools/wallet-setup.mjs');
  process.exit(0);
}

const a = inlined.split('\n'), b = body.split('\n');
let i = 0;
while (i < a.length && i < b.length && a[i] === b[i]) i++;
console.log(`FAIL index.html KeylayWallet block differs from tools/wallet-setup.mjs at line ${i + 1} of the block`);
console.log(`  index.html:       ${a[i] ?? '<end of block>'}`);
console.log(`  wallet-setup.mjs: ${b[i] ?? '<end of file>'}`);
process.exit(1);
