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

describe("huawei", () => {
    it("Huawei QR exchange transient failure (503) keeps the QR code for retry instead of burning it; the retry then completes.", async () => {
        const box = createHarnessBox();
        {
            let exchangeMode = "503";
            const scen = box.makeScenario({
                state: pendingState("ma75", "huawei", {
                    sid: "hw-sid",
                    qrToken: "qt1",
                    qrCode: "qc1",
                    cookies: {},
                    createdAt: Date.now(),
                }),
                responder: async (req) => {
                    if (req.url.includes("/DimensionalCode/async")) {
                        return jsonHttp(200, {
                            userID: "hw1",
                            userAccount: "HW",
                            code: "code1",
                            siteID: "1",
                        });
                    }
                    assert.ok(req.url.includes("/AccountServer/IDM/loginByQrCode"), req.url);
                    if (exchangeMode === "503") {
                        return {
                            status: 503,
                            headers: [["Content-Type", "text/html"]],
                            body: new Uint8Array(Buffer.from("<html>busy</html>")),
                        };
                    }
                    return {
                        status: 200,
                        headers: [["Content-Type", "text/html"]],
                        body: new Uint8Array(
                            Buffer.from(
                                "<resp><serviceToken>hw-service-token-123456</serviceToken><nickName>HW</nickName></resp>",
                            ),
                        ),
                    };
                },
            });
            let poll = await scen.api("qr/poll", { game: "ma75", ch: "huawei", sid: "hw-sid" });
            assert.equal(poll.json.status, "network_error", JSON.stringify(poll.json));
            assert.equal(
                readState(scen.disk).games.ma75.pendingQr.huawei.qrToken,
                "qt1",
                "transient exchange failure must retain the QR pending",
            );
            exchangeMode = "ok";
            poll = await scen.api("qr/poll", { game: "ma75", ch: "huawei", sid: "hw-sid" });
            assert.equal(poll.json.status, "ok", JSON.stringify(poll.json));
            const hwDone = readState(scen.disk).games.ma75.pendingQr.huawei;
            assert.equal(hwDone.done, true, "upstream v2.1.6 done cache after success");
            assert.equal(hwDone.sid, "hw-sid");
            assert.equal(hwDone.qrToken, undefined, "done cache carries no QR token");
            poll = await scen.api("qr/poll", { game: "ma75", ch: "huawei", sid: "hw-sid" });
            assert.equal(poll.json.status, "ok", "repeat poll hits done cache, not expired");
        }
    });
});
