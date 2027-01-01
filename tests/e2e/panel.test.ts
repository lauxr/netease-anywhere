import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

function loadProcess() {
    const amod = readFileSync(
        new URL("../../modules/NetEaseAnywhere.amod", import.meta.url),
        "utf8",
    );
    const line = amod.split(/\r?\n/).find((row) => row.startsWith("0, 100,"));
    const loader = Buffer.from(line!.split(", ").slice(3).join(", "), "base64").toString("utf8");
    const disk = new Map();
    const mem = new Map();
    let directive: { status?: number; body?: unknown; done?: boolean; exit?: boolean } | null =
        null;
    const sandbox = {
        setTimeout,
        clearTimeout,
        console,
        Anywhere: {
            codec: {
                utf8: {
                    encode: (s: unknown) => new Uint8Array(Buffer.from(String(s), "utf8")),
                    decode: (b: Uint8Array) => Buffer.from(b).toString("utf8"),
                },
                base64: {
                    encode: (b: Uint8Array) => Buffer.from(b).toString("base64"),
                    decode: (s: string) => new Uint8Array(Buffer.from(s, "base64")),
                },
                gzip: { decode: (b: Uint8Array) => new Uint8Array(gunzipSync(Buffer.from(b))) },
                hex: { encode: (b: Uint8Array) => Buffer.from(b).toString("hex") },
            },
            crypto: {
                randomBytes: (n: number) => new Uint8Array(randomBytes(n)),
                sha256: (b: Uint8Array) =>
                    new Uint8Array(createHash("sha256").update(Buffer.from(b)).digest()),
                hmacSHA256: (k: Uint8Array, d: Uint8Array) =>
                    new Uint8Array(
                        createHmac("sha256", Buffer.from(k)).update(Buffer.from(d)).digest(),
                    ),
                aesGCM: {
                    encrypt: ({ key, plaintext, aad }: Record<string, unknown>) => {
                        const nonce = randomBytes(12);
                        const cipher = createCipheriv(
                            "aes-256-gcm",
                            Buffer.from(key as Uint8Array),
                            nonce,
                        );
                        if (aad && (aad as Uint8Array).length)
                            cipher.setAAD(Buffer.from(aad as Uint8Array));
                        const ciphertext = Buffer.concat([
                            cipher.update(Buffer.from(plaintext as Uint8Array)),
                            cipher.final(),
                        ]);
                        return {
                            nonce: new Uint8Array(nonce),
                            tag: new Uint8Array(cipher.getAuthTag()),
                            ciphertext: new Uint8Array(ciphertext),
                        };
                    },
                    decrypt: ({ key, nonce, tag, ciphertext, aad }: Record<string, unknown>) => {
                        const decipher = createDecipheriv(
                            "aes-256-gcm",
                            Buffer.from(key as Uint8Array),
                            Buffer.from(nonce as Uint8Array),
                        );
                        if (aad && (aad as Uint8Array).length)
                            decipher.setAAD(Buffer.from(aad as Uint8Array));
                        decipher.setAuthTag(Buffer.from(tag as Uint8Array));
                        return new Uint8Array(
                            Buffer.concat([
                                decipher.update(Buffer.from(ciphertext as Uint8Array)),
                                decipher.final(),
                            ]),
                        );
                    },
                },
            },
            params: { get: () => "跟随面板", keys: () => [], all: () => ({}) },
            store: {
                getString: (k: unknown, onDisk: unknown) => {
                    const map = onDisk ? disk : mem;
                    return map.has(k) ? map.get(k) : undefined;
                },
                set: (k: unknown, v: unknown, onDisk: unknown) => {
                    (onDisk ? disk : mem).set(k, String(v));
                },
                delete: (k: unknown, onDisk: unknown) => {
                    (onDisk ? disk : mem).delete(k);
                },
            },
            log: { info() {}, warning() {}, error() {}, debug() {} },
            http: { request: async () => ({ status: 200, headers: [], body: new Uint8Array() }) },
            respond: (r: unknown) => {
                directive = r as typeof directive;
            },
            done: () => {
                directive = { done: true };
            },
            exit: () => {
                directive = { exit: true };
            },
        },
    };
    vm.createContext(sandbox);
    const fn = vm.runInContext(
        `(function(){\n"use strict";\n${loader}\nreturn process;\n})()`,
        sandbox,
    );
    return {
        async run(ctx: Record<string, unknown>) {
            directive = null;
            await fn(ctx);
            return directive as unknown as { status?: number; body?: unknown };
        },
    };
}

describe("bundled panel", () => {
    it("renders the control panel and injects a runtime token", async () => {
        const runtime = loadProcess();
        const res = await runtime.run({
            phase: "request",
            method: "GET",
            url: "https://mgbsdk.matrix.netease.com/netease-panel",
            originalUrl: "https://mgbsdk.matrix.netease.com/netease-panel",
            headers: [],
            body: new Uint8Array(),
        });
        expect(res!.status).toBe(200);
        expect(String(res!.body)).toContain("网易游戏多渠道登录");
        expect(String(res!.body)).toMatch(/(?:const|var) TOKEN\s*=\s*"[a-f0-9]{64}"/);
        expect(String(res!.body)).not.toContain("__PANEL_TOKEN_JSON__");
    });
});
