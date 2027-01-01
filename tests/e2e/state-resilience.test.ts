import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "vitest";
import {
    AUX_KEY,
    BACKUP_KEY,
    createHarnessBox,
    credState,
    decryptStored,
    ENC_KEY,
    gameState,
    jsonHttp,
    makeStoreFacade,
    pendingState,
    readEngineSource,
    readState,
    SCEN_TOKEN,
    STATE_KEY,
    STORE_CAP_BYTES,
    storeBytes,
    TOKEN_KEY,
} from "../helpers/harness";

const { innerSrc } = readEngineSource();

describe("state-resilience", () => {
    it("Regression: reset/import epoch (C1), sauth plan cross-kind (H1), router fail-closed (H3), invalid body (M5).", async () => {
        const box = createHarnessBox();
        {
            // C1: an in-flight verify whose epoch is bumped mid-flight (reset in
            // another context) must not resurrect the cleared state on save.
            const scen = box.makeScenario({
                state: credState("ma75", "bilibili_sdk", {
                    uid: "b1",
                    accessKey: "ak1",
                    nick: "B",
                    expires: Math.floor(Date.now() / 1000) + 86400,
                    updatedAt: Date.now(),
                }),
                responder: async () => {
                    await new Promise((r) => setTimeout(r, 60));
                    return jsonHttp(200, { code: 0, uid: "b1", access_key: "ak2", uname: "B" });
                },
            });
            const verifyPromise = scen.api("verify?game=ma75&ch=bilibili_sdk");
            await new Promise((r) => setTimeout(r, 15));
            scen.disk.set("netease_state_epoch_v1", "999");
            scen.disk.delete(STATE_KEY);
            scen.disk.delete(BACKUP_KEY);
            await verifyPromise;
            assert.ok(
                !scen.disk.has(STATE_KEY),
                "stale-epoch in-flight save must not resurrect cleared credentials",
            );
        }
    });

    it("H1: same-uid sauth plan of a new kind replaces the old kind; the", async () => {
        const box = createHarnessBox();
        {
            // H1: same-uid sauth plan of a new kind replaces the old kind; the
            // response is handled by the newest plan only.
            const h55Block = innerSrc.slice(innerSrc.indexOf("h55: {"));
            const signKey = h55Block.match(/sign_key:\s*"([^"]+)"/)![1];
            const scen = box.makeScenario({
                state: {
                    panelGame: "h55",
                    redirectGame: "h55",
                    qrRemember: false,
                    games: { h55: gameState("h55") },
                },
            });
            const sauthReq = async () => {
                const body = JSON.stringify({
                    gameid: "h55",
                    platform: "ios",
                    login_channel: "netease",
                    sdkuid: "u1",
                    sessionid: "sess1",
                    app_channel: "app_store",
                    udid: "ud1",
                    deviceid: "dev1",
                });
                const sign = crypto
                    .createHmac("sha256", signKey)
                    .update("POST/h55/sdk/uni_sauth" + body)
                    .digest("hex");
                return scen.raw(
                    "POST",
                    "https://mgbsdk.matrix.netease.com/h55/sdk/uni_sauth",
                    [
                        ["Content-Type", "application/json"],
                        ["X-Client-Sign", sign],
                    ],
                    new Uint8Array(Buffer.from(body)),
                );
            };
            await sauthReq(); // ios mode -> ios_reset plan uid=u1
            const planKey = "netease_ios_all_channels_plan_h55";
            let plans = JSON.parse(String(decryptStored(scen.disk, planKey))).plans;
            assert.deepEqual(
                plans.map((p: Record<string, unknown>) => p.kind),
                ["ios_reset"],
            );
            assert.equal((await scen.api("mode", { game: "h55", id: "official" })).status, 200);
            await sauthReq(); // official plan same uid must evict ios_reset
            plans = JSON.parse(String(decryptStored(scen.disk, planKey))).plans;
            assert.deepEqual(
                plans.map((p: Record<string, unknown>) => p.kind),
                ["official"],
                "same-uid plan of new kind evicts all older kinds",
            );
            const loginJson = Buffer.from(
                JSON.stringify({ sdkuid: "u1", username: "u1@netease", props: {} }),
            ).toString("base64");
            const respCtx = {
                phase: "response",
                method: "POST",
                url: "https://mgbsdk.matrix.netease.com/h55/sdk/uni_sauth",
                originalUrl: "https://mgbsdk.matrix.netease.com/h55/sdk/uni_sauth",
                status: 200,
                headers: [["Content-Type", "application/json"]],
                body: new Uint8Array(
                    Buffer.from(JSON.stringify({ code: 200, unisdk_login_json: loginJson })),
                ),
            };
            await scen.run(respCtx);
            const out = JSON.parse(Buffer.from(respCtx.body).toString("utf8"));
            const props = JSON.parse(
                Buffer.from(out.unisdk_login_json, "base64").toString("utf8"),
            ).props;
            assert.equal(props.PLATFORM, "ad", "official plan handles response, not ios_reset");
            assert.ok(props.SAUTH_JSON, "official plan backfills SAUTH_JSON");
        }
    });

    it("H3: channel-mode sauth with bad sign / corrupt state fails closed", async () => {
        const box = createHarnessBox();
        {
            // H3: channel-mode sauth with bad sign / corrupt state fails closed
            // with a synthetic error; ios mode passes through; exchange proxy
            // failure is a synthetic 502, never a silent passthrough.
            const channelScen = box.makeScenario({
                state: credState("ma75", "4399com", {
                    uid: "u1",
                    state: "s1",
                    nick: "N",
                    updatedAt: Date.now(),
                }),
            });
            const badSign = await channelScen.raw(
                "POST",
                "https://mgbsdk.matrix.netease.com/ma75/sdk/uni_sauth",
                [
                    ["Content-Type", "application/json"],
                    ["X-Client-Sign", "0".repeat(64)],
                ],
                new Uint8Array(
                    Buffer.from(
                        JSON.stringify({
                            gameid: "ma75",
                            platform: "ios",
                            login_channel: "netease",
                            sdkuid: "u1",
                        }),
                    ),
                ),
            );
            assert.equal(badSign.type, "respond", "channel sauth must not pass through");
            assert.equal(badSign.r.status, 400);

            const iosScen = box.makeScenario({
                state: { panelGame: "ma75", games: { ma75: gameState("ma75") } },
            });
            const iosBad = await iosScen.raw(
                "POST",
                "https://mgbsdk.matrix.netease.com/ma75/sdk/uni_sauth",
                [
                    ["Content-Type", "application/json"],
                    ["X-Client-Sign", "0".repeat(64)],
                ],
                new Uint8Array(
                    Buffer.from(
                        JSON.stringify({
                            gameid: "ma75",
                            platform: "ios",
                            login_channel: "netease",
                            sdkuid: "u1",
                        }),
                    ),
                ),
            );
            assert.equal(iosBad.type, "done", "explicit ios mode may pass through");

            const exchScen = box.makeScenario({
                responder: async () => {
                    throw new Error("upstream down");
                },
            });
            const exch = await exchScen.raw(
                "POST",
                "https://service.mkey.163.com/mpay/api/users/login/qrcode/exchange_token",
                [["Content-Type", "application/x-www-form-urlencoded"]],
                new Uint8Array(Buffer.from("code=plain")),
            );
            assert.equal(exch.type, "respond");
            assert.equal(exch.r.status, 502, "exchange failure synthesizes 502");

            // M5: undecodable panel/sauth bodies are 400, not processed as empty.
            const invalidPanel = await channelScen.raw(
                "POST",
                "https://mgbsdk.matrix.netease.com/netease-panel/api/mode",
                [
                    ["Origin", "https://mgbsdk.matrix.netease.com"],
                    ["X-Panel-Token", SCEN_TOKEN],
                    ["Content-Type", "application/json"],
                ],
                new Uint8Array([0xff, 0xfe, 0xfd]),
            );
            assert.equal(invalidPanel.r.status, 400);
            assert.equal(
                JSON.parse(String(String(invalidPanel!.r!.body))).error,
                "invalid_body_encoding",
            );
        }
    });

    it("Store mock itself: separate keyspaces, independent 1 MiB caps, set throws over cap and leaves the previous value intact (no masking).", async () => {
        const box = createHarnessBox();
        {
            const disk = new Map(),
                mem = new Map();
            const f = makeStoreFacade(disk, mem);
            f.set("k", "disk-v", true);
            assert.equal(
                f.getString("k", false),
                undefined,
                "onDisk and memory keyspaces are separate",
            );
            f.set("k", "mem-v", false);
            assert.equal(f.getString("k", true), "disk-v");
            assert.equal(f.getString("k", false), "mem-v");
            assert.throws(() => f.set("big", "x".repeat(STORE_CAP_BYTES), true), /cap exceeded/);
            assert.ok(!disk.has("big"), "rejected over-cap write must not land");
            f.set("a", "x".repeat(600000), true);
            f.set("a", "y".repeat(600000), true); // replacement, not addition
            assert.throws(() => f.set("a", "z".repeat(STORE_CAP_BYTES), true), /cap exceeded/);
            assert.ok(disk.get("a")!.startsWith("y"), "failed replacement keeps previous value");
            f.delete("a", true);
            f.set("b", "x".repeat(STORE_CAP_BYTES - storeBytes(disk) - 1), true); // exactly at cap
            assert.equal(storeBytes(disk), STORE_CAP_BYTES);
            f.set("still-ok", "1", false); // memory backing has its own cap
            assert.equal(f.getString("still-ok", false), "1");
            assert.deepEqual(f.keys(true).sort(), ["b", "k"]);
            assert.deepEqual(f.keys(false).sort(), ["k", "still-ok"]);
        }
    });

    it("Quota pressure surfaces as failure, never fake success: token rotation and state save fail loudly when the onDisk scope is full, while the i", async () => {
        const box = createHarnessBox();
        {
            const fillTo = (leave: number) => (disk: Map<string, string>) => {
                disk.set("filler", "x".repeat(STORE_CAP_BYTES - storeBytes(disk) - leave));
            };
            const expiredToken = box.makeScenario({
                diskSeed: (disk) => {
                    disk.set(
                        TOKEN_KEY,
                        JSON.stringify({
                            cur: SCEN_TOKEN,
                            prev: "",
                            issuedAt: Date.now() - 5 * 3600 * 1000,
                            prevUntil: 0,
                        }),
                    );
                    fillTo(10)(disk);
                },
            });
            const panelFull = await expiredToken.raw(
                "GET",
                "https://mgbsdk.matrix.netease.com/netease-panel",
            );
            assert.equal(
                panelFull.r.status,
                500,
                "panel token persist failure must not fake success",
            );

            const seeded = JSON.stringify(
                credState("ma75", "4399com", {
                    uid: "u1",
                    state: "s1",
                    nick: "n",
                    updatedAt: Date.now(),
                }),
            );
            const saveFull = box.makeScenario({ state: seeded, diskSeed: fillTo(10) });
            const modeFull = await saveFull.api("mode", { game: "ma75", id: "ios" });
            assert.equal(modeFull.status, 500, "state save over quota must report failure");
            assert.equal(
                saveFull.disk.get(STATE_KEY),
                seeded,
                "failed save leaves stored state untouched",
            );

            const proxyFull = box.makeScenario({ diskSeed: fillTo(10) });
            const ex = await proxyFull.raw(
                "POST",
                "https://service.mkey.163.com/mpay/api/users/login/qrcode/exchange_token",
                [["Content-Type", "application/x-www-form-urlencoded"]],
                new Uint8Array(Buffer.from("uuid=disk-full")),
            );
            assert.equal(ex.r.status, 200, "in-memory claim/proxy unaffected by full onDisk scope");
            assert.equal(box.httpCalls.length, 1);
        }
    });

    it("State/backup budget: each <=400,000 stored bytes so state+backup+aux fits the 1 MiB scope; oversized legacy backup is dropped, oversized pre", async () => {
        const box = createHarnessBox();
        {
            const bigNick = "n".repeat(140000); // creds+accounts duplicate it: ~373k stored
            const scen = box.makeScenario({
                state: credState("ma75", "4399com", {
                    uid: "u1",
                    state: "s1",
                    nick: bigNick,
                    updatedAt: Date.now(),
                }),
            });
            assert.equal((await scen.api("mode", { game: "ma75", id: "ios" })).status, 200);
            assert.ok(scen.disk.get(STATE_KEY)!.startsWith("enc1:"));
            assert.ok(
                scen.disk.get(STATE_KEY)!.length <= 400000,
                `state stored ${scen.disk.get(STATE_KEY)!.length} > 400000 budget`,
            );
            assert.equal((await scen.api("mode", { game: "ma75", id: "official" })).status, 200);
            assert.ok(
                scen.disk.get(BACKUP_KEY)!.length <= 400000,
                `backup stored ${scen.disk.get(BACKUP_KEY)!.length} > 400000 budget`,
            );
            assert.ok(
                storeBytes(scen.disk) <= STORE_CAP_BYTES,
                "state+backup must fit 1 MiB scope",
            );
            assert.equal(
                readState(scen.disk).games.ma75.accounts["4399com"].list[0].cred.nick.length,
                256,
                "oversized display nick is truncated, account survives",
            );
            const pruneStatus = await scen.api("status", { game: "ma75" });
            assert.ok(pruneStatus.json.pruneWarning, "pruning must surface an explicit warning");

            box.warnings.length = 0;
            const hugeCred: Record<string, unknown> = {
                uid: "u1",
                state: "s1",
                nick: "n",
                updatedAt: Date.now(),
            };
            for (let i = 0; i < 60; i++) hugeCred["f" + i] = "x".repeat(8000);
            const hugeSeed = JSON.stringify(credState("ma75", "4399com", hugeCred));
            const huge = box.makeScenario({ state: hugeSeed });
            assert.equal(
                (await huge.api("mode", { game: "ma75", id: "ios" })).status,
                500,
                "state over the 400k budget must be refused, not silently saved over quota",
            );
            assert.equal(huge.disk.get(STATE_KEY), hugeSeed);
            assert.ok(
                box.warnings.some((w) => w.includes("exceeds cap")),
                "oversized state refusal is logged",
            );

            const legacyBackup = box.makeScenario({
                state: credState("ma75", "4399com", {
                    uid: "u1",
                    state: "s1",
                    nick: "n",
                    updatedAt: Date.now(),
                }),
                diskSeed: { [BACKUP_KEY]: "x".repeat(450000) },
            });
            assert.equal((await legacyBackup.api("mode", { game: "ma75", id: "ios" })).status, 200);
            assert.ok(
                legacyBackup.disk.get(BACKUP_KEY)!.length <= 400000,
                "oversized legacy backup must be dropped/replaced within budget",
            );
            assert.ok(storeBytes(legacyBackup.disk) <= STORE_CAP_BYTES);

            const prevOversized = box.makeScenario({
                state: {
                    panelGame: "ma75",
                    junk: "x".repeat(450000),
                    games: { ma75: gameState("ma75") },
                },
            });
            assert.equal(
                (await prevOversized.api("mode", { game: "ma75", id: "official" })).status,
                200,
                "main save succeeds even when previous state is too big to back up",
            );
            assert.ok(
                !prevOversized.disk.has(BACKUP_KEY),
                "oversized previous state must not be written as backup over budget",
            );
            assert.ok(prevOversized.disk.get(STATE_KEY)!.length <= 400000);
        }
    });

    it("Aux index cleanup: expired rate/once/claim/transient keys are deleted and rate/once are capped (64/96, earliest-expiry evicted) on register,", async () => {
        const box = createHarnessBox();
        {
            const now = Date.now();
            const scen = box.makeScenario({
                state: credState("ma75", "m233", { m233Uuid: "u233", nick: "n", updatedAt: now }),
                diskSeed: (disk) => {
                    const idx: {
                        rate: [string, number][];
                        once: [string, number][];
                        claim: [string, number][];
                        transient: [string, number][];
                    } = { rate: [], once: [], claim: [], transient: [] };
                    const auxKey = (kind: unknown, i: unknown) =>
                        `netease_${kind}_` + String(i).padStart(40, "0");
                    for (let i = 0; i < 70; i++) {
                        const k = auxKey("rate", i);
                        disk.set(k, "1");
                        idx.rate.push([k, now + (i + 1) * 1000]);
                    }
                    for (let i = 0; i < 100; i++) {
                        const k = auxKey("once", i);
                        disk.set(k, "1");
                        idx.once.push([k, now + (i + 1) * 1000]);
                    }
                    for (const kind of ["rate", "once", "claim"]) {
                        const k = auxKey(kind, 999);
                        disk.set(k, "1");
                        idx[kind as keyof typeof idx].push([k, now - 1000]);
                    }
                    disk.set("netease_ios_all_channels_plan_ma75", "1");
                    idx.transient.push(["netease_ios_all_channels_plan_ma75", now - 1000]);
                    // Polluted index entries must never delete arbitrary store keys.
                    idx.rate.push([STATE_KEY, now - 1000]);
                    idx.claim.push([TOKEN_KEY, now - 1000]);
                    for (let i = 0; i < 3; i++) {
                        const k = auxKey("claim", 500 + i);
                        disk.set(k, "1");
                        idx.claim.push([k, now + 60000]);
                    }
                    disk.set(AUX_KEY, JSON.stringify(idx));
                },
                responder: async () =>
                    jsonHttp(200, { code: 200, data: { verificationToken: "vt-aux" } }),
            });
            const verify = await scen.api("m233/captcha/verify", {
                game: "ma75",
                token: "tok-aux",
                x: 12,
            });
            assert.equal(verify.json.ok, true, JSON.stringify(verify.json));
            const idx = JSON.parse(String(scen.disk.get(AUX_KEY)));
            assert.ok(idx.rate.length <= 64, `rate index ${idx.rate.length} > 64 cap`);
            assert.ok(idx.once.length <= 96, `once index ${idx.once.length} > 96 cap`);
            for (const kind of ["rate", "once", "claim"]) {
                assert.ok(
                    !scen.disk.has(`netease_${kind}_` + "999".padStart(40, "0")),
                    `expired ${kind} key must be deleted`,
                );
            }
            assert.ok(
                !scen.disk.has("netease_ios_all_channels_plan_ma75"),
                "expired transient plan key must be deleted",
            );
            assert.ok(scen.disk.has(STATE_KEY), "polluted aux index must not delete state");
            assert.ok(scen.disk.has(TOKEN_KEY), "polluted aux index must not delete panel token");
            assert.ok(
                !scen.disk.has("netease_rate_" + "0".padStart(40, "0")),
                "earliest-expiry rate keys evicted first",
            );
            assert.ok(
                scen.disk.has("netease_rate_" + "69".padStart(40, "0")),
                "latest rate keys kept",
            );
            assert.ok(
                !scen.disk.has("netease_once_" + "0".padStart(40, "0")),
                "earliest-expiry once keys evicted first",
            );
            assert.ok(
                scen.disk.has("netease_once_" + "99".padStart(40, "0")),
                "latest once keys kept",
            );
            assert.ok(
                scen.disk.has("netease_claim_" + "500".padStart(40, "0")),
                "live claim keys are not evicted",
            );
            assert.ok(storeBytes(scen.disk) <= STORE_CAP_BYTES);
        }
    });

    it("panelGame persistence: POST /api/game stores the selection, status without a game restores it (also after restart), and an explicit ?game= s", async () => {
        const box = createHarnessBox();
        {
            const scen = box.makeScenario({
                state: {
                    panelGame: "ma75",
                    redirectGame: "ma75",
                    qrRemember: false,
                    games: { ma75: gameState("ma75"), g37: gameState("g37") },
                },
            });
            const switched = await scen.api("game", { game: "g37" });
            assert.equal(switched.status, 200);
            assert.equal(switched.json.gameId, "g37");
            assert.equal(switched.json.panelGame, "g37");
            assert.equal(readState(scen.disk).panelGame, "g37", "panelGame must persist in state");
            assert.equal(
                (await scen.api("status")).json.gameId,
                "g37",
                "status without game restores panelGame",
            );
            const explicit = await scen.api("status?game=ma75");
            assert.equal(explicit.json.gameId, "ma75");
            assert.equal(
                explicit.json.panelGame,
                "g37",
                "explicit status view must not overwrite panelGame",
            );
            assert.equal((await scen.api("status")).json.gameId, "g37");
            const restarted = box.makeRuntime(scen.disk, scen.params); // fresh memory backing
            const afterRestart = await restarted({
                phase: "request",
                method: "POST",
                url: "https://mgbsdk.matrix.netease.com/netease-panel/api/status",
                originalUrl: "https://mgbsdk.matrix.netease.com/netease-panel/api/status",
                status: null,
                headers: [
                    ["Origin", "https://mgbsdk.matrix.netease.com"],
                    ["X-Panel-Token", SCEN_TOKEN],
                ],
                body: new Uint8Array(0),
            });
            assert.equal(
                JSON.parse(String(String(afterRestart!.r!.body))).gameId,
                "g37",
                "panelGame survives extension restart",
            );
            assert.equal((await scen.api("game", { game: "nope" })).status, 400);
        }
    });

    it("Reset: POST /api/state/reset (auth + confirm=1) clears everything including encryption key and panel token, so corrupt state/key deadlocks a", async () => {
        const box = createHarnessBox();
        {
            const scen = box.makeScenario({
                state: credState("ma75", "4399com", {
                    uid: "u1",
                    state: "s1",
                    nick: "n",
                    updatedAt: Date.now(),
                }),
                diskSeed: (disk) => {
                    disk.set(BACKUP_KEY, "enc1:backup");
                    disk.set(ENC_KEY, Buffer.alloc(32, 7).toString("base64"));
                    disk.set("netease_rate_" + "1".padStart(40, "0"), "1");
                    disk.set("netease_once_" + "1".padStart(40, "0"), "1");
                    disk.set("netease_claim_" + "1".padStart(40, "0"), "1");
                    disk.set(
                        AUX_KEY,
                        JSON.stringify({
                            rate: [["netease_rate_" + "1".padStart(40, "0"), Date.now() + 60000]],
                            once: [["netease_once_" + "1".padStart(40, "0"), Date.now() + 60000]],
                            claim: [["netease_claim_" + "1".padStart(40, "0"), Date.now() + 60000]],
                            transient: [],
                        }),
                    );
                    for (const gid of ["ma75", "g66", "h55", "g37", "u5", "ma78"]) {
                        disk.set(`netease_ios_all_channels_plan_${gid}`, "enc1:plan");
                    }
                    disk.set("netease_ios_all_channels_bridge_exch", "enc1:bridge");
                },
            });
            assert.equal(
                (await scen.api("state/reset", {})).status,
                400,
                "reset requires confirm=1",
            );
            assert.ok(scen.disk.has(STATE_KEY), "unconfirmed reset must not clear state");
            const getReset = await scen.raw(
                "GET",
                "https://mgbsdk.matrix.netease.com/netease-panel/api/state/reset?confirm=1",
                [
                    ["Origin", "https://mgbsdk.matrix.netease.com"],
                    ["X-Panel-Token", SCEN_TOKEN],
                ],
            );
            assert.equal(getReset.r.status, 405, "reset is POST-only");
            const unauthReset = await scen.raw(
                "POST",
                "https://mgbsdk.matrix.netease.com/netease-panel/api/state/reset",
                [["Origin", "https://mgbsdk.matrix.netease.com"]],
                new Uint8Array(Buffer.from(JSON.stringify({ confirm: "1" }))),
            );
            assert.equal(unauthReset.r.status, 401, "reset requires panel token");
            const renderedHtml = (
                await scen.raw("GET", "https://mgbsdk.matrix.netease.com/netease-panel")
            ).r.body;
            assert.ok(
                renderedHtml.includes('id="resetBtn"') && renderedHtml.includes("清除全部登录数据"),
                "panel must expose the reset entry (通用设置)",
            );
            const reset = await scen.api("state/reset", { confirm: "1" });
            assert.equal(reset.status, 200, JSON.stringify(reset.json));
            assert.equal(reset.json.ok, true);
            assert.deepEqual(
                [...scen.disk.keys()],
                ["netease_state_epoch_v1"],
                `reset clears all but the monotonic epoch key, left: ${[...scen.disk.keys()]}`,
            );
            const panel = await scen.raw("GET", "https://mgbsdk.matrix.netease.com/netease-panel");
            assert.equal(panel.r.status, 200);
            const newToken = panel.r.body.match(/(?:const|var) TOKEN\s*=\s*"([^"]+)"/)?.[1];
            assert.ok(newToken && newToken !== SCEN_TOKEN, "reset rotates panel token");
            assert.equal(
                (await scen.api("status")).status,
                401,
                "old panel token invalid after reset",
            );
            const fresh = await scen.raw(
                "POST",
                "https://mgbsdk.matrix.netease.com/netease-panel/api/status",
                [
                    ["Origin", "https://mgbsdk.matrix.netease.com"],
                    ["X-Panel-Token", newToken],
                ],
            );
            const freshJson = JSON.parse(String(String(fresh!.r!.body)));
            assert.equal(freshJson.panelGame, "ma75");
            assert.equal(
                freshJson.modes.find((m: Record<string, unknown>) => m.id === "4399com").loggedIn,
                false,
                "credentials are gone after reset",
            );
        }
    });

    it("Export/import backup: password-encrypted (PBKDF2-HMAC-SHA256 + AES-256-GCM) text backup survives module deletion (fresh store = reinstall / ", async () => {
        const box = createHarnessBox();
        {
            const secret = "refresh-secret-do-not-leak";
            const seeded = credState(
                "ma75",
                "4399com",
                { uid: "u1", state: secret, nick: "n", updatedAt: Date.now() },
                { qrRemember: true },
            );
            seeded.games.ma75.pendingQr = { bilibili_sdk: { createdAt: Date.now(), sid: "x" } };
            const scen = box.makeScenario({ state: seeded });
            const renderedHtml = (
                await scen.raw("GET", "https://mgbsdk.matrix.netease.com/netease-panel")
            ).r.body;
            assert.ok(
                renderedHtml.includes('id="backupExportBtn"') &&
                    renderedHtml.includes('id="backupImportBtn"') &&
                    renderedHtml.includes("删模块会清全部凭证"),
                "panel must expose backup entry with delete-module warning",
            );
            // short password rejected; unauthenticated export rejected
            assert.equal((await scen.api("backup/export", { password: "short" })).status, 400);
            const unauthExport = await scen.raw(
                "POST",
                "https://mgbsdk.matrix.netease.com/netease-panel/api/backup/export",
                [["Origin", "https://mgbsdk.matrix.netease.com"]],
                new Uint8Array(Buffer.from(JSON.stringify({ password: "correct horse battery" }))),
            );
            assert.equal(unauthExport.r.status, 401, "backup export requires panel token");
            const exp = await scen.api("backup/export", { password: "correct horse battery" });
            assert.equal(exp.status, 200, JSON.stringify(exp.json));
            assert.equal(exp.json.ok, true);
            assert.equal(exp.json.accountCount, 1);
            const backupText = String(exp.json.backup);
            assert.ok(
                !backupText.includes(secret) && !backupText.includes('"u1"'),
                "backup must not contain plaintext credentials",
            );
            const envObj = JSON.parse(backupText);
            assert.equal(envObj.magic, "netease-anywhere-backup");
            assert.equal(envObj.kdf, "PBKDF2-HMAC-SHA256");
            assert.ok(envObj.iterations >= 100000, "KDF iterations too low");
            // independent decrypt with node crypto proves the format/KDF/AAD
            {
                const key = crypto.pbkdf2Sync(
                    "correct horse battery",
                    Buffer.from(envObj.salt, "base64"),
                    envObj.iterations,
                    32,
                    "sha256",
                );
                const decipher = crypto.createDecipheriv(
                    "aes-256-gcm",
                    key,
                    Buffer.from(envObj.nonce, "base64"),
                );
                decipher.setAAD(
                    Buffer.from(
                        `netease-anywhere-backup|v1|PBKDF2-HMAC-SHA256|${envObj.iterations}|${envObj.salt}|AES-256-GCM`,
                    ),
                );
                decipher.setAuthTag(Buffer.from(envObj.tag, "base64"));
                const inner = JSON.parse(
                    Buffer.concat([
                        decipher.update(Buffer.from(envObj.ciphertext, "base64")),
                        decipher.final(),
                    ]).toString("utf8"),
                );
                assert.equal(inner.state.games.ma75.creds["4399com"].state, secret);
                assert.deepEqual(
                    inner.state.games.ma75.pendingQr,
                    {},
                    "in-flight pending must not enter the backup",
                );
                assert.equal(inner.state.qrRemember, true);
            }
            // fresh store = deleted module reinstalled / new device: import restores
            const fresh = box.makeScenario({});
            assert.equal(
                (
                    await fresh.api("backup/import", {
                        backup: backupText,
                        password: "correct horse battery",
                    })
                ).status,
                400,
                "import requires confirm=1",
            );
            const wrongPw = await fresh.api("backup/import", {
                backup: backupText,
                password: "wrong password!",
                confirm: "1",
            });
            assert.equal(wrongPw.status, 400);
            assert.equal(wrongPw.json.error, "backup_password_or_corrupt");
            assert.ok(!fresh.disk.has(STATE_KEY), "wrong password must not write state");
            const tampered = JSON.stringify({ ...envObj, iterations: 50000 });
            assert.equal(
                (
                    await fresh.api("backup/import", {
                        backup: tampered,
                        password: "correct horse battery",
                        confirm: "1",
                    })
                ).status,
                400,
                "tampered KDF header must fail AAD verification",
            );
            assert.ok(!fresh.disk.has(STATE_KEY), "tampered backup must not write state");
            const imp = await fresh.api("backup/import", {
                backup: backupText,
                password: "correct horse battery",
                confirm: "1",
            });
            assert.equal(imp.status, 200, JSON.stringify(imp.json));
            assert.equal(imp.json.accountCount, 1);
            const restored = readState(fresh.disk);
            assert.equal(
                restored.games.ma75.creds["4399com"].state,
                secret,
                "imported credential must survive in the new store",
            );
            assert.equal(restored.qrRemember, true);
            const stAfter = await fresh.api("status");
            assert.equal(
                (stAfter.json.modes as unknown as { id: string; loggedIn: boolean }[]).find(
                    (m) => m.id === "4399com",
                )!.loggedIn,
                true,
            );
            // import overwrites existing different data wholesale
            const other = box.makeScenario({
                state: credState("g37", "4399com", {
                    uid: "other",
                    state: "other-secret",
                    nick: "o",
                    updatedAt: Date.now(),
                }),
            });
            assert.equal(
                (
                    await other.api("backup/import", {
                        backup: backupText,
                        password: "correct horse battery",
                        confirm: "1",
                    })
                ).status,
                200,
            );
            const overwritten = readState(other.disk);
            assert.equal(overwritten.games.ma75.creds["4399com"].state, secret);
            assert.ok(!overwritten.games.g37, "import replaces, not merges");
            // corrupt state + corrupt key: export refuses, import recovers
            const broken = box.makeScenario({
                state: "enc1:broken.broken.broken",
                diskSeed: { [ENC_KEY]: "!!!not-base64-key!!!" },
            });
            assert.equal(
                (await broken.api("backup/export", { password: "correct horse battery" })).status,
                409,
                "corrupt state must not export as empty backup",
            );
            const recovered = await broken.api("backup/import", {
                backup: backupText,
                password: "correct horse battery",
                confirm: "1",
            });
            assert.equal(recovered.status, 200, JSON.stringify(recovered.json));
            assert.equal(
                readState(broken.disk).games.ma75.creds["4399com"].state,
                secret,
                "import must recover corrupt state/key",
            );
            // garbage input rejected without touching data
            const before = broken.disk.get(STATE_KEY);
            assert.equal(
                (
                    await broken.api("backup/import", {
                        backup: "not a backup",
                        password: "correct horse battery",
                        confirm: "1",
                    })
                ).status,
                400,
            );
            assert.equal(broken.disk.get(STATE_KEY), before);
        }
    });

    it("Concurrent duplicate mutation: exactly one runs, the other gets 409; after completion the same request succeeds again (claim released).", async () => {
        const box = createHarnessBox();
        {
            const scen = box.makeScenario({
                state: {
                    panelGame: "ma75",
                    games: { ma75: gameState("ma75") },
                },
            });
            const runB = box.makeRuntime(scen.disk, scen.params, scen.mem);
            const modeCtx = () => ({
                phase: "request",
                method: "POST",
                url: "https://mgbsdk.matrix.netease.com/netease-panel/api/mode",
                originalUrl: "https://mgbsdk.matrix.netease.com/netease-panel/api/mode",
                status: null,
                headers: [
                    ["Origin", "https://mgbsdk.matrix.netease.com"],
                    ["X-Panel-Token", SCEN_TOKEN],
                    ["Content-Type", "application/json"],
                ],
                body: new Uint8Array(Buffer.from(JSON.stringify({ game: "ma75", id: "official" }))),
            });
            const [a, b] = await Promise.all([scen.run(modeCtx()), runB(modeCtx())]);
            assert.deepEqual(
                [a.r.status, b.r.status].sort(),
                [200, 409],
                "concurrent identical mutation: one 200, one 409",
            );
            const dup = [a, b].find((r) => r.r.status === 409);
            assert.equal(JSON.parse(String(String(dup!.r!.body))).error, "duplicate_request");
            assert.equal(
                (await scen.api("mode", { game: "ma75", id: "official" })).status,
                200,
                "sequential repeat after completion is not blocked",
            );
        }
    });

    it("singleFlight prepare/verify: colliding with another context's persistent prepare claim waits for it to clear instead of failing busy, then p", async () => {
        const box = createHarnessBox();
        {
            const claimKey =
                "netease_claim_" +
                crypto
                    .createHash("sha256")
                    .update("prepare:ma75:bilibili_sdk")
                    .digest("hex")
                    .slice(0, 40);
            const scen = box.makeScenario({
                state: credState("ma75", "bilibili_sdk", {
                    uid: "b1",
                    accessKey: "ak1",
                    nick: "B",
                    expires: Math.floor(Date.now() / 1000) + 86400,
                    updatedAt: Date.now(),
                }),
                diskSeed: {
                    [claimKey]: JSON.stringify({ owner: "other-context", exp: Date.now() + 600 }),
                },
                responder: async (req) => {
                    assert.ok(req.url.includes("/api/pcg/auto.login"), req.url);
                    return jsonHttp(200, { code: 0, uid: "b1", access_key: "ak2", uname: "B" });
                },
            });
            const started = Date.now();
            const verify = await scen.api("verify?game=ma75&ch=bilibili_sdk");
            assert.equal(verify.status, 200);
            assert.equal(
                verify.json.status,
                "valid",
                `verify colliding with prepare claim must wait and succeed, got ${JSON.stringify(verify.json)}`,
            );
            assert.ok(Date.now() - started >= 500, "verify actually waited for the claim");
            assert.equal(box.httpCalls.length, 1, "prepare runs once after claim clears");
        }
    });
});
