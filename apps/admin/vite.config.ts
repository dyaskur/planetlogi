import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  return {
    plugins: [react(), tailwindcss()],
    server: {
      // Use 127.0.0.1 by default so host-only cookies stay isolated from apps/web on localhost (RFC 6265).
      host: env.ADMIN_DEV_HOST || "127.0.0.1",
      port: Number(env.ADMIN_DEV_PORT || 5174),
      strictPort: true,
      proxy: {
        "/api": {
          target: env.VITE_DEV_API_TARGET || "http://localhost:8080",
          changeOrigin: true,
        },
      },
    },
  };
});
