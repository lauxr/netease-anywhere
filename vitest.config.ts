import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        testTimeout: 30000,
        projects: [
            {
                test: {
                    name: "node",
                    include: ["tests/**/*.test.ts"],
                    exclude: ["tests/panel/**"],
                },
            },
            {
                test: {
                    name: "panel",
                    include: ["tests/panel/**/*.test.ts"],
                    browser: {
                        enabled: true,
                        headless: true,
                        provider: "playwright",
                        instances: [{ browser: "chromium" }],
                    },
                },
            },
        ],
    },
});
