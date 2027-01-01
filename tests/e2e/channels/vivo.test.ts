import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { vivoUnion } from "../../fixtures/upstream";
import { createTestHarness } from "../../helpers/harness";

describe("vivo", () => {
    it("binds the VIVO callback by nonce, pending state, and Referer", async () => {
        const harness = createTestHarness();
        const { token } = await harness.openPanel();
        harness.httpResponder = vivoUnion;
        const cbVivo = (qs: unknown, headers: string[][]) =>
            harness.run({
                phase: "request",
                method: "GET",
                url: `https://joint.vivo.com.cn/game-subaccount-login?${qs}`,
                originalUrl: `https://joint.vivo.com.cn/game-subaccount-login?${qs}`,
                status: null,
                headers: [["Cookie", "vivo_ck=1"], ...(headers || [])],
                body: new Uint8Array(0),
            });
        const startVivo = JSON.parse(
            String((await harness.apiPost(token, "start/nearme_vivo?game=ma75")).r.body),
        );
        assert.equal(startVivo.ok, true);
        const vivoNonce = decodeURIComponent(startVivo.url).match(/__nn=([0-9a-f]+)/)?.[1];
        assert.ok(vivoNonce, "VIVO login URL must still embed __nn in redirect_uri");

        const vivoEvil = await cbVivo("openid=ovivo", [["Referer", "https://evil.example/"]]);
        assert.ok(
            String(vivoEvil.r.body).includes("VIVO 登录校验失败"),
            "VIVO callback with foreign Referer must be rejected",
        );
        const vivoLookalike = await cbVivo("openid=ovivo", [
            ["Referer", "https://passport.vivo.com.cn.evil.example/"],
        ]);
        assert.ok(
            String(vivoLookalike.r.body).includes("VIVO 登录校验失败"),
            "VIVO callback with lookalike Referer host must be rejected",
        );
        const vivoWrongNn = await cbVivo(`openid=ovivo&__nn=${"0".repeat(vivoNonce.length)}`, [
            ["Referer", "https://passport.vivo.com.cn/"],
        ]);
        assert.ok(
            String(vivoWrongNn.r.body).includes("VIVO 登录校验失败"),
            "VIVO callback with mismatched __nn must be rejected",
        );
        const vivoEmptyNn = await cbVivo("openid=ovivo&__nn=", [
            ["Referer", "https://passport.vivo.com.cn/"],
        ]);
        assert.ok(
            String(vivoEmptyNn.r.body).includes("VIVO 登录校验失败"),
            "VIVO callback with empty __nn present must be rejected",
        );

        const vivoOk = await cbVivo("openid=ovivo", [["Referer", "https://passport.vivo.com.cn/"]]);
        assert.ok(
            String(vivoOk.r.body).includes("vivo_ok"),
            `VIVO callback without echoed __nn must succeed, got: ${String(vivoOk.r.body).slice(0, 160)}`,
        );
        const st = JSON.parse(String((await harness.apiPost(token, "status?game=ma75")).r.body));
        assert.equal(st.activeMode, "nearme_vivo");
        assert.equal(
            st.modes.find((m: Record<string, unknown>) => m.id === "nearme_vivo")?.loggedIn,
            true,
        );
        const vivoReplay = await cbVivo("openid=ovivo", [
            ["Referer", "https://passport.vivo.com.cn/"],
        ]);
        assert.ok(
            String(vivoReplay.r.body).includes("VIVO 登录校验失败"),
            "VIVO callback replay without pending must be rejected",
        );

        const startVivoB = JSON.parse(
            String((await harness.apiPost(token, "start/nearme_vivo?game=g37")).r.body),
        );
        assert.equal(startVivoB.ok, true);
        const vivoNoRef = await cbVivo("openid=ovivo", []);
        assert.ok(
            String(vivoNoRef.r.body).includes("vivo_ok"),
            "VIVO callback without __nn and without Referer must succeed with fresh pending",
        );

        const startVivoC = JSON.parse(
            String((await harness.apiPost(token, "start/nearme_vivo?game=h55")).r.body),
        );
        assert.equal(startVivoC.ok, true);
        const vivoNonceC = decodeURIComponent(startVivoC.url).match(/__nn=([0-9a-f]+)/)?.[1];
        assert.ok(vivoNonceC);
        const vivoEchoOk = await cbVivo(`openid=ovivo&__nn=${vivoNonceC}`, [
            ["Referer", "https://joint.vivo.com.cn/game-subaccount-login?from=login"],
        ]);
        assert.ok(
            String(vivoEchoOk.r.body).includes("vivo_ok"),
            "VIVO callback with matching echoed __nn must succeed",
        );
    });
});
