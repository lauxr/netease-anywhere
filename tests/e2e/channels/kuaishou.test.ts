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
} from "../../helpers/harness";

const { innerSrc } = readEngineSource();

describe("kuaishou", () => {
    it("Kuaishou expireAt=0: no expiry field means unknown expiry (no invented 6h window) -- transient user_info failure is network_error (not valid", async () => {
        const box = createHarnessBox();
        {
            let mode = "503";
            const scen = box.makeScenario({
                state: credState("u5", "kuaishou_new", {
                    gameId: "ks1",
                    gameToken: "gt1",
                    refreshToken: "",
                    gameTokenExpireAt: 0,
                    nick: "KS",
                    updatedAt: Date.now(),
                }),
                responder: async (req) => {
                    assert.ok(req.url.includes("/game/user_info"), req.url);
                    return mode === "503"
                        ? jsonHttp(503, { result: -1 })
                        : jsonHttp(200, {
                              result: 1,
                              user_name: "KS",
                              certificated: true,
                              adult: true,
                          });
                },
            });
            let verify = await scen.api("verify?game=u5&ch=kuaishou_new");
            assert.equal(
                verify.json.status,
                "network_error",
                `expireAt=0 transient failure must not read as valid/expired: ${JSON.stringify(verify.json)}`,
            );
            mode = "ok";
            verify = await scen.api("verify?game=u5&ch=kuaishou_new");
            assert.equal(verify.json.status, "valid");
            assert.equal(verify.json.diag, "kuaishou_info_ok");

            const stale = box.makeScenario({
                state: credState("u5", "kuaishou_new", {
                    gameId: "ks1",
                    gameToken: "gt1",
                    refreshToken: "",
                    gameTokenExpireAt: 0,
                    nick: "KS",
                    updatedAt: Date.now() - 7 * 3600 * 1000,
                }),
                responder: async () => jsonHttp(503, { result: -1 }),
            });
            verify = await stale.api("verify?game=u5&ch=kuaishou_new");
            assert.equal(
                verify.json.status,
                "network_error",
                "expireAt=0 stale + transient error is network_error, not expired",
            );
        }
    });

    it("Kuaishou callback state: present (incl. empty) must match pending, missing state binds via pending + TTL + one-time consumption; the login r", async () => {
        const box = createHarnessBox();
        {
            const scen = box.makeScenario({
                state: {
                    panelGame: "u5",
                    redirectGame: "u5",
                    qrRemember: false,
                    games: { u5: gameState("u5") },
                    pendingKuaishou: { gameId: "u5", state: "ks-state-123", createdAt: Date.now() },
                },
                responder: async (req) => {
                    assert.ok(req.url.includes("/game/login"), req.url);
                    return jsonHttp(200, {
                        result: 1,
                        game_id: "ks1",
                        game_token: "gt1",
                        refresh_token: "rt1",
                        user_info: { user_name: "KS", certificated: true, adult: true },
                    });
                },
            });
            const cb = (qs: unknown) =>
                scen.raw(
                    "GET",
                    `https://mgbsdk.matrix.netease.com/netease-panel/kuaishou/callback/u5?${qs}`,
                    [["Referer", "https://open.kuaishou.com/"]],
                );
            const wrong = await cb("code=abc&state=wrong");
            assert.equal(wrong.r.status, 200);
            assert.ok(String(wrong.r.body).includes("快手授权校验失败"));
            const empty = await cb("code=abc&state=");
            assert.ok(
                String(empty.r.body).includes("快手授权校验失败"),
                "empty state present must not pass as missing",
            );
            assert.equal(box.httpCalls.length, 0, "rejected callbacks must not exchange the code");
            assert.ok(readState(scen.disk).pendingKuaishou, "rejected callbacks keep pending");
            const before = Date.now();
            const ok = await cb("code=abc"); // no state echoed back
            assert.equal(
                ok.r.status,
                302,
                `missing-state callback must succeed: ${String(ok.r.body).slice(0, 120)}`,
            );
            const loc = (ok.r.headers.find(([k]) => k.toLowerCase() === "location") || [])[1] || "";
            assert.ok(loc.includes("msg=kuaishou_ok"), loc);
            const saved = readState(scen.disk);
            assert.equal(saved.pendingKuaishou, null, "pending consumed once on success");
            const ksCred = saved.games.u5.accounts.kuaishou_new.list[0].cred;
            assert.equal(
                ksCred.gameTokenExpireAt,
                0,
                "no expiry fields in login response -> unknown expiry (0), no invented window",
            );
            const replay = await cb("code=abc");
            assert.notEqual(
                replay.r.status,
                302,
                "callback replay without pending must not succeed",
            );
        }
    });
});
