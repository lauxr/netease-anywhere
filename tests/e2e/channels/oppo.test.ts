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
} from "../../helpers/harness";

const { innerSrc } = readEngineSource();

describe("oppo", () => {
    it("OPPO bridge complete failure releases the claim: the injected script can retry the same complete instead of hitting 409/403 forever.", async () => {
        const box = createHarnessBox();
        {
            const scen = box.makeScenario({
                state: {
                    panelGame: "g37",
                    redirectGame: "g37",
                    qrRemember: false,
                    games: { g37: gameState("g37") },
                    pendingOppoWeb: {
                        gameId: "g37",
                        nonce: "oppo-nonce",
                        createdAt: Date.now(),
                        authVerifyCount: 0,
                    },
                },
            });
            const complete = () =>
                scen.raw(
                    "POST",
                    "https://muc.heytap.com/__oppo_bridge/complete",
                    [
                        ["Origin", "https://muc.heytap.com"],
                        ["Content-Type", "application/json"],
                        ["Cookie", "__oppo_bridge_nonce=oppo-nonce"],
                    ],
                    new Uint8Array(Buffer.from(JSON.stringify({ loginResp: {} }))),
                );
            const first = await complete();
            assert.equal(first.r.status, 200);
            assert.equal(JSON.parse(String(String(first!.r!.body))).ok, false);
            const pend = readState(scen.disk).pendingOppoWeb;
            assert.ok(
                pend && !pend.claimId,
                "failed complete must release its claim and keep pending",
            );
            const retry = await complete();
            assert.equal(retry.r.status, 200, "complete retry after failure must not 409/403");
            assert.equal(JSON.parse(String(String(retry!.r!.body))).ok, false);
        }
    });

    it("rejects an unauthenticated OPPO bridge complete and injects the QR entrance", async () => {
        const harness = createTestHarness();
        const oppoRes = await harness.run({
            phase: "request",
            method: "POST",
            url: "https://muc.heytap.com/__oppo_bridge/complete",
            originalUrl: "https://muc.heytap.com/__oppo_bridge/complete",
            status: null,
            headers: [["Origin", "https://muc.heytap.com"]],
            body: new Uint8Array(Buffer.from("{}")),
        });
        assert.equal(oppoRes.r.status, 403);

        const ctxLm = {
            phase: "response",
            method: "GET",
            status: 200,
            url: "https://service.mkey.163.com/mpay/games/aecfrxodyqaaaajp-g-g37/login_methods",
            originalUrl:
                "https://service.mkey.163.com/mpay/games/aecfrxodyqaaaajp-g-g37/login_methods",
            headers: [["Content-Type", "application/json"]],
            body: new Uint8Array(
                Buffer.from(JSON.stringify({ code: 200, entrance: [[{ type: 1 }]] })),
            ),
        };
        await harness.run(ctxLm);
        const patched = JSON.parse(Buffer.from(ctxLm.body).toString("utf8"));
        assert.ok(
            patched.entrance[0].some((x: Record<string, unknown>) => x.type === 17),
            "QR entrance must be injected",
        );
    });
});
