import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The measured build. Same plugins, same test settings, only the compiler added.
// panicThreshold is left unset so a component the compiler cannot handle behaves
// however the plugin defaults to — check:compiler prints what actually changed.
export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: [["babel-plugin-react-compiler", { target: "19" }]],
      },
    }),
  ],
  define: { __COMPILED_BUILD__: "true" },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.tsx"],
  },
});
