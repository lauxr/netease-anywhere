import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "vitest";
import { oauth4399 } from "../../fixtures/upstream";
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
} from "../../helpers/harness";

const { innerSrc } = readEngineSource();

describe("4399", () => {
    it("4399 prepare: same transient-vs-explicit split on the state check.", async () => {
        const box = createHarnessBox();
        {
            let mode = "503";
            const scen = box.makeScenario({
                state: credState("ma75", "4399com", {
                    uid: "u4399",
                    state: "st1",
                    nick: "N",
                    updatedAt: Date.now(),
                }),
                responder: async (req) => {
                    assert.ok(req.url.includes("openapiv2/oauth.html"), req.url);
                    if (mode === "503") return jsonHttp(503, { code: "503" });
                    if (mode === "reject") return jsonHttp(200, { code: "999", result: {} });
                    return jsonHttp(200, {
                        code: "100",
                        result: { uid: "u4399", state: "st2", nick: "N" },
                    });
                },
            });
            assert.equal(
                (await scen.api("verify?game=ma75&ch=4399com")).json.status,
                "network_error",
            );
            mode = "reject";
            assert.equal((await scen.api("verify?game=ma75&ch=4399com")).json.status, "expired");
            mode = "ok";
            assert.equal((await scen.api("verify?game=ma75&ch=4399com")).json.status, "valid");
        }
    });

    it("binds the 4399 callback by pending state, Referer, and one-time consumption", async () => {
        const harness = createTestHarness();
        const { token } = await harness.openPanel();
        harness.httpResponder = oauth4399;
        const start4399 = JSON.parse(
            String((await harness.apiPost(token, "start/4399com?game=ma75")).r.body),
        );
        assert.equal(start4399.ok, true);
        assert.equal(
            start4399.url,
            "https://ptlogin.4399.com/oauth?x=1",
            "4399 login_url must be returned verbatim, no appended nonce",
        );
        const cb4399 = (headers: unknown) =>
            harness.run({
                phase: "request",
                method: "GET",
                url: "https://m.4399api.com/openapi/oauth-callback.html?refresh_token=rt4399",
                originalUrl:
                    "https://m.4399api.com/openapi/oauth-callback.html?refresh_token=rt4399",
                status: null,
                headers,
                body: new Uint8Array(0),
            });
        const cbEvil = await cb4399([["Referer", "https://evil.example/"]]);
        assert.ok(
            String(cbEvil.r.body).includes("4399 登录校验失败"),
            "4399 callback with foreign Referer must be rejected",
        );
        const cbOk = await cb4399([["Referer", "https://ptlogin.4399.com/oauth?x=1"]]);
        assert.ok(
            String(cbOk.r.body).includes("4399_ok"),
            `4399 callback without echoed nonce must succeed, got: ${String(cbOk.r.body).slice(0, 160)}`,
        );
        const st = JSON.parse(String((await harness.apiPost(token, "status?game=ma75")).r.body));
        assert.equal(st.activeMode, "4399com");
        assert.equal(
            st.modes.find((m: Record<string, unknown>) => m.id === "4399com")?.loggedIn,
            true,
        );
        const cbReplay = await cb4399([]);
        assert.ok(
            String(cbReplay.r.body).includes("4399 登录校验失败"),
            "4399 callback replay without pending must be rejected",
        );
        const start4399b = JSON.parse(
            String((await harness.apiPost(token, "start/4399com?game=g37")).r.body),
        );
        assert.equal(start4399b.ok, true);
        const cbNoRef = await cb4399([]);
        assert.ok(
            String(cbNoRef.r.body).includes("4399_ok"),
            "4399 callback without Referer must succeed with fresh pending",
        );
    });
});
