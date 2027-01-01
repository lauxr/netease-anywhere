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

describe("m233", () => {
    it("233 slider: invalid x is rejected before the one-time token is consumed, so the same token can be retried with a valid position. SMS success", async () => {
        const box = createHarnessBox();
        {
            const scen = box.makeScenario({
                state: { panelGame: "ma75", games: { ma75: gameState("ma75") } },
                responder: async (req) => {
                    if (req.url.includes("captcha") || req.body?.includes("points")) {
                        return jsonHttp(200, { code: 200, data: { verificationToken: "vt233" } });
                    }
                    return jsonHttp(200, { code: 200, data: { success: true, length: 6 } });
                },
            });
            for (const badX of [-1, "abc"]) {
                const bad = await scen.api("m233/captcha/verify", {
                    game: "ma75",
                    token: "slider-tok",
                    x: badX,
                });
                assert.equal(bad.json.ok, false);
                assert.ok(
                    String(bad.json.error).includes("滑块位置无效"),
                    JSON.stringify(bad.json),
                );
            }
            assert.equal(
                box.httpCalls.length,
                0,
                "invalid x must not reach upstream or burn the token",
            );
            const good = await scen.api("m233/captcha/verify", {
                game: "ma75",
                token: "slider-tok",
                x: 42,
            });
            assert.equal(good.json.ok, true, JSON.stringify(good.json));
            assert.equal(good.json.verificationToken, "vt233");
            const replay = await scen.api("m233/captcha/verify", {
                game: "ma75",
                token: "slider-tok",
                x: 42,
            });
            assert.equal(replay.json.ok, false, "successful slider token stays consumed");

            const sms1 = await scen.api("m233/send_sms", {
                game: "ma75",
                mobile: "13800138000",
                verificationToken: "vt233",
            });
            assert.equal(sms1.json.ok, true, JSON.stringify(sms1.json));
            // Different number (per-number SMS cooldown), same residual vt:
            const sms2 = await scen.api("m233/send_sms", {
                game: "ma75",
                mobile: "13800138001",
                verificationToken: "vt233",
            });
            assert.equal(
                sms2.json.ok,
                false,
                `vt mark must stay consumed after SMS success: ${JSON.stringify(sms2.json)}`,
            );
        }
    });
});
