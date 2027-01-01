import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, it } from "vitest";
import { hostProbes, urlCases } from "../fixtures/url-cases";
import { parseAmod } from "../helpers/amod";
import {
    createTestHarness,
    loadInnerScript,
    loadPackedLoader,
    ROOT,
    readEngineSource,
} from "../helpers/harness";

describe("packed module and source", () => {
    it("parses engine and panel sources", () => {
        const { engineParts } = readEngineSource();
        assert.ok(engineParts.length >= 2, "src/engine/ modules missing");
        const panelDir = path.join(ROOT, "src", "panel");
        const panelHtml = fs
            .readFileSync(path.join(panelDir, "index.html"), "utf8")
            .replace("/*__PANEL_STYLES_PLACEHOLDER__*/\n", () =>
                fs.readFileSync(path.join(panelDir, "styles.css"), "utf8"),
            )
            .replace("/*__PANEL_SCRIPT_PLACEHOLDER__*/\n", () =>
                fs.readFileSync(path.join(ROOT, "dist", "panel.js"), "utf8"),
            );
        const panelSourceJs = panelHtml
            .split("<script>")[1]
            .split("</script>")[0]
            .replace("__PANEL_TOKEN_JSON__", '"test"');
        new vm.Script(panelSourceJs, { filename: "dist/panel.js" });
    });

    it("parses the .amod strictly", () => {
        const { amod, headers, rules, parameters, hostname, hostSuffixes } = parseAmod();
        assert.equal(rules.length, 2);
        assert.deepEqual(
            rules.map((r) => r.phase).sort(),
            [0, 1],
            "need one phase=0 and one phase=1 rule",
        );
        assert.equal(
            rules[0].b64,
            rules[1].b64,
            "phase=0 and phase=1 must embed the identical script",
        );
        assert.equal(parameters.length, 6);
        assert.equal(new Set(parameters.map((p) => p.name)).size, 6, "duplicate parameter names");
        assert.ok(headers.get("module:name"), "missing module name");
        assert.ok(amod.startsWith("[Module]\n"));

        for (const key of ["icon-light", "icon-dark"]) {
            const b64 = headers.get(`module:${key}`);
            if (key === "icon-dark" && !b64) continue;
            assert.ok(b64, `missing ${key} in [Module]`);
            const decoded = Buffer.from(b64, "base64");
            assert.equal(decoded.toString("base64"), b64, `${key} is not canonical base64`);
            assert.ok(
                decoded.length <= 64 * 1024,
                `${key} decodes to ${decoded.length} bytes (>64 KB)`,
            );
            assert.ok(
                decoded
                    .subarray(0, 8)
                    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
                    decoded.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
                `${key} is neither PNG nor JPEG`,
            );
        }
        const iconSrc = fs
            .readFileSync(path.join(ROOT, "assets", "icon-light.png"))
            .toString("base64");
        assert.equal(
            headers.get("module:icon-light"),
            iconSrc,
            "icon-light does not match assets/icon-light.png",
        );

        assert.ok(
            hostSuffixes.length > 0 && hostSuffixes.every(Boolean),
            `bad hostname: ${hostname}`,
        );
        assert.ok(!hostname.includes("*"), "hostname must not contain wildcards");
        assert.equal(new Set(hostSuffixes).size, hostSuffixes.length, "duplicate hostname suffix");
        for (const host of hostSuffixes) {
            assert.match(
                host,
                /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
                `bad suffix ${host}`,
            );
            for (const other of hostSuffixes) {
                assert.ok(
                    host === other || !host.endsWith(`.${other}`),
                    `hostname suffix ${host} already covered by ${other}`,
                );
            }
        }
    });

    it("matches the URL rule table and hostname gate", () => {
        const { rules, hostSuffixes } = parseAmod();
        const r0 = new RegExp(rules[0].pattern);
        const r1 = new RegExp(rules[1].pattern);
        const hostCovered = (host: string) =>
            hostSuffixes.some((s: unknown) => host === s || host.endsWith(`.${s}`));
        for (const [url, exp0, exp1] of urlCases) {
            assert.equal(r0.test(url), exp0, `phase=0 mismatch for ${url}`);
            assert.equal(r1.test(url), exp1, `phase=1 mismatch for ${url}`);
            if (exp0 || exp1)
                assert.ok(hostCovered(new URL(url).hostname), `host not in hostname gate: ${url}`);
        }
        assert.deepEqual(
            Object.keys(hostProbes).sort(),
            [...hostSuffixes].sort(),
            "host probe table out of sync with hostname; update it with the gate",
        );
        assert.ok(
            !hostSuffixes.includes("unisdk.netease.com"),
            "hostname must not claim the whole unisdk.netease.com suffix",
        );
        assert.deepEqual(
            hostSuffixes.filter((h: string) => h.endsWith(".unisdk.netease.com")).sort(),
            ["ma75", "g66", "h55", "g37", "u5", "ma78"]
                .map((g) => `mgb-${g}.unisdk.netease.com`)
                .sort(),
            "unisdk gate must be exactly the six per-game subdomains",
        );
        for (const [suffix, probe] of Object.entries(hostProbes)) {
            assert.ok(
                r0.test(probe) || r1.test(probe),
                `hostname suffix ${suffix} matched by no rule (${probe})`,
            );
        }
    });

    it("compiles the packed loader in a strict sandbox", () => {
        const loaderSource = loadPackedLoader();
        const embeddedInner = loadInnerScript();
        assert.ok(
            !embeddedInner.includes("__PANEL_HTML_PLACEHOLDER__"),
            "panel html placeholder survived build",
        );
        assert.ok(
            embeddedInner.includes("__PANEL_TOKEN_JSON__"),
            "bundled panel keeps the runtime token placeholder",
        );
        new vm.Script(embeddedInner, { filename: "embedded-inner.js" });
        new vm.Script(`(function(){\n${loaderSource}\nreturn process;\n})()`);
        const harness = createTestHarness();
        assert.equal(typeof harness.run, "function");
    });
});
