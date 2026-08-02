import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Forward CLI host/port args (Kimi Work preview passes these).
    strictPort: false,
    proxy: {
      // In local dev, `netlify dev` (npm run dev:netlify) serves functions on :8888.
      "/api": {
        target: "http://localhost:8888",
        changeOrigin: true,
      },
    },
  },
});
