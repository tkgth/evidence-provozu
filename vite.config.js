import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const env = {
  "import.meta.env.PROVOZY_PROVIDER": JSON.stringify(process.env.PROVOZY_PROVIDER ?? "mock"),
  "import.meta.env.PROVOZY_API_BASE_URL": JSON.stringify(process.env.PROVOZY_API_BASE_URL ?? ""),
  "import.meta.env.PROVOZY_SITE_ID": JSON.stringify(process.env.PROVOZY_SITE_ID ?? ""),
  "import.meta.env.PROVOZY_LIST_ID": JSON.stringify(process.env.PROVOZY_LIST_ID ?? ""),
  "import.meta.env.PROVOZY_TIMEOUT_MS": JSON.stringify(process.env.PROVOZY_TIMEOUT_MS ?? ""),
  "import.meta.env.PROVOZY_BATCH_SIZE": JSON.stringify(process.env.PROVOZY_BATCH_SIZE ?? ""),
};

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api/admin": "http://127.0.0.1:8790",
      "/api/provozy-cards": "http://127.0.0.1:8790",
    },
  },
  define: env,
});

