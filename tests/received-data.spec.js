/**
 * received-data.spec.js — how the receiving side treats incoming data messages
 *
 * E5 (replay race): copies of one message, or an older message, delivered while
 * another is still being decrypted must not be accepted twice or move the counter back.
 * E6 (received filename): a binary file is accepted only if it is a PSBT, and is saved
 * under a name Keylay chooses, never the sender's.
 *
 * The receiver's WebSocket is wrapped so the test can hold incoming data messages
 * back and then deliver them (or copies of them) all at once.
 */

const { test, expect } = require('@playwright/test');

const HANDSHAKE_TIMEOUT = 10000;

// Installed before the page's own scripts: lets the test hold incoming 'data' messages.
function holdableWebSocket() {
  window.__held = [];
  window.__hold = false;
  const Orig = window.WebSocket;
  window.WebSocket = class extends Orig {
    set onmessage(fn) {
      super.onmessage = (e) => {
        try {
          if (window.__hold && typeof e.data === 'string' && JSON.parse(e.data).type === 'data') {
            window.__held.push(e.data);
            return;
          }
        } catch {}
        return fn(e);
      };
    }
    get onmessage() { return super.onmessage; }
  };
}

async function joinAndWait(page, code) {
  await page.goto('/');
  await page.fill('#codeInput', code);
  await page.click('#joinChannelBtn');
  await expect(page.locator('#mainApp')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#scanStatus')).not.toContainText('Waiting for peer handshake', { timeout: HANDSHAKE_TIMEOUT });
}

async function twoPeers(browser, code) {
  const ctxS = await browser.newContext();
  const ctxR = await browser.newContext({ acceptDownloads: true });
  await ctxR.addInitScript(holdableWebSocket);
  const sender = await ctxS.newPage();
  const receiver = await ctxR.newPage();
  await joinAndWait(sender, code);
  await joinAndWait(receiver, code);
  // Count messages the receiver actually accepts and displays.
  await receiver.evaluate(() => {
    window.__accepted = 0;
    const orig = updateReceivedDataUI;
    updateReceivedDataUI = function () { window.__accepted++; return orig.apply(this, arguments); };
  });
  return { sender, receiver, close: async () => { await ctxS.close(); await ctxR.close(); } };
}

// Sender relays n text messages while the receiver holds them; returns the raw messages.
async function sendHeld(sender, receiver, texts) {
  await receiver.evaluate(() => { window.__hold = true; window.__held = []; });
  for (const t of texts) await sender.evaluate((t) => sendEncrypted(t, 'qr'), t);
  await expect.poll(() => receiver.evaluate(() => window.__held.length)).toBe(texts.length);
  return receiver.evaluate(() => { window.__hold = false; return window.__held.slice(); });
}

// Deliver raw messages to the receiver's handler all at once, without waiting in between.
async function deliverTogether(receiver, raws) {
  await receiver.evaluate(async (raws) => {
    await Promise.all(raws.map((data) => handleWebSocketMessage({ data })));
  }, raws);
  await receiver.waitForTimeout(300);
}

test.describe('E5: replayed and reordered data messages', () => {
  test('two copies of one message arriving together are accepted once', async ({ browser }) => {
    const { sender, receiver, close } = await twoPeers(browser, 'playwright-e5-duplicate');
    const [m1] = await sendHeld(sender, receiver, ['first message']);
    await deliverTogether(receiver, [m1, m1, m1]);
    expect(await receiver.evaluate(() => window.__accepted)).toBe(1);
    await close();
  });

  test('an older message arriving with a newer one cannot move the counter back', async ({ browser }) => {
    const { sender, receiver, close } = await twoPeers(browser, 'playwright-e5-reorder');
    const [m1, m2] = await sendHeld(sender, receiver, ['message one', 'message two']);
    await deliverTogether(receiver, [m2, m1]);        // newer first: only m2 counts
    await deliverTogether(receiver, [m2]);            // a replay of m2 afterwards
    expect(await receiver.evaluate(() => window.__accepted)).toBe(1);
    expect(await receiver.evaluate(() => lastReceivedData)).toBe('message two');
    await close();
  });

  test('a rejected replay leaves the screen unchanged', async ({ browser }) => {
    const { sender, receiver, close } = await twoPeers(browser, 'playwright-e5-screen');
    // An animated QR is shown as an <img> that the old code removed before checking the counter.
    const frames = await sender.evaluate(() => {
      const enc = new KeylayUR.UREncoder('bytes', KeylayUR.cborBytes(new Uint8Array(300).fill(7)), 100, 0);
      return Array.from({ length: enc.fragmentsLength }, () => enc.nextPart().toUpperCase()).join('\n');
    });
    await receiver.evaluate(() => { window.__hold = true; window.__held = []; });
    await sender.evaluate((f) => sendEncrypted(f, 'ur'), frames);
    await expect.poll(() => receiver.evaluate(() => window.__held.length)).toBe(1);
    const [m1] = await receiver.evaluate(() => { window.__hold = false; return window.__held.slice(); });
    await deliverTogether(receiver, [m1]);
    await expect(receiver.locator('#qrDisplayImg')).toHaveCount(1);
    await deliverTogether(receiver, [m1]);            // replay
    await expect(receiver.locator('#qrDisplayImg')).toHaveCount(1);
    expect(await receiver.evaluate(() => window.__accepted)).toBe(1);
    await close();
  });
});

test.describe('E6: received binary files', () => {
  const envelope = (bytes, filename) => JSON.stringify({ filename, data: Buffer.from(bytes).toString('base64'), isBinary: true });
  const PSBT = [0x70, 0x73, 0x62, 0x74, 0xff, ...Array.from({ length: 60 }, (_, i) => i)];
  const NOT_PSBT = [0x4d, 0x5a, 0x90, 0x00, ...Array.from({ length: 60 }, (_, i) => i)];  // "MZ": a Windows program

  test('a binary file that is not a PSBT is refused, not shown or saved', async ({ browser }) => {
    const { sender, receiver, close } = await twoPeers(browser, 'playwright-e6-not-psbt');
    await sender.evaluate((env) => sendEncrypted(env, 'binary'), envelope(NOT_PSBT, 'wallet.psbt'));
    await expect(receiver.locator('#scanStatus')).toContainText('Refused a received file');
    expect(await receiver.evaluate(() => window.__accepted)).toBe(0);
    expect(await receiver.evaluate(() => lastReceivedData)).toBeNull();
    await close();
  });

  test('a PSBT is saved under a Keylay name, and the sender\'s name is shown cleaned', async ({ browser }) => {
    const { sender, receiver, close } = await twoPeers(browser, 'playwright-e6-psbt');
    const tricky = 'invoice‮fdp.psbt\u0007';
    await sender.evaluate((env) => sendEncrypted(env, 'binary'), envelope(PSBT, tricky));
    await expect(receiver.locator('#scanStatus')).toContainText('PSBT received');
    const status = await receiver.locator('#scanStatus').textContent();
    expect(status).toContain('“invoicefdp.psbt”');
    expect(status).not.toMatch(/[‮\u0007]/);

    const download = receiver.waitForEvent('download');
    await receiver.evaluate(() => downloadReceivedData());
    const name = (await download).suggestedFilename();
    expect(name).toMatch(/^keylay-psbt-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.psbt$/);
    await close();
  });
});
