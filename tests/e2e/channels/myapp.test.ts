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

describe("myapp", () => {
    it("QQ get_user_info is a GET with query parameters (verify path), and prepare treats it as non-fatal profile data (local atk window is the gate", async () => {
        const box = createHarnessBox();
        {
            let mode = "ok";
            const scen = box.makeScenario({
                state: credState("ma75", "myapp_qq", {
                    openid: "qq1",
                    atk: "atk1",
                    rtk: "",
                    atkExpire: 7200,
                    issuedAt: Math.floor(Date.now() / 1000),
                    nick: "Q",
                    updatedAt: Date.now(),
                }),
                responder: async (req) => {
                    const u = new URL(req.url);
                    assert.equal(u.origin + u.pathname, "https://graph.qq.com/user/get_user_info");
                    assert.equal(req.method, "GET", "get_user_info must be GET, not POST");
                    assert.equal(req.body, undefined);
                    assert.equal(u.searchParams.get("access_token"), "atk1");
                    assert.ok(u.searchParams.get("oauth_consumer_key"));
                    assert.equal(u.searchParams.get("openid"), "qq1");
                    return mode === "503"
                        ? jsonHttp(503, { ret: -1 })
                        : jsonHttp(200, { ret: 0, nickname: "Q" });
                },
            });
            const verify = await scen.api("verify?game=ma75&ch=myapp_qq");
            assert.equal(verify.json.status, "valid");
            assert.equal(verify.json.diag, "qq_info_ok");
            mode = "503";
            assert.equal(
                (await scen.api("verify?game=ma75&ch=myapp_qq")).json.status,
                "network_error",
            );
            assert.ok(
                innerSrc.includes("QQ 授权回调暂时解析失败，正在重试，二维码未失效") &&
                    innerSrc.includes("QQ 换票暂时失败，正在重试，二维码未失效"),
                "QQ QR poll transient failures must keep the code (network_error)",
            );
            const qqPrepare = innerSrc.slice(
                innerSrc.indexOf("async function prepareMyAppQqSession"),
            );
            assert.ok(
                qqPrepare.includes("qq_cached_unverified") &&
                    qqPrepare.includes('"https://graph.qq.com/user/get_user_info?"') &&
                    qqPrepare.includes('"GET"'),
                "QQ prepare must keep get_user_info GET and non-fatal (cached_unverified)",
            );

            const wxStart = box.makeScenario({
                state: { panelGame: "ma75", games: { ma75: gameState("ma75") } },
                responder: async (req) => {
                    if (req.url.includes("wx_scan_code_login")) {
                        assert.equal(
                            new URL(req.url).searchParams.get("scope"),
                            "snsapi_userinfo,snsapi_friend,snsapi_message",
                            "WeChat scope must match upstream",
                        );
                        return jsonHttp(200, { ret: 0, appid: "wx", scope: "snsapi_userinfo" });
                    }
                    assert.ok(
                        req.url.includes("open.weixin.qq.com/connect/sdk/qrconnect"),
                        req.url,
                    );
                    return jsonHttp(200, { uuid: "wx-uuid", qrcode: { qrcodebase64: "aGVsbG8=" } });
                },
            });
            const wxRes = await wxStart.api("qr/start", { game: "ma75", ch: "myapp" });
            assert.equal(wxRes.json.ok, true, JSON.stringify(wxRes.json));

            const qqStart = box.makeScenario({
                state: { panelGame: "ma75", games: { ma75: gameState("ma75") } },
                responder: async (req) => {
                    assert.equal(
                        new URL(req.url).searchParams.get("scope"),
                        "all",
                        "QQ scope must match upstream (all)",
                    );
                    return {
                        status: 200,
                        headers: [["Content-Type", "text/html"]],
                        body: new Uint8Array(Buffer.from("<html>no xlogin</html>")),
                    };
                },
            });
            const qqRes = await qqStart.api("qr/start", { game: "ma75", ch: "myapp_qq" });
            assert.equal(qqRes.json.ok, false, "QQ start without xlogin fails after scope check");
        }
    });

    it("WeChat QR verify transient failure keeps the QR code for retry.", async () => {
        const box = createHarnessBox();
        {
            let verifyMode = "503";
            const scen = box.makeScenario({
                state: pendingState("ma75", "myapp", {
                    uuid: "wx-uuid",
                    sid: "wx-sid",
                    ts: String(Date.now()),
                    sig: "sig",
                    createdAt: Date.now(),
                }),
                responder: async (req) => {
                    if (req.url.includes("long.open.weixin.qq.com")) {
                        return jsonHttp(200, { wx_errcode: "405", wx_code: "wxcode1" });
                    }
                    if (req.url.includes("wx_verify_code")) {
                        if (verifyMode === "503") return jsonHttp(503, { ret: -1 });
                        return jsonHttp(200, {
                            ret: 0,
                            openid: "wx1",
                            atk: "atk1",
                            rtk: "rtk1",
                            atk_expire: 7200,
                        });
                    }
                    assert.ok(req.url.includes("api.weixin.qq.com/sns/userinfo"), req.url);
                    return jsonHttp(200, { nickname: "WX" });
                },
            });
            let poll = await scen.api("qr/poll", { game: "ma75", ch: "myapp", sid: "wx-sid" });
            assert.equal(poll.json.status, "network_error", JSON.stringify(poll.json));
            assert.equal(
                readState(scen.disk).games.ma75.pendingQr.myapp.uuid,
                "wx-uuid",
                "transient verify failure must retain the QR pending",
            );
            verifyMode = "ok";
            poll = await scen.api("qr/poll", { game: "ma75", ch: "myapp", sid: "wx-sid" });
            assert.equal(poll.json.status, "ok", JSON.stringify(poll.json));
        }
    });
});
