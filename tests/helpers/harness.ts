// Shared Anywhere runtime for e2e tests. Each harness owns its store, params,
// and upstream mock so a test can run alone and in any order.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import zlib from "node:zlib";

export type LooseJson = { [key: string]: LooseJson };

export type HarnessDirective = {
    type: string;
    r: { status: number; body: string; headers: [string, string][] };
};

export type HarnessRun = ((ctx: Record<string, unknown>) => Promise<HarnessDirective>) & {
    diskStore: Map<string, string>;
    memStore: Map<string, string>;
    storeFacade: ReturnType<typeof makeStoreFacade>;
};

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const PANEL_ORIGIN = "https://mgbsdk.matrix.netease.com";
export const PANEL_URL = `${PANEL_ORIGIN}/netease-panel`;
export const STATE_KEY = "netease_ios_all_channels";
export const BACKUP_KEY = "netease_ios_all_channels_corrupt_backup";
export const ENC_KEY = "netease_state_key_v1";
export const TOKEN_KEY = "netease_panel_token_v1";
export const AUX_KEY = "netease_aux_index_v1";
export const SCEN_TOKEN = "ab".repeat(32);
export const STORE_CAP_BYTES = 1024 * 1024;

export const DEFAULT_PARAMS: [string, string][] = [
    ["mode_ma75", "跟随面板"],
    ["mode_g37", "OPPO"],
];

export function storeBytes(map: Map<string, string>) {
    let total = 0;
    for (const [k, v] of map) {
        total += Buffer.byteLength(String(k), "utf8") + Buffer.byteLength(String(v), "utf8");
    }
    return total;
}

export function makeStoreFacade(
    diskMap: Map<string, string>,
    memMap: Map<string, string>,
    storeCalls: unknown[] = [],
) {
    const backing = (onDisk: unknown) => (onDisk ? diskMap : memMap);
    return {
        getString: (k: string, onDisk: unknown) => {
            storeCalls.push(["getString", k, onDisk]);
            const map = backing(onDisk);
            return map.has(k) ? map.get(k) : undefined;
        },
        get: (k: string, onDisk: unknown) => {
            const map = backing(onDisk);
            return map.has(k) ? new Uint8Array(Buffer.from(String(map.get(k)), "utf8")) : undefined;
        },
        set: (k: string, v: unknown, onDisk: unknown) => {
            storeCalls.push(["set", k, onDisk]);
            const map = backing(onDisk);
            const value = v instanceof Uint8Array ? Buffer.from(v).toString("utf8") : String(v);
            const prev = map.has(k)
                ? Buffer.byteLength(String(k), "utf8") +
                  Buffer.byteLength(String(map.get(k)), "utf8")
                : 0;
            const nextTotal =
                storeBytes(map) -
                prev +
                Buffer.byteLength(String(k), "utf8") +
                Buffer.byteLength(value, "utf8");
            if (nextTotal > STORE_CAP_BYTES) {
                throw new Error(
                    `Anywhere.store scope cap exceeded: ${nextTotal} > ${STORE_CAP_BYTES} (onDisk=${Boolean(onDisk)})`,
                );
            }
            map.set(k, value);
        },
        delete: (k: string, onDisk: unknown) => {
            storeCalls.push(["delete", k, onDisk]);
            backing(onDisk).delete(k);
        },
        keys: (onDisk: unknown) => Array.from(backing(onDisk).keys()),
    };
}

let cachedLoader: string | null = null;

export function loadPackedLoader() {
    if (cachedLoader) return cachedLoader;
    const amod = fs.readFileSync(path.join(ROOT, "modules", "NetEaseAnywhere.amod"), "utf8");
    const line = amod.split(/\r?\n/).find((row) => row.startsWith("0, 100,"));
    assert.ok(line, "packed module is missing the phase=0 rule");
    const b64 = line.split(", ").slice(3).join(", ");
    const loaderSource = Buffer.from(b64, "base64").toString("utf8");
    assert.equal(
        Buffer.from(loaderSource, "utf8").toString("base64"),
        b64,
        "script field is not canonical base64",
    );
    cachedLoader = loaderSource;
    return loaderSource;
}

export function loadInnerScript() {
    const loaderSource = loadPackedLoader();
    const gzB64 = loaderSource.match(/base64\.decode\("([A-Za-z0-9+/=]+)"\)/)?.[1];
    assert.ok(gzB64, "loader does not embed a gzip payload");
    return zlib.gunzipSync(Buffer.from(gzB64, "base64")).toString("utf8");
}

function anywhereCodec() {
    return {
        utf8: {
            encode: (s: unknown) => new Uint8Array(Buffer.from(String(s), "utf8")),
            decode: (b: Uint8Array) => Buffer.from(b).toString("utf8"),
        },
        base64: {
            encode: (b: Uint8Array) => Buffer.from(b).toString("base64"),
            decode: (s: string) => new Uint8Array(Buffer.from(s, "base64")),
        },
        gzip: { decode: (b: Uint8Array) => new Uint8Array(zlib.gunzipSync(Buffer.from(b))) },
        hex: { encode: (b: Uint8Array) => Buffer.from(b).toString("hex") },
    };
}

function anywhereCrypto() {
    return {
        randomBytes: (n: number) => new Uint8Array(crypto.randomBytes(n)),
        sha256: (b: Uint8Array) =>
            new Uint8Array(crypto.createHash("sha256").update(Buffer.from(b)).digest()),
        hmacSHA256: (k: Uint8Array, d: Uint8Array) =>
            new Uint8Array(
                crypto.createHmac("sha256", Buffer.from(k)).update(Buffer.from(d)).digest(),
            ),
        aesGCM: {
            encrypt: ({ key, plaintext, aad }: Record<string, unknown>) => {
                const nonce = crypto.randomBytes(12);
                const cipher = crypto.createCipheriv(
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
                const decipher = crypto.createDecipheriv(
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
    };
}

// One mock box can host several runtimes that share a disk store and the
// same upstream script. Restart uses a fresh memory backing.
export type HarnessRequest = {
    url: string;
    method?: string;
    headers?: unknown;
    body?: string;
    redirect?: string;
};

export function createHarnessBox(
    options: { responder?: ((req: HarnessRequest) => unknown) | null } = {},
) {
    const loaderSource = loadPackedLoader();
    const box: {
        httpResponder: ((req: HarnessRequest) => unknown) | null;
        httpCalls: HarnessRequest[];
        warnings: string[];
        storeCalls: [string, string, unknown][];
        makeRuntime: (
            sharedStore: Map<string, string>,
            sharedParams: Map<string, string>,
            sharedMemStore?: Map<string, string>,
        ) => HarnessRun;
        makeScenario: (opts?: {
            state?: unknown;
            diskSeed?: ((disk: Map<string, string>) => void) | Record<string, string>;
            responder?: ((req: HarnessRequest) => unknown) | null;
        }) => {
            disk: Map<string, string>;
            mem: Map<string, string>;
            params: Map<string, string>;
            run: HarnessRun;
            raw: (
                method: string,
                url: string,
                headers?: string[][],
                body?: Uint8Array,
            ) => Promise<HarnessDirective>;
            api: (
                pathName: string,
                bodyObj?: unknown,
            ) => Promise<{ status: unknown; json: LooseJson; res: HarnessDirective }>;
        };
    } = {
        httpResponder: options.responder || null,
        httpCalls: [],
        warnings: [],
        storeCalls: [],
        makeRuntime: null as never,
        makeScenario: null as never,
    };

    box.makeRuntime = (sharedStore, sharedParams, sharedMemStore = new Map()) => {
        let localDirective: { type: string; r?: HarnessDirective["r"] } | null = null;
        const storeFacade = makeStoreFacade(sharedStore, sharedMemStore, box.storeCalls);
        const sandbox = {
            setTimeout,
            clearTimeout,
            console,
            Anywhere: {
                codec: anywhereCodec(),
                crypto: anywhereCrypto(),
                params: {
                    get: (k: string) => sharedParams.get(k),
                    keys: () => Array.from(sharedParams.keys()),
                    all: () => Object.fromEntries(sharedParams),
                },
                store: storeFacade,
                log: {
                    info() {},
                    warning: (m: unknown) => {
                        box.warnings.push(String(m));
                    },
                    error: (m: unknown) => {
                        box.warnings.push(String(m));
                    },
                    debug() {},
                },
                http: {
                    request: async (req: HarnessRequest) => {
                        box.httpCalls.push(req);
                        if (box.httpResponder) return box.httpResponder(req);
                        return {
                            status: 200,
                            headers: [
                                ["Content-Type", "application/json"],
                                ["Set-Cookie", "a=1"],
                                ["Set-Cookie", "b=2"],
                            ],
                            body: new Uint8Array(Buffer.from('{"code":0}')),
                        };
                    },
                },
                respond: (r: HarnessDirective["r"]) => {
                    localDirective = { type: "respond", r };
                },
                done: () => {
                    localDirective = { type: "done" };
                },
                exit: () => {
                    localDirective = { type: "exit" };
                },
            },
        };
        vm.createContext(sandbox);
        const fn = vm.runInContext(
            `(function(){\n"use strict";\n${loaderSource}\nreturn process;\n})()`,
            sandbox,
        );
        assert.equal(typeof fn, "function", "process(ctx) must be exported under strict mode");
        const runFn = (async (ctx: Record<string, unknown>) => {
            localDirective = null;
            await fn(ctx);
            return localDirective as unknown as HarnessDirective;
        }) as HarnessRun;
        runFn.diskStore = sharedStore;
        runFn.memStore = sharedMemStore;
        runFn.storeFacade = storeFacade;
        return runFn;
    };

    /**
     * @param {{ state?: unknown, diskSeed?: ((disk: Map<string, string>) => void) | Record<string, string>, responder?: (req: HarnessRequest) => unknown }} [opts]
     */
    box.makeScenario = (({ state, diskSeed, responder } = {}) => {
        const disk = new Map();
        const mem = new Map();
        const scenParams = new Map();
        disk.set(
            TOKEN_KEY,
            JSON.stringify({ cur: SCEN_TOKEN, prev: "", issuedAt: Date.now(), prevUntil: 0 }),
        );
        if (state !== undefined) {
            disk.set(STATE_KEY, typeof state === "string" ? state : JSON.stringify(state));
        }
        if (typeof diskSeed === "function") diskSeed(disk);
        else if (diskSeed) for (const [k, v] of Object.entries(diskSeed)) disk.set(k, v);
        const runS = box.makeRuntime(disk, scenParams, mem);
        box.httpResponder = responder || null;
        box.httpCalls.length = 0;
        const raw = (
            method: string,
            url: string,
            headers: string[][] = [],
            body = new Uint8Array(0),
        ) =>
            runS({
                phase: "request",
                method,
                url,
                originalUrl: url,
                status: null,
                headers,
                body,
            });
        const api = async (pathName: unknown, bodyObj: unknown) => {
            const res = await raw(
                "POST",
                `${PANEL_URL}/api/${pathName}`,
                [
                    ["Origin", PANEL_ORIGIN],
                    ["X-Panel-Token", SCEN_TOKEN],
                    ["Content-Type", "application/json"],
                ],
                bodyObj === undefined
                    ? new Uint8Array(0)
                    : new Uint8Array(Buffer.from(JSON.stringify(bodyObj))),
            );
            let json: LooseJson = {} as LooseJson;
            try {
                json = JSON.parse(String(res.r.body)) as LooseJson;
            } catch (_) {}
            return { status: res.r.status, json, res };
        };
        return { disk, mem, params: scenParams, run: runS, raw, api };
    }) as typeof box.makeScenario;

    return box;
}

export function createTestHarness(
    options: {
        disk?: Map<string, string>;
        mem?: Map<string, string>;
        params?: Map<string, string>;
        paramEntries?: [string, string][];
        responder?: ((req: HarnessRequest) => unknown) | null;
    } = {},
) {
    const disk = options.disk || new Map<string, string>();
    const mem = options.mem || new Map<string, string>();
    const params =
        options.params || new Map<string, string>(options.paramEntries || DEFAULT_PARAMS);
    const box = createHarnessBox({ responder: options.responder || null });
    const run = box.makeRuntime(disk, params, mem);
    const harness = {
        disk,
        mem,
        params,
        box,
        run,
        get warnings() {
            return box.warnings;
        },
        get httpCalls() {
            return box.httpCalls;
        },
        get storeCalls() {
            return box.storeCalls;
        },
        get httpResponder() {
            return box.httpResponder;
        },
        set httpResponder(fn) {
            box.httpResponder = fn;
        },
        restart() {
            return createTestHarness({ disk, params, mem: new Map() });
        },
        request(ctx: Record<string, unknown>) {
            return run({
                status: null,
                headers: [],
                body: new Uint8Array(0),
                originalUrl: ctx.url,
                ...ctx,
            });
        },
        async openPanel(url = PANEL_URL, headers = []) {
            const res = await run({
                phase: "request",
                method: "GET",
                url,
                originalUrl: url,
                status: null,
                headers,
                body: new Uint8Array(0),
            });
            const html = res?.r?.body || "";
            const token = String(html).match(/(?:const|var) TOKEN\s*=\s*"([^"]+)"/)?.[1];
            return { res, html, token };
        },
        async apiPost(token: string | undefined, urlPath: string, body?: unknown) {
            const res = await run({
                phase: "request",
                method: "POST",
                url: `${PANEL_URL}/api/${urlPath}`,
                originalUrl: `${PANEL_URL}/api/${urlPath}`,
                status: null,
                headers: [
                    ["Origin", PANEL_ORIGIN],
                    ["X-Panel-Token", token],
                    ...(body === undefined ? [] : [["Content-Type", "application/json"]]),
                ],
                body:
                    body === undefined
                        ? new Uint8Array(0)
                        : new Uint8Array(Buffer.from(JSON.stringify(body))),
            });
            return res;
        },
    };
    return harness;
}

export function decryptStored(disk: Map<string, string>, key: string) {
    const raw = disk.get(key);
    if (typeof raw !== "string" || !raw.startsWith("enc1:")) return raw;
    const [nonce, tag, ciphertext] = raw
        .slice(5)
        .split(".")
        .map((p) => Buffer.from(p, "base64"));
    const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        Buffer.from(String(disk.get(ENC_KEY) || ""), "base64"),
        nonce,
    );
    decipher.setAAD(Buffer.from(key, "utf8"));
    decipher.setAuthTag(tag!);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function readState(disk: Map<string, string>) {
    return JSON.parse(String(decryptStored(disk, STATE_KEY))) as LooseJson;
}

export function gameState(gid: string, patch: Record<string, unknown> = {}) {
    return {
        activeMode: "ios",
        creds: {},
        accounts: {},
        pendingQr: {},
        devices: {},
        ...patch,
    };
}

export function credState(
    gid: string,
    ch: string,
    cred: unknown,
    extra: Record<string, unknown> = {},
) {
    return {
        panelGame: gid,
        redirectGame: gid,
        qrRemember: false,
        games: { [gid]: gameState(gid, { activeMode: ch, creds: { [ch]: cred } }) },
        ...extra,
    };
}

export function pendingState(
    gid: string,
    ch: string,
    pend: unknown,
    extra: Record<string, unknown> = {},
) {
    return {
        panelGame: gid,
        redirectGame: gid,
        qrRemember: false,
        games: { [gid]: gameState(gid, { pendingQr: { [ch]: pend } }) },
        ...extra,
    };
}

export function jsonHttp(status: number, obj: unknown, headers: [string, string][] = []) {
    return {
        status,
        headers: [["Content-Type", "application/json"], ...headers],
        body: new Uint8Array(Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj))),
    };
}

export function readEngineSource() {
    const engineDir = path.join(ROOT, "src", "engine");
    const engineParts = fs
        .readdirSync(engineDir, { recursive: true })
        .map((n) => String(n))
        .filter((n) => n.endsWith(".ts"))
        .sort();
    return {
        engineParts,
        innerSrc: engineParts
            .map((n) => fs.readFileSync(path.join(engineDir, n), "utf8"))
            .join("\n"),
    };
}
