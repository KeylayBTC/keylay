// @ts-check
// Plain object, not defineConfig(): this file sits at the repo root, but
// @playwright/test is installed under tests/node_modules, so a require() here
// cannot resolve it. The JSDoc type keeps editor checking.
/** @type {import('@playwright/test').PlaywrightTestConfig} */
module.exports = {
  testDir: './tests',
  timeout: 20000,
  expect: { timeout: 5000 },
  fullyParallel: false,   // session tests share a server; keep sequential
  retries: 0,
  reporter: 'list',

  use: {
    // dev-server.js serves index.html at :3000 and starts the relay at 127.0.0.1:15395.
    // location.hostname === 'localhost' so the app auto-connects to ws://127.0.0.1:15395.
    baseURL: 'http://localhost:3000',
    headless: true,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  // Starts tests/dev-server.js which runs both the static HTTP server and the
  // WebSocket relay. Playwright waits for http://localhost:3000 to respond before
  // running any tests.
  webServer: {
    command: 'node tests/dev-server.js',
    url: 'http://localhost:3000',
    reuseExistingServer: false,
    timeout: 10000,
  },
};
