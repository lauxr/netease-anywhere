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

describe("bilibili", () => {
    it("Bilibili auto.login: upstream form is POST with parameters in the query and no body; transient 5xx + unexpired cached credential stays valid", async () => {
        const box = createHarnessBox();
        {
            let mode = "ok";
            const scen = box.makeScenario({
                state: credState("ma75", "bilibili_sdk", {
                    uid: "b1",
                    accessKey: "ak1",
                    nick: "B",
                    expires: Math.floor(Date.now() / 1000) + 86400,
                    updatedAt: Date.now(),
                }),
                responder: async (req) => {
                    const u = new URL(req.url);
                    assert.equal(
                        u.origin + u.pathname,
                        "https://wpg-api.biligame.com/api/pcg/auto.login",
                    );
                    assert.equal(req.method, "POST");
                    assert.equal(
                        req.body,
                        undefined,
                        "auto.login parameters belong in query, not body",
                    );
                    assert.equal(u.searchParams.get("access_key"), "ak1");
                    assert.ok(u.searchParams.get("game_id"));
                    assert.ok(u.searchParams.get("sign"));
                    if (mode === "503") return jsonHttp(503, { code: -503 });
                    if (mode === "reject") return jsonHttp(200, { code: 401, message: "invalid" });
                    return jsonHttp(200, { code: 0, uid: "b1", access_key: "ak1", uname: "B" });
                },
            });
            assert.equal((await scen.api("verify?game=ma75&ch=bilibili_sdk")).json.status, "valid");
            mode = "503";
            const biliTransient = await scen.api("verify?game=ma75&ch=bilibili_sdk");
            assert.equal(
                biliTransient.json.status,
                "valid",
                "bilibili transient failure + unexpired cached must not read as expired",
            );
            assert.equal(biliTransient.json.diag, "cached_unverified");
            mode = "reject";
            assert.equal(
                (await scen.api("verify?game=ma75&ch=bilibili_sdk")).json.status,
                "expired",
                "bilibili explicit rejection must fail closed",
            );

            const expiredCred = box.makeScenario({
                state: credState("ma75", "bilibili_sdk", {
                    uid: "b1",
                    accessKey: "ak1",
                    nick: "B",
                    expires: Math.floor(Date.now() / 1000) - 3600,
                    updatedAt: Date.now(),
                }),
                responder: async () => jsonHttp(503, { code: -503 }),
            });
            assert.equal(
                (await expiredCred.api("verify?game=ma75&ch=bilibili_sdk")).json.status,
                "expired",
                "known-expired cached credential must not be revived by transient failure",
            );
        }
    });
});
