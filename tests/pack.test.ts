import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import moduleConfig from "../module.config";

const amod = readFileSync(new URL("../modules/NetEaseAnywhere.amod", import.meta.url), "utf8");

function ruleScript(phase: unknown) {
    const line = amod.split(/\r?\n/).find((row) => row.startsWith(`${phase}, 100,`));
    expect(line).toBeTruthy();
    const b64 = line!.split(", ").slice(3).join(", ");
    return Buffer.from(b64, "base64").toString("utf8");
}

describe("packed Anywhere module", () => {
    it("declares the configured name, hosts, and parameters", () => {
        expect(amod.startsWith("[Module]\n")).toBe(true);
        expect(amod).toContain(`name = ${moduleConfig.name}`);
        expect(amod).toContain(`hostname = ${moduleConfig.hostname.join(", ")}`);
        for (const [name] of moduleConfig.parameters) expect(amod).toContain(`, ${name}, `);
    });

    it("embeds a gzip engine that defines process and inlines the panel", () => {
        const loader = ruleScript(0);
        const gz = loader.match(/base64\.decode\("([A-Za-z0-9+/=]+)"\)/)?.[1];
        expect(gz).toBeTruthy();
        const inner = gunzipSync(Buffer.from(gz!, "base64")).toString("utf8");
        expect(inner).toContain("var process = __NetEaseAnywhere.process");
        expect(inner).toContain("netease-panel");
        expect(inner).not.toContain("__PANEL_HTML_PLACEHOLDER__");
        expect(() => new Function(inner)).not.toThrow();
        expect(() => new Function(loader)).not.toThrow();
    });

    it("stays under the 900 KB Anywhere JSON budget with margin", () => {
        // The packer already rejects an oversized module; this guards the committed artifact.
        expect(Buffer.byteLength(amod)).toBeLessThan(900 * 1024);
    });
});
