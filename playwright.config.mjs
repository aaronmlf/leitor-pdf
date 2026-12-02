import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL: 'http://127.0.0.1:18593',
    launchOptions: { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH },
  },
  webServer: {
    command: 'npm run dev -w @leitor/web -- --host 127.0.0.1 --port 18593',
    url: 'http://127.0.0.1:18593',
  },
})
