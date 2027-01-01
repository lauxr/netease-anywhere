import assert from "node:assert/strict";
import vm from "node:vm";
import { describe, it } from "vitest";
import { parseAmod } from "../helpers/amod";
import {
    createTestHarness,
    PANEL_ORIGIN,
    PANEL_URL,
    readEngineSource,
    STATE_KEY,
    STORE_CAP_BYTES,
    storeBytes,
} from "../helpers/harness";

async function panelSession(options: Parameters<typeof createTestHarness>[0] = {}) {
    const harness = createTestHarness(options);
    const opened = await harness.openPanel();
    assert.equal(opened.res?.type, "respond");
    assert.equal(opened.res.r.status, 200);
    assert.ok(opened.token && opened.token.length === 64, "Expected 64-char panel token");
    return { harness, token: opened.token, html: opened.html, panelRes: opened.res };
}

async function apiJson(
    harness: ReturnType<typeof createTestHarness>,
    token: string | undefined,
    urlPath: string,
) {
    const res = await harness.apiPost(token, urlPath);
    assert.equal(res.r.status, 200);
    return JSON.parse(String(res.r.body));
}

describe("panel API", () => {
    it("renders the panel, accepts a cross-site return, and rejects framed or unauthenticated calls", async () => {
        const { harness, token, html, panelRes } = await panelSession();
        new vm.Script(html.split("<script>")[1].split("</script>")[0], {
            filename: "rendered-panel.js",
        });
        assert.equal(panelRes.r.status, 200);

        const crossSiteReturn = await harness.run({
            phase: "request",
            method: "GET",
            url: `${PANEL_URL}?game=ma75&msg=4399_ok`,
            originalUrl: `${PANEL_URL}?game=ma75&msg=4399_ok`,
            status: null,
            headers: [
                ["Sec-Fetch-Site", "cross-site"],
                ["Sec-Fetch-Dest", "document"],
                ["Sec-Fetch-Mode", "navigate"],
            ],
            body: new Uint8Array(0),
        });
        assert.equal(crossSiteReturn.r.status, 200, "cross-site return to panel must not 403");
        assert.ok(
            /(?:const|var) TOKEN\s*=/.test(crossSiteReturn.r.body),
            "cross-site return renders panel with token",
        );

        const framedPanel = await harness.run({
            phase: "request",
            method: "GET",
            url: PANEL_URL,
            originalUrl: PANEL_URL,
            status: null,
            headers: [
                ["Sec-Fetch-Site", "cross-site"],
                ["Sec-Fetch-Dest", "iframe"],
            ],
            body: new Uint8Array(0),
        });
        assert.equal(framedPanel.r.status, 403, "iframe-embedded panel must stay rejected");

        const unauth = await harness.run({
            phase: "request",
            method: "POST",
            url: `${PANEL_URL}/api/status`,
            originalUrl: `${PANEL_URL}/api/status`,
            status: null,
            headers: [["Origin", PANEL_ORIGIN]],
            body: new Uint8Array(0),
        });
        assert.equal(unauth.r.status, 401);

        const badOrigin = await harness.run({
            phase: "request",
            method: "POST",
            url: `${PANEL_URL}/api/status`,
            originalUrl: `${PANEL_URL}/api/status`,
            status: null,
            headers: [
                ["Origin", "https://evil.example"],
                ["X-Panel-Token", token],
            ],
            body: new Uint8Array(0),
        });
        assert.equal(badOrigin.r.status, 403);

        const getStart = await harness.run({
            phase: "request",
            method: "GET",
            url: `${PANEL_URL}/start/4399com`,
            originalUrl: `${PANEL_URL}/start/4399com`,
            status: null,
            headers: [],
            body: new Uint8Array(0),
        });
        assert.equal(getStart.r.status, 405);

        const unauthStart = await harness.run({
            phase: "request",
            method: "POST",
            url: `${PANEL_URL}/api/start/nearme_vivo?game=g37`,
            originalUrl: `${PANEL_URL}/api/start/nearme_vivo?game=g37`,
            status: null,
            headers: [["Origin", PANEL_ORIGIN]],
            body: new Uint8Array(0),
        });
        assert.equal(unauthStart.r.status, 401);
    });

    it("applies panel mode, qrRemember, and Anywhere.params overrides", async () => {
        const { harness, token } = await panelSession();
        let st = await apiJson(harness, token, "status?game=ma75");
        assert.equal(st.games.length, 6);
        assert.equal(st.activeMode, "ios");
        assert.equal(st.paramOverride, "");

        const modeRes = await apiJson(harness, token, "mode?id=official&game=ma75");
        assert.equal(modeRes.ok, true);
        const remRes = await apiJson(harness, token, "qr_remember?on=1");
        assert.equal(remRes.qrRemember, true);

        st = await apiJson(harness, token, "status?game=g37");
        assert.equal(st.activeMode, "oppo");
        assert.equal(st.paramOverride, "oppo");
        assert.equal(st.panelMode, "ios");

        harness.params.set("mode_ma75", "B站");
        st = await apiJson(harness, token, "status?game=ma75");
        assert.equal(st.activeMode, "bilibili_sdk");
        assert.equal(st.paramOverride, "bilibili_sdk");

        harness.params.set("mode_ma78", "OPPO");
        st = await apiJson(harness, token, "status?game=ma78");
        assert.equal(st.activeMode, "ios");
        assert.equal(st.paramOverride, "");
    });

    it("keeps every declared parameter option aligned with the engine mode map", async () => {
        const { parameters } = parseAmod();
        const { innerSrc } = readEngineSource();
        const { harness, token } = await panelSession({ params: new Map() });
        const st = await apiJson(harness, token, "status?game=ma75");
        const paramMapBlock = innerSrc.match(
            /const PARAM_MODE_MAP = Object\.assign\(\s*\{([\s\S]*?)\},\s*buildChannelModeAliases\(\),?\s*\);/,
        )?.[1];
        assert.ok(paramMapBlock, "PARAM_MODE_MAP not found in inner source");
        const paramModeMap = Object.fromEntries(
            [...paramMapBlock.matchAll(/(?:"([^"]+)"|([^\s"',{}]+)):\s*"([^"]*)"/g)].map((m) => [
                m[1] || m[2],
                m[3],
            ]),
        );
        for (const m of innerSrc.matchAll(
            /const __contract = \{[\s\S]*?id:\s*"([^"]+)"[\s\S]*?modeAliases:\s*\[([^\]]+)\]/g,
        )) {
            const id = m[1];
            for (const a of m[2].matchAll(/"([^"]+)"/g)) paramModeMap[a[1]] = id;
        }
        assert.ok(Object.keys(paramModeMap).length >= 10, "PARAM_MODE_MAP parse looks truncated");
        const gameIds = st.games.map((g: Record<string, unknown>) => g.id);
        assert.deepEqual(
            parameters.map((p) => p.name).sort(),
            gameIds.map((id: unknown) => `mode_${id}`).sort(),
            "[Parameter] names must be exactly mode_<gameId> for every game in the inner JS",
        );
        harness.params.clear();
        for (const param of parameters) {
            const gid = param.name.slice("mode_".length);
            harness.params.set(param.name, "跟随面板");
            const base = await apiJson(harness, token, `status?game=${gid}`);
            for (const option of param.options) {
                assert.ok(
                    option in paramModeMap,
                    `${param.name} option ${option} is not in inner PARAM_MODE_MAP`,
                );
                harness.params.set(param.name, option);
                const res = await apiJson(harness, token, `status?game=${gid}`);
                const mapped = paramModeMap[option];
                assert.equal(
                    res.paramOverride,
                    mapped,
                    `${param.name}=${option} should override to ${mapped || "(panel)"}, got ${res.paramOverride}`,
                );
                assert.equal(
                    res.activeMode,
                    mapped || base.panelMode,
                    `${param.name}=${option} activeMode mismatch`,
                );
            }
            harness.params.set(param.name, "跟随面板");
        }
    });

    it("reads mode, qrRemember, and the panel token back after a simulated restart", async () => {
        const { harness, token } = await panelSession();
        await apiJson(harness, token, "mode?id=official&game=ma75");
        await apiJson(harness, token, "qr_remember?on=1");

        assert.ok(harness.storeCalls.length > 0, "expected Anywhere.store traffic");
        for (const [op, key, onDisk] of harness.storeCalls) {
            if (String(key).startsWith("netease_idem_")) {
                assert.equal(
                    onDisk,
                    false,
                    `store.${op}(${key}) idempotency claim must stay in-memory`,
                );
                continue;
            }
            assert.equal(
                onDisk,
                true,
                `store.${op}(${key}) must use onDisk=true or it will not survive restart`,
            );
        }
        assert.ok(
            storeBytes(harness.disk) <= STORE_CAP_BYTES,
            "onDisk scope must stay within the 1 MiB cap",
        );
        assert.ok(
            ![...harness.disk.keys()].some((k) => k.startsWith("netease_idem_")),
            "idempotency claims must not leak into the onDisk keyspace",
        );
        const persistedStateRaw = harness.disk.get(STATE_KEY);
        assert.ok(
            typeof persistedStateRaw === "string" && persistedStateRaw.startsWith("enc1:"),
            "state must persist as an AES-GCM enc1: envelope, not plaintext JSON",
        );
        const tokenRecord = JSON.parse(String(harness.disk.get("netease_panel_token_v1")));
        assert.equal(tokenRecord.cur, token, "panel token record must persist the current token");

        const restarted = harness.restart();
        const restartedPanel = await restarted.openPanel();
        assert.equal(
            restartedPanel.token,
            token,
            "panel token must be read back after restart, not regenerated",
        );
        const restartedStatus = JSON.parse(
            (await restarted.apiPost(token, "status?game=ma75")).r.body,
        );
        assert.equal(restartedStatus.panelMode, "official", "panel mode must survive restart");
        assert.equal(restartedStatus.qrRemember, true, "qrRemember must survive restart");
        assert.equal(
            restarted.mem.size,
            0,
            "restart must clear the in-memory backing (status is not idempotency-claimed)",
        );
    });

    it("rejects bad panel requests and allows a sequential repeat after the claim is released", async () => {
        const { harness, token } = await panelSession();
        const authHeaders = [
            ["Origin", PANEL_ORIGIN],
            ["X-Panel-Token", token],
        ];
        const rawPanel = (method: unknown, urlPath: unknown, headers: unknown, body: unknown) =>
            harness.run({
                phase: "request",
                method,
                url: `${PANEL_URL}${urlPath}`,
                originalUrl: `${PANEL_URL}${urlPath}`,
                status: null,
                headers: headers || [],
                body: body || new Uint8Array(0),
            });
        const expectStatus = async (
            want: number,
            method: string,
            urlPath: string,
            headers?: string[][],
            body?: Uint8Array,
        ) => {
            const res = await rawPanel(method, urlPath, headers, body);
            assert.equal(res?.type, "respond", `${method} ${urlPath} should respond`);
            assert.equal(
                res.r.status,
                want,
                `${method} ${urlPath} expected ${want}, got ${res.r.status}: ${String(res.r.body).slice(0, 120)}`,
            );
            return res;
        };

        await expectStatus(401, "POST", "/api/status", [["Origin", PANEL_ORIGIN]]);
        await expectStatus(401, "POST", "/api/status", [
            ["Origin", PANEL_ORIGIN],
            ["X-Panel-Token", "0".repeat(64)],
        ]);
        await expectStatus(401, "GET", "/api/status?game=ma75", []);
        await expectStatus(403, "POST", "/api/status", [
            ["Origin", "https://evil.example"],
            ["X-Panel-Token", token],
        ]);
        await expectStatus(403, "POST", "/api/status", [
            ...authHeaders,
            ["Sec-Fetch-Site", "cross-site"],
        ]);
        await expectStatus(405, "GET", "/api/mode?id=ios&game=ma75", authHeaders);
        await expectStatus(405, "PUT", "/api/status", authHeaders);
        await expectStatus(405, "DELETE", "/api/account/remove?ch=oppo&aid=x", authHeaders);
        await expectStatus(405, "POST", "", authHeaders);
        await expectStatus(413, "POST", "/api/status", authHeaders, new Uint8Array(65537));
        const badGame = await expectStatus(400, "POST", "/api/status?game=nope", authHeaders);
        assert.equal(JSON.parse(String(String(badGame!.r!.body))).error, "unknown_game");
        const badMode = await expectStatus(400, "POST", "/api/mode?id=nope&game=ma75", authHeaders);
        assert.equal(JSON.parse(String(String(badMode!.r!.body))).error, "unknown_mode");
        await expectStatus(
            400,
            "POST",
            "/api/account/select?ch=oppo&aid=missing&game=g37",
            authHeaders,
        );
        await expectStatus(400, "POST", "/api/clear?id=nope&game=ma75", authHeaders);
        await expectStatus(400, "POST", "/api/qr/start?ch=uc_platform&game=ma75", authHeaders);
        const badPoll = await expectStatus(
            400,
            "POST",
            "/api/qr/poll?ch=uc_platform&game=ma75",
            authHeaders,
        );
        assert.equal(JSON.parse(String(String(badPoll!.r!.body))).status, "error");
        const badJson = await expectStatus(
            400,
            "POST",
            "/api/uc/send_sms?game=ma75",
            [...authHeaders, ["Content-Type", "application/json"]],
            new Uint8Array(Buffer.from("{not json")),
        );
        assert.equal(JSON.parse(String(String(badJson!.r!.body))).error, "invalid_json");
        await expectStatus(404, "POST", "/api/nope", authHeaders);
        await expectStatus(403, "POST", "/api/nope", []);
        await expectStatus(401, "POST", "/api/nope", [["Origin", PANEL_ORIGIN]]);
        await expectStatus(200, "POST", "/api/mode?id=official&game=ma78", authHeaders);
        await expectStatus(200, "POST", "/api/mode?id=official&game=ma78", authHeaders);
        await expectStatus(200, "POST", "/api/mode?id=ios&game=ma78", authHeaders);
        const backToA = await expectStatus(
            200,
            "POST",
            "/api/mode?id=official&game=ma78",
            authHeaders,
        );
        assert.equal(
            JSON.parse(String(String(backToA!.r!.body))).panelMode,
            "official",
            "A->B->A must land back on A",
        );
    });

    it("logs corrupt state through Anywhere.log.warning", async () => {
        const { harness, token } = await panelSession();
        harness.warnings.length = 0;
        harness.disk.set(STATE_KEY, "{broken-json");
        const st = await apiJson(harness, token, "status?game=ma75");
        assert.ok(st.stateError, "Expected stateError on corrupt state");
        assert.ok(
            harness.warnings.some(
                (w) =>
                    w.includes("state parse/decrypt failed") ||
                    w.includes("recovered from last-good backup"),
            ),
            "Expected warning bridged to Anywhere.log.warning",
        );
    });

    it("honors the panel contract for POST bodies, CSP, and the rebuilt bundle", async () => {
        const { harness, token, html, panelRes } = await panelSession();
        const authHeaders = [
            ["Origin", PANEL_ORIGIN],
            ["X-Panel-Token", token],
        ];
        const mode = await harness.run({
            phase: "request",
            method: "POST",
            url: `${PANEL_URL}/api/mode`,
            originalUrl: `${PANEL_URL}/api/mode`,
            status: null,
            headers: [...authHeaders, ["Content-Type", "application/json"]],
            body: new Uint8Array(Buffer.from(JSON.stringify({ game: "ma78", id: "ios" }))),
        });
        assert.equal(mode.r.status, 200, `status ${mode.r.status}`);
        const modeJson = JSON.parse(String(String(mode!.r!.body)));
        assert.equal(modeJson.ok, true);
        assert.equal(modeJson.panelMode, "ios");
        assert.equal(modeJson.gameId, "ma78");

        const status = await harness.run({
            phase: "request",
            method: "POST",
            url: `${PANEL_URL}/api/status`,
            originalUrl: `${PANEL_URL}/api/status`,
            status: null,
            headers: [...authHeaders, ["Content-Type", "application/json"]],
            body: new Uint8Array(Buffer.from(JSON.stringify({ game: "g37" }))),
        });
        assert.equal(status.r.status, 200, `status ${status.r.status}`);
        assert.equal(JSON.parse(String(String(status!.r!.body))).gameId, "g37");
        assert.equal((await apiJson(harness, token, "status?game=ma75")).ok, true);

        const csp =
            (panelRes.r.headers.find(([k]) => k.toLowerCase() === "content-security-policy") ||
                [])[1] || "";
        assert.ok(
            csp.includes(
                "img-src data: https://heytap.com https://*.heytap.com https://heytapmobi.com https://*.heytapmobi.com",
            ),
            `header img-src must match panel meta, got: ${csp}`,
        );
        assert.ok(
            csp.includes("form-action 'none'"),
            `header form-action must be 'none', got: ${csp}`,
        );
        assert.ok(html.includes("smscd:v1"), "embedded panel is stale: rebuild the .amod");
        assert.ok(
            !html.includes('api("mode?id='),
            "embedded panel still sends query params: rebuild the .amod",
        );
    });
});
