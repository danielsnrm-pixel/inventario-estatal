const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: 'tests/e2e',
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    acceptDownloads: true,
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: { command: 'python3 -m http.server 4173 --bind 127.0.0.1 --directory app', url: 'http://127.0.0.1:4173', reuseExistingServer: true, stdout: 'ignore', stderr: 'ignore' },
});
