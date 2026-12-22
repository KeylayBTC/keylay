/**
 * session.spec.js — two-peer session and handshake tests
 *
 * Opens two separate browser contexts (Sender and Receiver) against the local
 * relay. Both join the same channel code. Tests verify that:
 *   - roles are assigned (first joiner = Sender, second = Receiver)
 *   - the X25519 handshake completes (ACTIVE state → Start Scan enabled)
 *   - a static QR payload round-trips from Sender to Receiver
 */

const { test, expect, chromium } = require('@playwright/test');

const TEST_CODE = 'playwright-test-session-001';
const HANDSHAKE_TIMEOUT = 10000;  // ms to wait for ACTIVE state

// Helper: join a channel and wait for the handshake to complete.
// Returns the page with mainApp visible and (for senders) Start Scan enabled.
async function joinAndWait(page, code) {
  await page.goto('/');
  await page.fill('#codeInput', code);
  await page.click('#joinChannelBtn');

  // Wait for mainApp to appear
  await expect(page.locator('#mainApp')).toBeVisible({ timeout: 5000 });

  // Wait until the handshake status clears — scanStatus either disappears or
  // stops saying "Waiting for peer handshake"
  await expect(page.locator('#scanStatus')).not.toContainText(
    'Waiting for peer handshake',
    { timeout: HANDSHAKE_TIMEOUT }
  );
}

test.describe('Two-peer session', () => {
  test('after joining, two choices; the relay shows Start Scan and no role badge', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto('/');
    await page.fill('#codeInput', TEST_CODE + '-role');
    await page.click('#joinChannelBtn');

    await expect(page.locator('#mainApp')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#chooseWalletBtn')).toBeVisible();
    await expect(page.locator('#chooseRelayBtn')).toBeVisible();
    await expect(page.locator('#relaySection')).toBeHidden();
    await expect(page.locator('#walletSetup')).toBeHidden();
    await page.click('#chooseRelayBtn');
    await expect(page.locator('#startScanBtn')).toBeVisible({ timeout: 3000 });
    await expect(page.locator('#walletSetup')).toBeHidden();
    await expect(page.locator('#roleStatus')).toBeHidden();
    await page.click('#chooseWalletBtn');
    await expect(page.locator('#walletSetup')).toBeVisible();
    await expect(page.locator('#relaySection')).toBeHidden();

    await ctx.close();
  });

  test('connects to the local relay, not the hosted fallback', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto('/');
    await page.fill('#codeInput', TEST_CODE + '-local');
    await page.click('#joinChannelBtn');

    // dev-server.js runs the relay on 127.0.0.1:15395. If the CSP blocks it, the app
    // falls back to wss://app.keylay.org and shows the amber warning instead.
    await expect(page.locator('#connectionStatus')).toContainText('Local Server', { timeout: 5000 });
    // Named by address, not "localhost": Chrome and Edge try "localhost" as IPv6 ::1 first,
    // where the relay (listening on 127.0.0.1) is absent and another program may answer.
    expect(new URL(await page.evaluate(() => WS_LOCAL_URL)).hostname).toBe('127.0.0.1');

    await ctx.close();
  });

  test('another program on the IPv6 loopback at the relay\'s port doesn\'t divert the page', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto('/');
    const port = Number(new URL(await page.evaluate(() => WS_LOCAL_URL)).port);
    // A stand-in for the phpMyAdmin found on [::1]:8080 in December 2026.
    const decoy = require('http').createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>not Keylay</title>'); });
    const listening = await new Promise((resolve) => { decoy.once('error', () => resolve(false)); decoy.listen(port, '::1', () => resolve(true)); });
    if (!listening) { await ctx.close(); test.skip(true, 'this machine has no IPv6 loopback'); }
    try {
      await page.fill('#codeInput', TEST_CODE + '-decoy');
      await page.click('#joinChannelBtn');
      await expect(page.locator('#connectionStatus')).toContainText('Local Server', { timeout: 8000 });
    } finally {
      decoy.close();
      await ctx.close();
    }
  });

  test('both people get Start Scan and Upload File, with no Claim Sender Role', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    const code = TEST_CODE + '-roles';

    // First joiner → Sender
    await page1.goto('/');
    await page1.fill('#codeInput', code);
    await page1.click('#joinChannelBtn');
    await expect(page1.locator('#mainApp')).toBeVisible({ timeout: 5000 });

    // Second joiner → Receiver
    await page2.goto('/');
    await page2.fill('#codeInput', code);
    await page2.click('#joinChannelBtn');
    await expect(page2.locator('#mainApp')).toBeVisible({ timeout: 5000 });

    // The second person (the relay's "receiver") has the same controls as the first.
    for (const page of [page1, page2]) {
      await page.click('#chooseRelayBtn');
      await expect(page.locator('#startScanBtn')).toBeVisible({ timeout: 5000 });
      await expect(page.locator('#senderFileControls')).toBeVisible();
      await expect(page.locator('#claimSenderBtn')).toBeHidden();
      await expect(page.locator('#roleStatus')).toBeHidden();
    }

    await ctx1.close();
    await ctx2.close();
  });

  test('handshake completes and Start Scan becomes enabled', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    const code = TEST_CODE + '-handshake';

    // Both join — order matters: page1 first to claim Sender role
    await page1.goto('/');
    await page1.fill('#codeInput', code);
    await page1.click('#joinChannelBtn');
    await expect(page1.locator('#mainApp')).toBeVisible({ timeout: 5000 });

    await page2.goto('/');
    await page2.fill('#codeInput', code);
    await page2.click('#joinChannelBtn');
    await expect(page2.locator('#mainApp')).toBeVisible({ timeout: 5000 });

    // After handshake: Start Scan should be enabled
    await page1.click('#chooseRelayBtn');
    await expect(page1.locator('#startScanBtn')).toBeEnabled({ timeout: HANDSHAKE_TIMEOUT });

    // Scan status on Receiver should not show the waiting message
    await expect(page2.locator('#scanStatus')).not.toContainText(
      'Waiting for peer handshake',
      { timeout: HANDSHAKE_TIMEOUT }
    );

    await ctx1.close();
    await ctx2.close();
  });

  test('Start Scan looks unavailable, and says why, until the other person joins', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    const code = TEST_CODE + '-scan-waiting';
    const look = (page) => page.locator('#startScanBtn').evaluate((b) => {
      const s = getComputedStyle(b);
      return { opacity: Number(s.opacity), cursor: s.cursor };
    });

    await page1.goto('/');
    await page1.fill('#codeInput', code);
    await page1.click('#joinChannelBtn');
    await expect(page1.locator('#chooseRelayBtn')).toBeVisible({ timeout: 5000 });
    await page1.click('#chooseRelayBtn');
    await expect(page1.locator('#startScanBtn')).toBeVisible({ timeout: 5000 });
    await expect(page1.locator('#startScanBtn')).toBeDisabled();
    await expect(page1.locator('#scanStatus')).toContainText('Sending and Start Scan work once they are here');
    const waiting = await look(page1);
    expect(waiting.opacity).toBeLessThan(0.6);
    expect(waiting.cursor).toBe('not-allowed');

    await page2.goto('/');
    await page2.fill('#codeInput', code);
    await page2.click('#joinChannelBtn');
    await expect(page1.locator('#startScanBtn')).toBeEnabled({ timeout: HANDSHAKE_TIMEOUT });
    await expect(page1.locator('#scanStatus')).not.toContainText('Start Scan work once');
    const ready = await look(page1);
    expect(ready.opacity).toBe(1);
    expect(ready.cursor).toBe('pointer');

    await ctx1.close();
    await ctx2.close();
  });

  test('either person sends with Upload File, and received data stays when the other person leaves', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    const code = TEST_CODE + '-two-way';
    for (const page of [page1, page2]) {
      await page.goto('/');
      await page.fill('#codeInput', code);
      await page.click('#joinChannelBtn');
      await expect(page.locator('#mainApp')).toBeVisible({ timeout: 5000 });
    }
    for (const page of [page1, page2]) {
      await expect.poll(() => page.evaluate(() => handshakeState), { timeout: HANDSHAKE_TIMEOUT }).toBe('ACTIVE');
    }

    // The second person sends to the first. The first hasn't chosen a tab; the
    // arriving data opens "Sign or send something else" by itself.
    const fromSecond = 'note from the second person';
    await page2.click('#chooseRelayBtn');
    await page2.setInputFiles('#fileUploadInput', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from(fromSecond) });
    await expect.poll(() => page1.evaluate(() => lastReceivedData)).toBe(fromSecond);
    await expect(page1.locator('#relaySection')).toBeVisible();
    await expect(page1.locator('#receiverControls')).toBeVisible();

    // And the first sends back.
    const fromFirst = 'note from the first person';
    await page1.setInputFiles('#fileUploadInput', { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from(fromFirst) });
    await expect.poll(() => page2.evaluate(() => lastReceivedData)).toBe(fromFirst);

    // The first person (the relay's "sender") leaves. The relay hands the second person
    // the sender role; that used to wipe what the second person was looking at.
    expect(await page2.evaluate(() => isSender)).toBe(false);
    await page1.click('#leaveChannelBtn');
    await expect.poll(() => page2.evaluate(() => isSender), { timeout: 5000 }).toBe(true);
    await expect(page2.locator('#scanStatus')).toContainText('Waiting for the other person', { timeout: 5000 });
    expect(await page2.evaluate(() => lastReceivedData)).toBe(fromFirst);
    await expect(page2.locator('#receiverControls')).toBeVisible();

    await ctx1.close();
    await ctx2.close();
  });

  test('pasted text is sent with its own button: a receive address arrives labeled, and the box empties', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    const code = TEST_CODE + '-paste';
    const ADDRESS = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

    // Alone, the button stays off: there is no one to send to.
    await page1.goto('/');
    await page1.fill('#codeInput', code);
    await page1.click('#joinChannelBtn');
    await expect(page1.locator('#mainApp')).toBeVisible({ timeout: 5000 });
    await page1.click('#chooseRelayBtn');
    await expect(page1.locator('#pasteSendBtn')).toBeDisabled();
    await page1.fill('#pasteInput', ADDRESS);
    await expect(page1.locator('#pasteSendBtn')).toBeDisabled();
    await expect(page1.locator('#pasteSendBtn')).toHaveAttribute('title', 'Sending works once the other person joins.');

    await page2.goto('/');
    await page2.fill('#codeInput', code);
    await page2.click('#joinChannelBtn');
    for (const page of [page1, page2]) {
      await expect.poll(() => page.evaluate(() => handshakeState), { timeout: HANDSHAKE_TIMEOUT }).toBe('ACTIVE');
    }
    await expect(page1.locator('#pasteSendBtn')).toBeEnabled();
    // Pasting alone sends nothing; the button does.
    await page1.dispatchEvent('#pasteInput', 'paste');
    await page1.waitForTimeout(500);
    expect(await page2.evaluate(() => lastReceivedData)).toBeNull();
    await page1.click('#pasteSendBtn');
    await expect.poll(() => page2.evaluate(() => lastReceivedData)).toBe(ADDRESS);
    await expect(page2.locator('#relaySection')).toBeVisible();
    await expect(page2.locator('#receivedDataType')).toContainText('Bitcoin Address');
    await expect(page2.locator('#qrText')).toHaveText(ADDRESS);
    await expect(page1.locator('#pasteInput')).toHaveValue('');
    await expect(page1.locator('#pasteSendBtn')).toBeDisabled();
    await expect(page1.locator('#scanStatus')).toContainText('Sent (encrypted): Bitcoin Address, from the pasted text.');
    await expect(page1.locator('#scanStatus')).not.toContainText(ADDRESS);

    // The other way: a base64 PSBT pasted from Sparrow.
    const PSBT_B64 = 'cHNidP8BAHECAAAAAQ' + 'A'.repeat(40);
    await page2.waitForTimeout(1500);
    await page2.fill('#pasteInput', PSBT_B64);
    await page2.click('#pasteSendBtn');
    await expect.poll(() => page1.evaluate(() => lastReceivedData)).toBe(PSBT_B64);
    await expect(page1.locator('#receivedDataType')).toContainText('PSBT (base64)');

    // Leaving clears the box.
    await page1.fill('#pasteInput', ADDRESS);
    await page1.click('#leaveChannelBtn');
    await expect(page1.locator('#pasteInput')).toHaveValue('');

    await ctx1.close();
    await ctx2.close();
  });

  test('private keys and SeedQRs are never sent, pasted, uploaded, or scanned', async ({ browser }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    const code = TEST_CODE + '-secrets';
    for (const page of [page1, page2]) {
      await page.goto('/');
      await page.fill('#codeInput', code);
      await page.click('#joinChannelBtn');
      await expect(page.locator('#mainApp')).toBeVisible({ timeout: 5000 });
    }
    for (const page of [page1, page2]) {
      await expect.poll(() => page.evaluate(() => handshakeState), { timeout: HANDSHAKE_TIMEOUT }).toBe('ACTIVE');
    }
    await page1.click('#chooseRelayBtn');
    // Shaped like an extended private key (the checksum doesn't matter here), with origin info.
    const XPRV = "[73c5da0a/48'/0'/0'/2']xprv9s21ZrQH143K" + '3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LGF5BpSqC7KHKq6v2WxTEP1Byx5RKwW5R';
    const SEEDQR = '1924'.repeat(12);   // 48 digits: the standard SeedQR form of 12 words

    await page1.fill('#pasteInput', XPRV);
    await page1.click('#pasteSendBtn');
    await expect(page1.locator('#scanStatus')).toContainText('Not sent: it contains a private key');
    await expect(page1.locator('#pasteInput')).toHaveValue('');

    await page1.setInputFiles('#fileUploadInput', { name: 'seed.txt', mimeType: 'text/plain', buffer: Buffer.from(SEEDQR) });
    await expect(page1.locator('#scanStatus')).toContainText('Not sent: it looks like a SeedQR');

    await page1.evaluate((t) => handleRegularQRScan(t), XPRV.replace(/^\[[^\]]*\]/, ''));
    await expect(page1.locator('#scanStatus')).toContainText('Not sent: it contains a private key');

    // Nothing reached the other person; the next ordinary send does.
    await page1.waitForTimeout(1000);
    expect(await page2.evaluate(() => lastReceivedData)).toBeNull();
    await page1.fill('#pasteInput', 'hello');
    await page1.click('#pasteSendBtn');
    await expect.poll(() => page2.evaluate(() => lastReceivedData)).toBe('hello');

    await ctx1.close();
    await ctx2.close();
  });

  test('Leave Channel returns to setup screen', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto('/');
    await page.fill('#codeInput', TEST_CODE + '-leave');
    await page.click('#joinChannelBtn');
    await expect(page.locator('#mainApp')).toBeVisible({ timeout: 5000 });

    await page.click('#leaveChannelBtn');
    await expect(page.locator('#channelSetup')).toBeVisible({ timeout: 3000 });
    await expect(page.locator('#mainApp')).toBeHidden();

    await ctx.close();
  });
});
