import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { ucNeedRecheck } from "../../fixtures/upstream";
import { createTestHarness, PANEL_ORIGIN, PANEL_URL } from "../../helpers/harness";

describe("uc", () => {
    it("completes the recheck callback once and returns the auth code", async () => {
        const harness = createTestHarness();
        const { token } = await harness.openPanel();
        const authHeaders = [
            ["Origin", PANEL_ORIGIN],
            ["X-Panel-Token", token],
        ];
        harness.httpResponder = async () => ucNeedRecheck();
        const send = await harness.run({
            phase: "request",
            method: "POST",
            url: `${PANEL_URL}/api/uc/send_sms`,
            originalUrl: `${PANEL_URL}/api/uc/send_sms`,
            status: null,
            headers: [...authHeaders, ["Content-Type", "application/json"]],
            body: new Uint8Array(
                Buffer.from(
                    JSON.stringify({ game: "g66", mobile: "13800138000", countryCode: "86" }),
                ),
            ),
        });
        const sj = JSON.parse(String(String(send!.r!.body)));
        assert.equal(sj.needRecheck, true, `uc send_sms 112 must needRecheck: ${send.r.body}`);
        assert.ok(sj.rid && sj.authUrl, "needRecheck carries rid+authUrl");
        const cb = await harness.run({
            phase: "request",
            method: "GET",
            url: "http://mikasa.ackerman/login/onRecheckSuccess?auth_code=AC123",
            originalUrl: "http://mikasa.ackerman/login/onRecheckSuccess?auth_code=AC123",
            status: null,
            headers: [],
            body: new Uint8Array(0),
        });
        assert.equal(cb.r.status, 200, "mikasa callback responds 200");
        assert.ok(String(cb.r.body).includes("uc_recheck_ok"), "callback posts uc_recheck_ok");
        const poll = async () =>
            harness.run({
                phase: "request",
                method: "POST",
                url: `${PANEL_URL}/api/uc/recheck_poll`,
                originalUrl: `${PANEL_URL}/api/uc/recheck_poll`,
                status: null,
                headers: [...authHeaders, ["Content-Type", "application/json"]],
                body: new Uint8Array(Buffer.from(JSON.stringify({ rid: sj.rid }))),
            });
        const pj = JSON.parse(String((await poll()).r.body));
        assert.equal(pj.done, true, "recheck_poll returns done after callback");
        assert.equal(pj.authCode, "AC123", "recheck_poll returns the auth code");
        assert.equal(
            JSON.parse(String((await poll()).r.body)).done,
            false,
            "recheck code is one-time",
        );
    });
});
