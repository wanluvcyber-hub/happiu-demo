// โหลดค่า TEST_EMAIL / TEST_PASSWORD จากไฟล์ .env (ถ้ามี)
try { process.loadEnvFile('.env'); } catch {}

const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 30_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8081',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', testIgnore: /spec-/, use: { ...devices['Pixel 7'] } },
  ],
});
