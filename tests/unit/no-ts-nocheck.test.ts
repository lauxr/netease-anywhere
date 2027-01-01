import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ROOTS = ["src", "tests", "scripts"];

function tsFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...tsFiles(full));
        else if (entry.name.endsWith(".ts")) out.push(full);
    }
    return out;
}

describe("TypeScript nocheck guard", () => {
    it("keeps @ts-nocheck out of the repository sources", () => {
        const hits: string[] = [];
        for (const root of ROOTS) {
            for (const file of tsFiles(path.join(ROOT, root))) {
                if (/^\s*\/\/\s*@ts-nocheck\b/m.test(readFileSync(file, "utf8"))) {
                    hits.push(path.relative(ROOT, file));
                }
            }
        }
        expect(hits).toEqual([]);
    });
});
