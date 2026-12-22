/**
 * wallet-setup.spec.js — "Set up a shared wallet" (issue #7), end to end
 *
 * Two browser contexts join one session. A is the first to join (the sender) and plays
 * a cosigner; B plays the builder. Keys come from the real and modeled exports in
 * tests/fixtures/wallet-setup/. TEST KEYS ONLY: never fund a wallet built from them.
 *
 * Expected values come from outside the page where possible: the descriptor from the
 * MSP assembly vector (msp-assembly-2of3.json), with its one-line multipath form's
 * checksum computed by an independent Python transcription of the BIP-380 reference
 * code; the Coldcard file from the Coldcard format written out here. The module's
 * plain-language messages are compared with tools/wallet-setup.mjs run in Node, to
 * check the page shows them unchanged.
 */

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const HANDSHAKE_TIMEOUT = 10000;
const FIX = path.join(__dirname, 'fixtures', 'wallet-setup');
const fixture = name => fs.readFileSync(path.join(FIX, name), 'utf8');

const vector = JSON.parse(fixture('msp-assembly-2of3.json'));
const [ALICE, BOB, CAROL] = vector.inputs.key_contributions.map(k => k.key);
const abandon = JSON.parse(fixture('abandon-about-keys.json'));

// The 2-of-3 from the MSP vector in the one-line multipath form (/<0;1>/*). Checksum
// from an independent Python transcription of the BIP-380 reference implementation,
// which also reproduces the vector's own template checksum (#jy43mxww).
const EXPECTED_DESCRIPTOR = vector.expect.descriptor_template.split('#')[0].replace(/\/\*\*/g, '/<0;1>/*') + '#dyk6a86r';

let walletModule;
test.beforeAll(async () => {
  walletModule = await import(pathToFileURL(path.join(__dirname, '..', 'tools', 'wallet-setup.mjs')).href);
});

async function join(page, code) {
  if (page.url() === 'about:blank') await page.goto('/');
  await page.fill('#codeInput', code);
  await page.click('#joinChannelBtn');
  await expect(page.locator('#mainApp')).toBeVisible({ timeout: 5000 });
}
const handshakeDone = page => expect.poll(() => page.evaluate(() => handshakeState), { timeout: HANDSHAKE_TIMEOUT }).toBe('ACTIVE');

async function twoPeers(browser, code) {
  const ctxA = await browser.newContext({ acceptDownloads: true });
  const ctxB = await browser.newContext({ acceptDownloads: true });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await join(a, code);
  await join(b, code);
  await handshakeDone(a);
  await handshakeDone(b);
  return { a, b, close: async () => { await ctxA.close(); await ctxB.close(); } };
}

async function openPanel(page) {
  if (!(await page.locator('#walletSetup').isVisible())) await page.click('#chooseWalletBtn');
}

async function readKey(page, text) {
  await openPanel(page);
  await page.fill('#walletInput', text);
  await page.click('#walletReadBtn');
}

async function keepKey(page, text, label) {
  await readKey(page, text);
  if (label) await page.fill('#walletKeyLabel', label);
  await page.click('#walletKeepBtn');
  await expect(page.locator('#walletKeyStatus')).toContainText('Kept in this tab');
}

// Sends one key. A key can leave only after the agreed wallet is chosen (MSP §6.6 consent);
// tests that don't care which wallet choose 2 of 3.
async function sendKey(page, text, label) {
  if (!(await page.locator('#walletPlanN').inputValue())) await setPlan(page, 2, 3);
  await readKey(page, text);
  if (label) await page.fill('#walletKeyLabel', label);
  await page.click('#walletSendKeyBtn');
  await expect(page.locator('#walletKeyStatus')).toContainText('Sent your key');
}

const listItems = page => page.locator('#walletKeyList .wallet-key');

// Sends a hand-made "Set up a shared wallet" message from `page`, naming the page's own
// session key as its sender, the way Keylay's own messages do.
const sendWalletMessage = (page, obj) => page.evaluate((o) => sendEncrypted(JSON.stringify({ ...o, from: myPublicKeyB64 }), 'qr'), obj);

// The wallet the group agreed on: "m of n" at the top of the panel.
async function setPlan(page, m, n) {
  await openPanel(page);
  await page.selectOption('#walletPlanN', n ? String(n) : '');
  await page.selectOption('#walletPlanM', m ? String(m) : '');
}

const stepState = (page) => page.locator('#walletSteps li').evaluateAll(lis => lis.map(li =>
  `${li.dataset.step}:${li.classList.contains('is-done') ? 'done' : li.classList.contains('is-current') ? 'current' : li.classList.contains('is-other') ? 'other' : 'todo'}`).join(' '));

async function downloadText(page, selector) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return { name: download.suggestedFilename(), text: fs.readFileSync(await download.path(), 'utf8') };
}

test.describe('Set up a shared wallet', () => {
  test('a cosigner sends a key from a real export and it reaches the builder', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-send-key');
    await readKey(a, fixture('nunchuk-export-xpub-multisig.txt'));
    await expect(a.locator('#walletKeyCard')).toContainText('Device e71df599 · multisig account 0');
    await expect(a.locator('#walletKeyCard')).toContainText("m/48'/0'/0'/2'");
    await a.fill('#walletKeyLabel', 'Alice');
    // No key leaves before this person has said which wallet it is for.
    await expect(a.locator('#walletSendKeyBtn')).toBeDisabled();
    await expect(a.locator('#walletSendKeyPlanHint')).toHaveText('Send my key works once you choose the wallet you agreed on, at the top.');
    await setPlan(a, 2, 3);
    await expect(a.locator('#walletSendKeyPlanHint')).toBeHidden();
    await a.click('#walletSendKeyBtn');
    await expect(a.locator('#walletKeyStatus')).toContainText('Sent your key');

    // B never chose a tab: the arriving key opens Set up a shared wallet.
    await expect(b.locator('#walletSetup')).toBeVisible();
    await expect(b.locator('#chooseWalletBtn')).toHaveAttribute('aria-pressed', 'true');
    await expect(listItems(b)).toHaveCount(1);
    await expect(listItems(b)).toContainText('Device e71df599');
    await expect(listItems(b)).toContainText('received from your cosigner');
    await expect(listItems(b)).toContainText('“Alice”');
    // Said once, in the panel; not repeated in the status line at the top.
    await expect(b.getByText(/Received a cosigner key/)).toHaveCount(1);
    await expect(b.locator('#walletListStatus')).toContainText('Received a cosigner key');
    // Taken as a key, not shown as generic received text.
    expect(await b.evaluate(() => lastReceivedData)).toBeNull();

    // The receiver sends a key back without claiming the sender role.
    expect(await b.evaluate(() => isSender)).toBe(false);
    await sendKey(b, BOB, 'Bob');
    await expect(listItems(a)).toHaveCount(1);
    await expect(listItems(a)).toContainText('received from your cosigner');
    await expect(listItems(a)).toContainText('“Bob”');
    expect(await b.evaluate(() => isSender)).toBe(false);
    await close();
  });

  test('the builder builds the 2-of-3 the MSP vector expects and sends it to the cosigner', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-build');
    await sendKey(a, ALICE, 'Alice');
    await expect(listItems(b)).toHaveCount(1);

    // Nothing can be built until the agreed wallet is chosen, and then only with all its keys.
    await expect(b.locator('#walletBuildBtn')).toBeDisabled();
    await expect(b.locator('#walletBuildHint')).toHaveText('Choose the wallet you agreed on, at the top, first.');
    await setPlan(b, 2, 3);
    await setPlan(a, 2, 3);
    await expect(b.locator('#walletBuildHint')).toHaveText('1 of 3 keys so far.');
    await keepKey(b, BOB, 'Bob (me)');
    await expect(b.locator('#walletBuildBtn')).toBeDisabled();
    await expect(b.locator('#walletBuildHint')).toHaveText('2 of 3 keys so far.');
    await keepKey(b, CAROL, 'Carol');
    await expect(listItems(b)).toHaveCount(3);
    await expect(b.locator('#walletBuildHint')).toHaveText('');
    await expect(b.locator('#walletSteps li[data-step="keys"]')).toContainText('1 received · 3 of 3 in the list');
    await expect(b.locator('#walletName')).toHaveAttribute('placeholder', 'Keylay 2of3');
    expect(await stepState(b)).toBe('own:done keys:current build:todo send:todo check:todo');
    expect(await stepState(a)).toBe('own:done keys:other build:other send:current check:todo');
    await b.click('#walletBuildBtn');

    await expect(b.locator('#walletBuilt')).toContainText('Keylay 2of3 · 2 of 3 · mainnet');
    await expect(b.locator('#walletBuiltDescriptor')).toHaveValue(EXPECTED_DESCRIPTOR);
    expect(await b.evaluate(() => walletState.built.templateDescriptor)).toBe(vector.expect.descriptor_template);
    await expect(b.locator('#walletBuilt')).toContainText('Compare the whole first receive address');
    // The two-line receive/change pair is never offered.
    await expect(b.locator('#walletBuilt')).not.toContainText('/0/*');

    const desc = await downloadText(b, '#walletBuiltDownloadDescriptor');
    expect(desc.text).toBe(EXPECTED_DESCRIPTOR + '\n');
    const cc = await downloadText(b, '#walletBuiltDownloadColdcard');
    const sorted = vector.intermediate.key_expressions_sorted.map(k => k.match(/^\[([0-9a-f]{8})\/[^\]]+\](\w+)$/));
    expect(cc.text).toBe([
      '# Multisig setup file created by Keylay (keylay.org)', '#',
      'Name: Keylay 2of3', 'Policy: 2 of 3', "Derivation: m/48'/0'/0'/2'", 'Format: P2WSH', '',
      ...sorted.map(m => `${m[1].toUpperCase()}: ${m[2]}`),
    ].join('\n') + '\n');

    // The builder is the receiver here, and sends the wallet without claiming the sender role.
    expect(await b.evaluate(() => isSender)).toBe(false);
    expect(await stepState(b)).toBe('own:done keys:done build:done send:current check:todo');
    await expect(b.locator('#walletSteps')).toContainText('sent 0 of 2');
    await b.click('#walletSendWalletBtn');
    await expect(b.locator('#walletBuiltStatus')).toContainText('Sent the finished wallet');
    await expect(b.locator('#walletSteps')).toContainText('sent 1 of 2');

    await expect(a.locator('#walletReceived')).toBeVisible();
    await expect(a.locator('#scanStatus')).not.toContainText('Received the finished wallet');
    await expect(a.locator('#walletReceivedDescriptor')).toHaveValue(EXPECTED_DESCRIPTOR);
    for (const fp of ['397a4a50', '70ecd03a', 'c8e3b3d3']) await expect(a.locator('#walletReceived')).toContainText(fp);
    await expect(a.locator('#walletReceived')).toContainText('Check that your fingerprint is in it on your own device.');
    await expect(a.locator('#walletPlanOk')).toHaveText('✓ It needs 2 of 3 signatures: the wallet you agreed on.');
    await expect(a.locator('#walletReceived .wallet-safety')).toContainText('and that it needs 2 of 3 signatures, as everyone agreed.');
    await expect(a.locator('#walletReceived')).toContainText('is in this wallet');
    // A's Keylay tells the builder what it found, automatically.
    await expect(b.locator('#walletChecks .wallet-msg')).toHaveText(['✓ Your cosigner’s Keylay accepted it: their key is in it, and 2 of 3 is the wallet they chose.']);
    await expect(b.locator('#walletChecks')).toContainText('not from their signing device');
    await expect(b.locator('#walletSteps li[data-step="send"]')).toContainText('1 confirmed');
    await expect(a.locator('#walletOwnKeyMissing')).toHaveCount(0);
    const received = await downloadText(a, '#walletReceivedDownloadColdcard');
    expect(received.text).toBe(cc.text);
    expect(await stepState(a)).toBe('own:done keys:done build:done send:done check:current');
    await close();
  });

  test('the two choices, the progress strip, and the device help work before anyone else joins', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await join(page, 'playwright-wallet-choices');

    await expect(page.locator('#walletSetup')).toBeHidden();
    await page.click('#chooseWalletBtn');
    await expect(page.locator('#walletSetup')).toBeVisible();
    await expect(page.locator('#relaySection')).toBeHidden();
    await expect(page.locator('#chooseWalletBtn')).toHaveClass(/is-active/);
    // Only one "Set up a shared wallet" control: the choice itself.
    await expect(page.getByText('Set up a shared wallet', { exact: true })).toHaveCount(1);
    await page.click('#chooseRelayBtn');
    await expect(page.locator('#walletSetup')).toBeHidden();
    await expect(page.locator('#relaySection')).toBeVisible();
    await expect(page.locator('#chooseRelayBtn')).toHaveClass(/is-active/);
    await page.click('#chooseWalletBtn');

    await page.click('#walletWhereKey > summary');
    await expect(page.locator('#walletWhereKey')).toContainText('Settings → Multisig Wallets → Export XPUB');
    await expect(page.locator('#walletWhereKey')).toContainText('Seeds → your seed → Export Xpub → Multisig → Native Segwit');

    expect(await stepState(page)).toBe('own:current keys:todo build:todo send:todo check:todo');
    await readKey(page, BOB);
    await expect(page.locator('#walletSendKeyBtn')).toBeHidden();
    await expect(page.locator('#walletKeyCard .wallet-send-hint')).toHaveText('To send this, wait until your cosigner has joined this session.');
    await page.click('#walletKeepBtn');
    expect(await stepState(page)).toBe('own:done keys:current build:todo send:todo check:todo');
    await expect(page.locator('#walletSteps li[data-step="own"]')).toContainText('kept here');
    await ctx.close();
  });

  test('an export with several keys forces a pick before anything is sent', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-pick');
    await setPlan(a, 2, 3);
    await readKey(a, vector.expect.descriptor_template);
    await expect(a.locator('#walletPickCard')).toContainText('This export holds 3 keys. Which one is yours?');
    await expect(a.locator('#walletSendKeyBtn')).toHaveCount(0);
    await a.locator('#walletPickCard button', { hasText: 'Device c8e3b3d3' }).click();
    await a.click('#walletSendKeyBtn');

    await expect(listItems(b)).toHaveCount(1);
    await expect(listItems(b)).toContainText('c8e3b3d3');
    await expect(listItems(b)).not.toContainText('397a4a50');
    await close();
  });

  test('a bare xpub forces the fingerprint step and is marked entered by hand', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-bare-xpub');
    await setPlan(a, 2, 3);
    const bare = abandon.keys["m/48'/0'/0'/2'"];
    await readKey(a, bare);
    await expect(a.locator('#walletCompleteCard')).toContainText(walletModule.readKeyExport(bare).message);
    await expect(a.locator('#walletCompleteCard')).toContainText('Export…');
    await expect(a.locator('#walletSendKeyBtn')).toHaveCount(0);

    await a.fill('#walletFingerprintInput', 'xyz');
    await a.click('#walletUseKeyBtn');
    await expect(a.locator('#walletCompleteError')).toContainText('8-character master fingerprint');

    await a.fill('#walletFingerprintInput', '73C5DA0A');
    await a.click('#walletUseKeyBtn');
    await expect(a.locator('#walletKeyCard')).toContainText('entered by hand');
    await expect(a.locator('#walletKeyCard')).toContainText("Fingerprint 73c5da0a · path m/48'/0'/0'/2'");
    await a.click('#walletSendKeyBtn');

    await expect(listItems(b)).toHaveCount(1);
    await expect(listItems(b)).toContainText('73c5da0a');
    await expect(listItems(b)).toContainText('entered by hand');
    await close();
  });

  test('a single-signature key is refused with the module message', async ({ browser }) => {
    const { a, close } = await twoPeers(browser, 'playwright-wallet-single-sig');
    const single = `[73c5da0a/84'/0'/0']${abandon.keys["m/84'/0'/0'"]}`;
    await readKey(a, single);
    const expected = walletModule.readKeyExport(single).message;
    expect(expected).toContain('single-signature');
    await expect(a.locator('#walletNoneMessage')).toHaveText(expected);
    await expect(a.locator('#walletSendKeyBtn')).toHaveCount(0);
    await expect(a.locator('#walletKeepBtn')).toHaveCount(0);
    await close();
  });

  test('leaving and rejoining keeps the list and the built wallet', async ({ browser }) => {
    const code = 'playwright-wallet-rejoin';
    const { a, b, close } = await twoPeers(browser, code);
    await sendKey(a, ALICE);
    await keepKey(b, BOB);
    await expect(listItems(b)).toHaveCount(2);
    await setPlan(b, 2, 2);
    await b.click('#walletBuildBtn');
    await expect(b.locator('#walletBuilt')).toContainText('2 of 2');

    // The relay allows a burst of 5 messages per connection, then 1 a second, and closes
    // a connection that goes over. A answers B's rejoin with new hellos, so give A's
    // allowance time to refill first, as it would between real people.
    await b.waitForTimeout(3000);
    await b.click('#leaveChannelBtn');
    await expect(b.locator('#channelSetup')).toBeVisible();
    await join(b, code);
    await handshakeDone(b);

    await expect(listItems(b)).toHaveCount(2);
    await expect(b.locator('#walletBuilt')).toContainText('2 of 2');
    await expect(b.locator('#walletPlanM')).toHaveValue('2');
    await expect(b.locator('#walletPlanN')).toHaveValue('2');
    await close();
  });

  test('JSON sent with the generic relay is shown as text, not taken as a key', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-generic-json');
    await sendKey(a, ALICE);
    await expect(listItems(b)).toHaveCount(1);

    // The relay allows a burst of 5 messages, then 1 a second; pace the sends.
    await a.waitForTimeout(1500);
    // A real Coldcard export sent with Upload File is relayed as is, never added as a key.
    const ccxp = fixture('coldcard-ccxp-export-modeled.json').trim();
    await a.setInputFiles('#fileUploadInput', { name: 'ccxp-73C5DA0A.json', mimeType: 'application/json', buffer: Buffer.from(ccxp) });
    await expect.poll(() => b.evaluate(() => lastReceivedData)).toBe(ccxp);
    await expect(listItems(b)).toHaveCount(1);

    // A message that claims to be a key but has an extra field fails the exact match.
    const nearMiss = JSON.stringify({ keylay: 'key', v: 1, key: BOB, extra: 'x' });
    await a.waitForTimeout(1500);
    await a.setInputFiles('#fileUploadInput', { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from(nearMiss) });
    await expect.poll(() => b.evaluate(() => lastReceivedData)).toBe(nearMiss);
    await expect(b.locator('#scanStatus')).toContainText("failed Keylay's checks");
    await expect(listItems(b)).toHaveCount(1);
    await close();
  });

  test('a hostile label is shown as text, cleaned and shortened', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-hostile-label');
    const hostile = '<img src=x onerror=window.__pwned=1>\u202Egpj.exe' + 'x'.repeat(100);
    await sendWalletMessage(a, { keylay: 'key', v: 1, key: ALICE, label: hostile });

    await expect(listItems(b)).toHaveCount(1);
    const shown = await b.locator('#walletKeyList .wallet-label').textContent();
    const cleaned = hostile.replace('\u202E', '').slice(0, 40);
    expect(shown).toBe(`“${cleaned}”`);
    expect(shown).not.toContain('\u202E');
    await expect(b.locator('#walletKeyList img')).toHaveCount(0);
    expect(await b.evaluate(() => window.__pwned)).toBeUndefined();
    await close();
  });

  test('a finished wallet that needs other numbers than the agreed one is refused, and the builder can build only the agreed one', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-plan');
    await setPlan(a, 2, 3);   // the cosigner agreed on 2 of 3

    // A builder, dishonest or mistaken, builds 1 of 3 from the right three keys. It is a
    // valid wallet: the cosigner's fingerprint is in it and every device would show the same
    // addresses. Only the agreed numbers catch it.
    const wire = (keys, m) => b.evaluate(([keys, m]) => {
      const w = KeylayWallet.buildWallet({ keys: keys.map(t => KeylayWallet.readKeyExport(t).key), threshold: m });
      return { keylay: 'wallet', v: 1, descriptor: w.descriptor, policy: w.policy, name: w.name };
    }, [keys, m]);
    await sendWalletMessage(b, await wire([ALICE, BOB, CAROL], 1));
    await expect(a.locator('#walletPlanMismatch')).toHaveText('This wallet needs 1 of 3 signatures. You agreed on 2 of 3. Don’t use it. Ask the builder why, and agree again before anyone builds.');
    await expect(a.locator('#walletReceivedDescriptor')).toHaveCount(0);
    // A's refusal goes back to B, which never built that wallet, so B sets it aside.
    await expect(b.locator('#walletListStatus')).toContainText('A confirmation arrived for a wallet that isn’t the one built in this tab now; it was set aside.');
    await expect(a.locator('#walletReceived button')).toHaveText(['Close']);
    expect(await stepState(a)).toContain('send:todo');

    // With no agreed wallet chosen, the same wallet is shown, with a prompt to check it by hand.
    await a.selectOption('#walletPlanN', '');
    await expect(a.locator('#walletPlanUnset')).toContainText('make sure 1 of 3 is what everyone agreed');
    await expect(a.locator('#walletReceivedDescriptor')).toBeVisible();
    // Choosing it again refuses it again.
    await setPlan(a, 2, 3);
    await expect(a.locator('#walletPlanMismatch')).toBeVisible();

    // The honest 2 of 3 is accepted.
    await b.waitForTimeout(1500);
    await sendWalletMessage(b, await wire([ALICE, BOB, CAROL], 2));
    await expect(a.locator('#walletPlanOk')).toBeVisible();
    await expect(a.locator('#walletReceivedDescriptor')).toHaveValue(EXPECTED_DESCRIPTOR);

    // The builder's side: more keys than agreed, Build stays off.
    await setPlan(b, 2, 2);
    await keepKey(b, BOB);
    await keepKey(b, CAROL);
    await keepKey(b, ALICE);
    await expect(b.locator('#walletBuildBtn')).toBeDisabled();
    await expect(b.locator('#walletBuildHint')).toHaveText('The list has 3 keys, but the wallet you agreed on has 2. Remove 1.');
    await setPlan(b, 2, 3);
    await b.click('#walletBuildBtn');
    await expect(b.locator('#walletBuilt')).toContainText('2 of 3');
    // Changing the agreed wallet afterwards throws the built one away.
    await b.selectOption('#walletPlanM', '3');
    await expect(b.locator('#walletBuilt')).toBeHidden();
    await expect(b.locator('#walletName')).toHaveAttribute('placeholder', 'Keylay 3of3');

    // The builder agreed on 2 of 2 and A on 2 of 3: B builds and sends, A refuses, and B is told why.
    await setPlan(b, 2, 2);
    await b.locator('#walletKeyList .wallet-key', { hasText: '70ecd03a' }).getByRole('button', { name: 'Remove' }).click();
    await b.click('#walletBuildBtn');
    await b.waitForTimeout(1500);
    await b.click('#walletSendWalletBtn');
    await expect(a.locator('#walletPlanMismatch')).toContainText('This wallet needs 2 of 2 signatures. You agreed on 2 of 3.');
    await expect(b.locator('#walletChecks .wallet-msg')).toHaveText(['✗ Your cosigner’s Keylay refused it: its numbers differ from the wallet they chose as agreed.']);
    await expect(b.locator('#walletSteps li[data-step="send"]')).toContainText('sent 1 of 1 · 1 refused');
    await close();
  });

  test('everyone builds: two people who built their own wallets compare them, and a difference is named', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-everyone-builds');
    // A 2 of 3 where everyone builds. In real use each pair meets in its own session; here A
    // and B swap their own keys, and each keeps Carol's as if from their session with her.
    await setPlan(a, 2, 3);
    await setPlan(b, 2, 3);
    await readKey(a, ALICE);
    await a.click('#walletKeepBtn');
    await a.click('#walletSendKeyBtn');
    await expect(listItems(b)).toHaveCount(1);
    await b.waitForTimeout(1500);
    await readKey(b, BOB);
    await b.click('#walletKeepBtn');
    await b.click('#walletSendKeyBtn');
    await expect(listItems(a)).toHaveCount(2);
    await keepKey(a, CAROL);
    await keepKey(b, CAROL);
    await a.click('#walletBuildBtn');
    await b.click('#walletBuildBtn');
    await expect(a.locator('#walletBuilt')).toContainText('2 of 3');
    await expect(b.locator('#walletBuilt')).toContainText('If everyone is building their own, sending is optional');

    // B sends theirs; A compares instead of importing.
    await b.waitForTimeout(1500);
    await b.click('#walletSendWalletBtn');
    await expect(a.locator('#walletCompareSame')).toHaveText('✓ Same wallet as the one you built: 2 of 3, the same 3 keys.');
    await expect(a.locator('#walletReceived')).toContainText('compares the whole first receive address');
    await expect(a.locator('#walletReceivedDescriptor')).toHaveCount(0);
    await expect(a.locator('#walletSteps li[data-step="send"]')).toContainText('a cosigner’s build matched');
    expect(await stepState(a)).toBe('own:done keys:done build:done send:done check:current');
    await expect(b.locator('#walletChecks .wallet-msg')).toHaveText(['✓ Your cosigner’s Keylay built the same wallet.']);

    // B's copy with another third key in place of Carol's: A is told which key differs.
    await b.locator('#walletKeyList .wallet-key', { hasText: '70ecd03a' }).getByRole('button', { name: 'Remove' }).click();
    const KRUX = fixture('krux-xpub-multisig-modeled.txt').trim();
    await keepKey(b, KRUX, 'Dave');
    await b.click('#walletBuildBtn');
    await b.waitForTimeout(1500);
    await b.click('#walletSendWalletBtn');
    await expect(a.locator('#walletCompareDifferent')).toHaveText('✗ Different from the wallet you built. Don’t fund either until you find out why.');
    await expect(a.locator('#walletCompareLines li')).toHaveText([
      'Only in yours: Device 70ecd03a · multisig account 0.',
      'Only in theirs: Device 73c5da0a · multisig account 0.',
    ]);
    // B hears back about its new build only.
    await expect(b.locator('#walletChecks .wallet-msg')).toHaveText([/^✗ Your cosigner built a different wallet\./]);
    await close();
  });

  test('a known key with a forged chain code is refused, as a key and inside a finished wallet', async ({ browser }) => {
    test.setTimeout(45000);   // several messages, paced for the relay's rate limit
    // The test key's real public key with a forged chain code (forged-chain-code-2of3.json):
    // its fingerprint and public key match, so only the chain code shows the change.
    const F = JSON.parse(fixture('forged-chain-code-2of3.json'));
    const GENUINE = `[73c5da0a/48'/0'/0'/2']${F.genuine_xpub}`;
    const FORGED_KEY = `[73c5da0a/48'/0'/0'/2']${F.forged_xpub}`;
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-forged-chain-code');

    // A sends its own (genuine) key to B.
    await sendKey(a, GENUINE, 'Aa');
    await expect(listItems(b)).toHaveCount(1);

    // B, acting as a dishonest builder, sends A a valid 2 of 3 in which A's key keeps its
    // public key but carries the forged chain code. A's tab refuses it and names A's key.
    await b.waitForTimeout(1500);
    const forgedWallet = { keylay: 'wallet', v: 1, descriptor: F.descriptor_forged, policy: '2 of 3', name: 'Keylay forged' };
    await sendWalletMessage(b, forgedWallet);
    await expect(a.locator('#walletAlteredKey')).toContainText('This wallet contains your key (device 73c5da0a) with the right public key but a different chain code');
    await expect(a.locator('#walletReceivedDescriptor')).toHaveCount(0);
    await expect(a.locator('#walletReceived button')).toHaveText(['Close']);
    expect(await stepState(a)).not.toContain('send:done');
    // The genuine wallet is accepted, and A's key is reported as in it.
    await b.waitForTimeout(1500);
    const genuineWallet = { keylay: 'wallet', v: 1, descriptor: F.descriptor_genuine, policy: '2 of 3', name: 'Keylay genuine' };
    await sendWalletMessage(b, genuineWallet);
    await expect(a.locator('#walletReceivedDescriptor')).toHaveValue(F.descriptor_genuine);
    await expect(a.locator('#walletReceived')).toContainText('The key you sent or kept in this tab (73c5da0a) is in this wallet.');

    // The same check guards keys B received from their owner: the forged wallet is refused there too.
    await a.waitForTimeout(1500);
    await sendWalletMessage(a, forgedWallet);
    await expect(b.locator('#walletAlteredKey')).toContainText('the key “Aa” you received from its owner (device 73c5da0a)');

    // A forged copy arriving as a key is refused, and so is keeping one.
    await a.waitForTimeout(1500);
    await sendKey(a, FORGED_KEY, 'Aa again');
    await expect(b.locator('#walletListStatus')).toContainText('Refused a key from your cosigner: your list already has its public key (device 73c5da0a), and one of the two copies was altered');
    await expect(listItems(b)).toHaveCount(1);
    await readKey(b, FORGED_KEY);
    await expect(b.locator('#walletKeyAltered')).toContainText('Your list already has this public key (device 73c5da0a) with a different chain code');
    await b.click('#walletKeepBtn');
    await expect(b.locator('#walletKeyStatus')).toContainText('Not kept: the list already has this public key (device 73c5da0a)');
    await close();
  });

  test('a message the relay bounces back to its sender is refused, so it can\'t pose as the other person', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-bounce');
    // Record what B sends, so the test can play the relay and send it back to B.
    await b.evaluate(() => { const send = ws.send.bind(ws); window.__sent = []; ws.send = (d) => { window.__sent.push(d); return send(d); }; });
    await setPlan(a, 2, 2);
    await setPlan(b, 2, 2);
    await sendKey(b, BOB, 'Bob');
    await expect(listItems(a)).toHaveCount(1);
    await keepKey(a, ALICE);
    await keepKey(b, BOB);
    await keepKey(b, ALICE);
    await a.click('#walletBuildBtn');
    await b.click('#walletBuildBtn');
    await b.waitForTimeout(1500);
    await b.click('#walletSendWalletBtn');
    await expect(a.locator('#walletCompareSame')).toBeVisible();
    await expect(b.locator('#walletChecks .wallet-msg')).toHaveText(['✓ Your cosigner’s Keylay built the same wallet.']);

    // The relay sends B's own finished wallet back to B. It decrypts, because one key covers
    // both directions; without the sender check B would show "Same wallet as the one you built".
    await b.evaluate(() => processDataMessage(JSON.parse(window.__sent.filter(d => JSON.parse(d).type === 'data').at(-1))));
    await expect(b.locator('#scanStatus')).toBeVisible();
    await expect(b.locator('#scanStatus')).toContainText('The relay sent one of this browser’s own messages back to it');
    await expect(b.locator('#walletCompareSame')).toHaveCount(0);
    await expect(b.locator('#walletReceived')).toBeHidden();
    await close();
  });

  test('pasting a key export reads it at once', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await join(page, 'playwright-wallet-paste');
    await openPanel(page);
    await expect(page.locator('#walletReadBtn')).toHaveText('Read pasted text');
    await page.fill('#walletInput', ALICE);
    await expect(page.locator('#walletKeyCard')).toHaveCount(0);
    await page.dispatchEvent('#walletInput', 'paste');
    await expect(page.locator('#walletKeyCard')).toContainText('397a4a50');
    await ctx.close();
  });

  test('a wallet message that fails the consistency check is refused', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-bad-wallet');
    // Right descriptor, wrong policy: the rebuilt wallet would say "2 of 3".
    const forged = await a.evaluate((o) => JSON.stringify({ ...o, from: myPublicKeyB64 }),
      { keylay: 'wallet', v: 1, descriptor: EXPECTED_DESCRIPTOR, policy: '1 of 3', name: 'Keylay 2of3' });
    await a.evaluate((m) => sendEncrypted(m, 'qr'), forged);
    await expect.poll(() => b.evaluate(() => lastReceivedData)).toBe(forged);
    await expect(b.locator('#scanStatus')).toContainText("failed Keylay's checks");
    await expect(b.locator('#walletReceived')).toBeHidden();

    // The same wallet with a consistent policy is accepted.
    await sendWalletMessage(a, { keylay: 'wallet', v: 1, descriptor: EXPECTED_DESCRIPTOR, policy: '2 of 3', name: 'Keylay 2of3' });
    await expect(b.locator('#walletReceivedDescriptor')).toHaveValue(EXPECTED_DESCRIPTOR);
    await close();
  });

  test('build errors come from the module unchanged', async ({ browser }) => {
    const { b, close } = await twoPeers(browser, 'playwright-wallet-build-errors');
    await setPlan(b, 2, 2);
    await expect(b.locator('#walletBuildBtn')).toBeDisabled();
    await expect(b.locator('#walletBuildHint')).toHaveText('0 of 2 keys so far.');

    await keepKey(b, BOB);
    await readKey(b, BOB);
    await expect(b.locator('#walletKeepBtn')).toBeDisabled();       // already in the list

    const testnet = `[73c5da0a/48'/1'/0'/2']${abandon.keys["m/48'/1'/0'/2' (testnet)"]}`;
    await keepKey(b, testnet);
    await b.click('#walletBuildBtn');
    await expect(b.locator('#walletBuildError')).toHaveText('Some keys are mainnet and some are testnet. All keys must be on the same network.');
    await expect(b.locator('#walletBuilt')).toBeHidden();
    await close();
  });

  test('saved keys load back after Start over', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-save-load');
    await sendKey(a, ALICE, 'Alice');
    await keepKey(b, BOB, 'Bob');
    await expect(listItems(b)).toHaveCount(2);
    await setPlan(b, 2, 3);
    const saved = await downloadText(b, '#walletSaveBtn');
    expect(saved.name).toMatch(/^keylay-wallet-keys-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(saved.text).keys.map(k => k.key)).toEqual([ALICE, BOB]);
    expect([JSON.parse(saved.text).threshold, JSON.parse(saved.text).total]).toEqual([2, 3]);

    b.once('dialog', d => d.accept());
    await b.click('#walletStartOverBtn');
    await expect(listItems(b)).toHaveCount(0);
    await expect(b.locator('#walletPlanN')).toHaveValue('');

    await b.setInputFiles('#walletLoadInput', { name: saved.name, mimeType: 'application/json', buffer: Buffer.from(saved.text) });
    await expect(listItems(b)).toHaveCount(2);
    await expect(listItems(b).first()).toContainText('“Alice”');
    await expect(listItems(b).first()).toContainText('received from your cosigner · loaded from a saved file');
    await expect(b.locator('#walletPlanN')).toHaveValue('3');
    await expect(b.locator('#walletPlanM')).toHaveValue('2');
    await close();
  });

  test('Passport, Jade, Keystone, and Krux key exports (modeled from their firmware source) read as one multisig key', async ({ browser }) => {
    // Test keys only: the public test mnemonic's 48'/0'/0'/2' key, laid out as each device's
    // firmware writes it (see tests/fixtures/wallet-setup/README.md).
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await join(page, 'playwright-wallet-devices');
    await openPanel(page);
    await page.click('#walletWhereKey > summary');
    for (const name of ['Passport Core', 'Jade', 'Keystone 3 Pro', 'Krux', 'Trezor, Ledger, BitBox02']) {
      await expect(page.locator('#walletWhereKey')).toContainText(name);
    }
    const EXPECT = "[73c5da0a/48'/0'/0'/2']xpub6DkFAXWQ2dHxq2vatrt9qyA3bXYU4ToWQwCHbf5XB2mSTexcHZCeKS1VZYcPoBd5X8yVcbXFHJR9R8UCVpt82VX1VhR28mCyxUFL4r6KFrf";
    const scan = async (frames) => {
      await page.evaluate(() => { scanTarget = 'wallet'; });
      for (const f of frames) {
        const keepGoing = await page.evaluate((f) => handleAnimatedQRScan(f), f);
        if (!keepGoing) break;
      }
      await expect(page.locator('#walletKeyCard')).toContainText('Device 73c5da0a · multisig account 0');
      expect(await page.evaluate(() => walletState.pending && walletState.pending.key && walletState.pending.key.expression)).toBe(EXPECT);
      expect(await page.evaluate(() => scanTarget)).toBe('relay');
      await page.click('#walletKeyCard button:has-text("Clear")');
    };
    const urFrames = (type, cborHex, textBody, frag) => page.evaluate(([type, cborHex, textBody, frag]) => {
      const cbor = textBody != null ? KeylayUR.cborBytes(new TextEncoder().encode(textBody)) : KeylayUR.hexToBytes(cborHex);
      const enc = new KeylayUR.UREncoder(type, cbor, frag, 0);
      // Extra mixed frames, as a device keeps cycling: with a frame missed, the fountain
      // decoder can need a few more than the fragment count.
      return Array.from({ length: enc.fragmentsLength + 8 }, () => enc.nextPart());
    }, [type, cborHex, textBody, frag]);

    // Passport Core: the multisig JSON inside ur:bytes, animated.
    const passport = await urFrames('bytes', null, fixture('passport-multisig-export-modeled.json'), 60);
    expect(passport[0]).toMatch(/^ur:bytes\/1-/);
    await scan(passport);
    // Jade: ur:crypto-account, one frame.
    const jade = await urFrames('crypto-account', fixture('jade-export-xpub-multisig-modeled.cbor.hex').trim(), null, 400);
    expect(jade[0]).toMatch(/^ur:crypto-account\/[a-z]+$/);
    await scan(jade.slice(0, 1));
    // Keystone: ur:crypto-account with use-info, animated, first frame missed.
    const keystone = await urFrames('crypto-account', fixture('keystone-export-xpub-multisig-modeled.cbor.hex').trim(), null, 40);
    expect(keystone.length).toBeGreaterThan(3);
    await scan(keystone.slice(1));
    // Krux: plain text QR.
    await scan([fixture('krux-xpub-multisig-modeled.txt').trim()]);

    // Keystone's microSD file, uploaded.
    await page.setInputFiles('#walletFileInput', { name: '73C5DA0A_P2WSH.json', mimeType: 'application/json', buffer: Buffer.from(fixture('keystone-export-xpub-multisig-sd-modeled.json')) });
    await expect(page.locator('#walletKeyCard')).toContainText('Device 73c5da0a · multisig account 0');
    await ctx.close();
  });

  test('Scan a QR reads a key export without relaying it, animated UR included', async ({ browser }) => {
    const { a, b, close } = await twoPeers(browser, 'playwright-wallet-scan');
    await openPanel(a);
    // A static QR, as the camera loop hands it over.
    await a.evaluate((t) => { scanTarget = 'wallet'; return handleRegularQRScan(t); }, fixture('seedsigner-export-xpub-static.txt').trim());
    await expect(a.locator('#walletKeyCard')).toContainText('Device 73899086 · multisig account 0');

    // An animated UR: SeedSigner's decoded export, re-encoded here as UR frames.
    await a.click('#walletKeyCard button:has-text("Clear")');
    const frames = await a.evaluate((text) => {
      const enc = new KeylayUR.UREncoder('output-descriptor', KeylayUR.cborText(text), 60, 0);
      return Array.from({ length: enc.fragmentsLength + 2 }, () => enc.nextPart());
    }, fixture('seedsigner-export-xpub-animated-decoded.txt').trim());
    expect(frames.length).toBeGreaterThan(3);
    await a.evaluate(() => { scanTarget = 'wallet'; });
    for (const f of frames.slice(1)) {                  // first frame missed
      const keepGoing = await a.evaluate((f) => handleAnimatedQRScan(f), f);
      if (!keepGoing) break;
    }
    await expect(a.locator('#walletKeyCard')).toContainText('Device 73899086 · multisig account 0');
    expect(await a.evaluate(() => scanTarget)).toBe('relay');
    // Nothing was relayed to the peer.
    await b.waitForTimeout(300);
    expect(await b.evaluate(() => lastReceivedData)).toBeNull();
    await expect(listItems(b)).toHaveCount(0);
    await close();
  });
});
