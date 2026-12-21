import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The control build: no React Compiler. Every number in the twelfth column is
// compared against this one.
export default defineConfig({
  plugins: [react()],
  define: { __COMPILED_BUILD__: "false" },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.tsx"],
  },
});
