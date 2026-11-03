import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Electron loads dist/index.html from disk, so asset paths must be relative.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    restoreMocks: true,
  },
});
