import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/packy": {
        target: "https://www.packyapi.ai",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/packy/, ""),
      },
    },
  },
  test: { environment: "node" },
});
