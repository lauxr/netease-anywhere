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

describe("honor", () => {
    it("Honor grant: need_grant resets the pending window (createdAt/grantAt = grant moment, 5-minute grant ttl), transient grant-confirm failure ke", async () => {
        const box = createHarnessBox();
        {
            let silentMode = "grant";
            const scen = box.makeScenario({
                state: pendingState("ma75", "honor_sdk", {
                    sid: "hn-sid",
                    qrToken: "qt1",
                    qrCode: "qc1",
                    qrSiteID: "1",
                    cookies: {},
                    createdAt: Date.now() - 9 * 60 * 1000,
                }),
                responder: async (req) => {
                    if (req.url.includes("/DimensionalCode/async")) {
                        return jsonHttp(200, {
                            resultCode: "0",
                            userID: "hn1",
                            code: "c1",
                            siteID: "1",
                            userAccount: "HN",
                        });
                    }
                    if (req.url.includes("/AccountServer/IDM/loginByQrCode")) {
                        return {
                            status: 200,
                            headers: [["Content-Type", "text/html"]],
                            body: new Uint8Array(
                                Buffer.from(
                                    "<resp><serviceToken>hn-service-token-1234567890</serviceToken>" +
                                        "<userID>hn1</userID><nickName>HN</nickName></resp>",
                                ),
                            ),
                        };
                    }
                    if (req.url.includes("/oauth2/v3/silent_token")) {
                        if (silentMode === "grant") return jsonHttp(200, { error: "1301" });
                        if (silentMode === "503") return jsonHttp(503, { error: "busy" });
                        return jsonHttp(200, { code: "oauth1" });
                    }
                    assert.ok(req.url.includes("/aggregate/login"), req.url);
                    return jsonHttp(200, {
                        errorCode: 0,
                        loginData: {
                            unionToken: { openId: "hn1", token: "ut1" },
                            displayName: "HN",
                        },
                    });
                },
            });
            const before = Date.now();
            let poll = await scen.api("qr/poll", { game: "ma75", ch: "honor_sdk", sid: "hn-sid" });
            assert.equal(poll.json.status, "need_grant", JSON.stringify(poll.json));
            const grantPend = readState(scen.disk).games.ma75.pendingQr.honor_sdk;
            assert.equal(grantPend.stage, "grant");
            assert.equal(grantPend.sid, "hn-sid");
            assert.ok(
                Number(grantPend.grantAt) >= before && Number(grantPend.createdAt) >= before,
                "grant resets createdAt/grantAt so the QR ttl does not truncate the grant window",
            );
            // upstream v2.1.6: plain poll during grant window returns need_grant
            // again (tab-switch resume), not expired
            poll = await scen.api("qr/poll", { game: "ma75", ch: "honor_sdk", sid: "hn-sid" });
            assert.equal(poll.json.status, "need_grant", JSON.stringify(poll.json));
            silentMode = "503";
            poll = await scen.api("qr/poll", {
                game: "ma75",
                ch: "honor_sdk",
                confirm: "1",
                sid: "hn-sid",
            });
            assert.equal(poll.json.status, "network_error", JSON.stringify(poll.json));
            assert.equal(
                readState(scen.disk).games.ma75.pendingQr.honor_sdk.stage,
                "grant",
                "transient grant failure must retain the grant pending",
            );
            silentMode = "ok";
            poll = await scen.api("qr/poll", {
                game: "ma75",
                ch: "honor_sdk",
                confirm: "1",
                sid: "hn-sid",
            });
            assert.equal(poll.json.status, "ok", JSON.stringify(poll.json));
            const hnDone = readState(scen.disk).games.ma75.pendingQr.honor_sdk;
            assert.equal(hnDone.done, true, "upstream v2.1.6 done cache after grant confirm");
            assert.equal(hnDone.sid, "hn-sid");
            poll = await scen.api("qr/poll", { game: "ma75", ch: "honor_sdk", sid: "hn-sid" });
            assert.equal(poll.json.status, "ok", "repeat poll hits done cache, not expired");
        }
    });
});
