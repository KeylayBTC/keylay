/**
 * ur-capture.spec.js — animated UR capture on the sending side
 *
 * Signing devices such as SeedSigner show an animated UR as frames 1..N and then
 * keep counting with fountain ("mixed") frames, never repeating 1..N. These tests
 * feed frames to the scanner's handler exactly as the camera loop would, and check
 * what reaches the other peer.
 */

const { test, expect } = require('@playwright/test');

const HANDSHAKE_TIMEOUT = 10000;

async function joinAndWait(page, code) {
  await page.goto('/');
  await page.fill('#codeInput', code);
  await page.click('#joinChannelBtn');
  await expect(page.locator('#mainApp')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#scanStatus')).not.toContainText('Waiting for peer handshake', { timeout: HANDSHAKE_TIMEOUT });
}

// Builds a 3-piece UR message in the page with Keylay's own encoder, and returns
// the frames a fountain encoder shows (1..count) plus the pure parts 1..N.
async function makeAnimation(page, count) {
  return page.evaluate((count) => {
    const payload = Uint8Array.from({ length: 250 }, (_, i) => (i * 37 + 11) & 0xff);
    const cbor = KeylayUR.cborBytes(payload);
    const enc = new KeylayUR.UREncoder('bytes', cbor, 100, 0);
    const frames = Array.from({ length: count }, () => enc.nextPart().toUpperCase());
    return { frames, pieces: enc.fragmentsLength, pure: frames.slice(0, enc.fragmentsLength) };
  }, count);
}

async function feed(page, frames) {
  for (const f of frames) {
    const keepScanning = await page.evaluate((f) => handleAnimatedQRScan(f), f);
    if (!keepScanning) break;
  }
}

async function twoPeers(browser, code) {
  const ctxS = await browser.newContext();
  const ctxR = await browser.newContext();
  const sender = await ctxS.newPage();
  const receiver = await ctxR.newPage();
  await joinAndWait(sender, code);
  await joinAndWait(receiver, code);
  return { sender, receiver, close: async () => { await ctxS.close(); await ctxR.close(); } };
}

test.describe('Animated UR capture', () => {
  test('completes when the first frame is missed, using fountain frames', async ({ browser }) => {
    const { sender, receiver, close } = await twoPeers(browser, 'playwright-ur-missed-first');
    const anim = await makeAnimation(sender, 12);
    expect(anim.pieces).toBe(3);

    await feed(sender, anim.frames.slice(1));                    // frame 1 never seen
    await expect(sender.locator('#scanStatus')).toContainText('Sent (encrypted)');
    await expect.poll(() => receiver.evaluate(() => lastReceivedData)).toBe(anim.pure.join('\n'));
    await close();
  });

  test('frames in order still work, and the relay gets the same frames the device showed', async ({ browser }) => {
    const { sender, receiver, close } = await twoPeers(browser, 'playwright-ur-in-order');
    const anim = await makeAnimation(sender, 3);
    await feed(sender, anim.frames);
    await expect.poll(() => receiver.evaluate(() => lastReceivedData)).toBe(anim.pure.join('\n'));
    await close();
  });

  test('a misread frame is skipped and repeated frames are harmless', async ({ browser }) => {
    const { sender, receiver, close } = await twoPeers(browser, 'playwright-ur-misread');
    const anim = await makeAnimation(sender, 12);
    const f = anim.frames;
    const damaged = f[1].slice(0, -6) + (f[1].endsWith('A') ? 'B' : 'A') + f[1].slice(-5);
    await feed(sender, [f[0], damaged, f[0], f[0], ...f.slice(3)]);
    await expect.poll(() => receiver.evaluate(() => lastReceivedData)).toBe(anim.pure.join('\n'));
    await close();
  });

  test('progress shows pieces recovered while incomplete', async ({ browser }) => {
    const { sender, close } = await twoPeers(browser, 'playwright-ur-progress');
    const anim = await makeAnimation(sender, 3);
    await feed(sender, [anim.frames[1]]);
    await expect(sender.locator('#scanStatus')).toContainText('UR: 1/3 pieces');
    await close();
  });
});
