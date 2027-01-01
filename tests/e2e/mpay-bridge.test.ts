import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "vitest";
import {
    AUX_KEY,
    BACKUP_KEY,
    createHarnessBox,
    createTestHarness,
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

describe("mpay-bridge", () => {
    it("proxies exchange_token and drops a GET body", async () => {
        const harness = createTestHarness();
        const exRes = await harness.run({
            phase: "request",
            method: "POST",
            url: "https://service.mkey.163.com/mpay/api/users/login/qrcode/exchange_token",
            originalUrl: "https://service.mkey.163.com/mpay/api/users/login/qrcode/exchange_token",
            status: null,
            headers: [["Content-Type", "application/x-www-form-urlencoded"]],
            body: new Uint8Array(Buffer.from("uuid=abc")),
        });
        assert.equal(harness.httpCalls.length, 1);
        assert.equal(exRes.r.headers.filter(([k]) => k.toLowerCase() === "set-cookie").length, 2);

        harness.httpCalls.length = 0;
        await harness.run({
            phase: "request",
            method: "GET",
            url: "https://open.kuaishou.com/oauth2/authorize?client_id=1",
            originalUrl: "https://open.kuaishou.com/oauth2/authorize?client_id=1",
            status: null,
            headers: [],
            body: new Uint8Array([1, 2, 3]),
        });
        assert.equal(harness.httpCalls.length, 1);
        assert.equal(harness.httpCalls[0].redirect, "manual");
        assert.equal(
            harness.httpCalls[0].body,
            undefined,
            "GET requests must not carry a forwarded body",
        );
    });

    it("rewrites phase=1 bodies and proxies the matching phase=0 request", async () => {
        const harness = createTestHarness();
        const { token } = await harness.openPanel();
        const rem = JSON.parse(String((await harness.apiPost(token, "qr_remember?on=1")).r.body));
        assert.equal(rem.qrRemember, true);

        const runResponse = async (url: string, bodyObj: unknown) => {
            harness.httpCalls.length = 0;
            const ctx = {
                phase: "response",
                method: "GET",
                status: 200,
                url,
                originalUrl: url,
                headers: [["Content-Type", "application/json"]],
                body: new Uint8Array(Buffer.from(JSON.stringify(bodyObj))),
            };
            const res = await harness.run(ctx);
            assert.ok(
                res === null || res.type === "done",
                `phase=1 must not respond/exit for ${url}, got ${JSON.stringify(res)}`,
            );
            assert.equal(
                harness.httpCalls.length,
                0,
                `phase=1 must not call Anywhere.http for ${url}`,
            );
            return JSON.parse(Buffer.from(ctx.body).toString("utf8"));
        };

        const cfgPatched = await runResponse(
            "https://service.mkey.163.com/mpay/games/aecfrxodyqaaaajp-g-g37/config",
            { code: 200, game: { config: { modules: { login: {}, "login.qrcode": {} } } } },
        );
        assert.equal(cfgPatched.game.config.qrcode_login_allow_third_party_channel, true);
        assert.equal(cfgPatched.game.config.web_token_persist, true);
        assert.equal(cfgPatched.game.config.modules["login.qrcode"].allow_scan_mobile_qrcode, true);
        assert.equal(cfgPatched.game.config.modules.login.qrcode_select_platform, true);

        const createLoginBody = { code: 200, uuid: "abc-123", query_interval: 5 };
        assert.deepEqual(
            await runResponse(
                "https://service.mkey.163.com/mpay/api/qrcode/create_login?jf_game_id=g37",
                createLoginBody,
            ),
            createLoginBody,
        );
        const queryBody = { code: 200, qrcode: { status: 1, uuid: "abc-123" } };
        assert.deepEqual(
            await runResponse(
                "https://service.mkey.163.com/mpay/api/qrcode/query?uuid=abc-123",
                queryBody,
            ),
            queryBody,
        );
        const sauthBody = { code: 200, user: { id: "u1" } };
        assert.deepEqual(
            await runResponse("https://mgbsdk.matrix.netease.com/ma75/sdk/uni_sauth", sauthBody),
            sauthBody,
        );

        harness.httpCalls.length = 0;
        const createLoginReq = await harness.run({
            phase: "request",
            method: "GET",
            url: "https://service.mkey.163.com/mpay/api/qrcode/create_login?jf_game_id=g37",
            originalUrl: "https://service.mkey.163.com/mpay/api/qrcode/create_login?jf_game_id=g37",
            status: null,
            headers: [],
            body: new Uint8Array(0),
        });
        assert.equal(
            harness.httpCalls.length,
            1,
            "phase=0 create_login must proxy the patched request",
        );
        assert.ok(
            harness.httpCalls[0].url.includes("cv="),
            `phase=0 create_login must patch cv: ${harness.httpCalls[0].url}`,
        );
        assert.equal(createLoginReq?.type, "respond");
    });

    it("forwards an upstream 502 and turns a thrown upstream into 502", async () => {
        const harness = createTestHarness();
        harness.httpResponder = async () => ({
            status: 502,
            headers: [["Content-Type", "application/json"]],
            body: new Uint8Array(Buffer.from('{"code":502,"msg":"upstream down"}')),
        });
        const ex502 = await harness.run({
            phase: "request",
            method: "POST",
            url: "https://service.mkey.163.com/mpay/api/users/login/qrcode/exchange_token",
            originalUrl: "https://service.mkey.163.com/mpay/api/users/login/qrcode/exchange_token",
            status: null,
            headers: [["Content-Type", "application/x-www-form-urlencoded"]],
            body: new Uint8Array(Buffer.from("uuid=upstream-502")),
        });
        assert.equal(ex502?.type, "respond");
        assert.equal(ex502.r.status, 502, "upstream 502 must not be rewritten to success");
        assert.ok(Buffer.from(ex502.r.body).toString("utf8").includes("upstream down"));

        harness.httpResponder = async () => {
            throw new Error("network down");
        };
        const thrown = await harness.run({
            phase: "request",
            method: "POST",
            url: "https://service.mkey.163.com/mpay/api/users/login/qrcode/exchange_token",
            originalUrl: "https://service.mkey.163.com/mpay/api/users/login/qrcode/exchange_token",
            status: null,
            headers: [["Content-Type", "application/x-www-form-urlencoded"]],
            body: new Uint8Array(Buffer.from("uuid=upstream-throw")),
        });
        assert.equal(thrown?.type, "respond", "must respond, not throw/done");
        assert.equal(thrown.r.status, 502, `status ${thrown.r.status}`);
    });

    it("passes a game-user request through when no saved QR is cached", async () => {
        const harness = createTestHarness();
        const gu = await harness.run({
            phase: "request",
            method: "GET",
            url: "https://service.mkey.163.com/mpay/games/g37/devices/dev1/users/uid1",
            originalUrl: "https://service.mkey.163.com/mpay/games/g37/devices/dev1/users/uid1",
            status: null,
            headers: [],
            body: new Uint8Array(0),
        });
        assert.equal(gu?.type, "done", "game-user without saved QR passes through (done)");
    });

    it("MPay bridge session sliding renewal: using the virtual session extends expiresAt to now+10min instead of dying at the original deadline mid-", async () => {
        const box = createHarnessBox();
        {
            const before = Date.now();
            const scen = box.makeScenario({
                state: {
                    ...credState("ma75", "4399com", {
                        uid: "u1",
                        state: "s1",
                        nick: "N",
                        updatedAt: before,
                    }),
                    lastBridgeSessionByGame: {
                        ma75: {
                            gameId: "ma75",
                            mode: "4399com",
                            accountId: "u1",
                            expiresAt: before + 5 * 60 * 1000,
                        },
                    },
                },
            });
            const bridgeToken = innerSrc.match(/BRIDGE_TOKEN\s*=\s*"([^"]+)"/)![1];
            const uidOnly = await scen.raw(
                "GET",
                "https://service.mkey.163.com/mpay/api/users/9900112233445566?jf_game_id=ma75",
            );
            assert.notEqual(
                uidOnly.type,
                "respond",
                "UID alone must not forge the virtual user or renew the session",
            );
            const res = await scen.raw(
                "GET",
                "https://service.mkey.163.com/mpay/api/users/9900112233445566?jf_game_id=ma75&token=" +
                    encodeURIComponent(bridgeToken),
            );
            assert.equal(res.r.status, 200, String(res.r.body).slice(0, 120));
            assert.equal(JSON.parse(String(String(res!.r!.body))).user.id, "9900112233445566");
            const sess = readState(scen.disk).lastBridgeSessionByGame.ma75;
            assert.ok(
                Number(sess.expiresAt) >= before + 9.5 * 60 * 1000 &&
                    Number(sess.expiresAt) <= Date.now() + 10 * 60 * 1000,
                `bridge session must slide to now+10min, got +${Number(sess.expiresAt) - before}ms`,
            );
        }
    });
});
