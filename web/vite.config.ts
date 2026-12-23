import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: { target: "es2023" },
  server: { proxy: { "/api": "http://localhost:5000" } },
});
