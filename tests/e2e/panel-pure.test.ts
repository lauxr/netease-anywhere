import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { describe, it } from "vitest";
import { ROOT } from "../helpers/harness";

const panelDir = path.join(ROOT, "src", "panel");
const panelHtml = fs
    .readFileSync(path.join(panelDir, "index.html"), "utf8")
    .replace("/*__PANEL_STYLES_PLACEHOLDER__*/\n", () =>
        fs.readFileSync(path.join(panelDir, "styles.css"), "utf8"),
    )
    .replace("/*__PANEL_SCRIPT_PLACEHOLDER__*/\n", () =>
        fs.readFileSync(path.join(ROOT, "dist", "panel.js"), "utf8"),
    );

describe("panel pure functions", () => {
    it("covers escaping, login helpers, and QR encoding", async () => {
        // 10. Panel pure functions & QR encoding (extracted from src/panel/,
        // run in a vm with a minimal mock DOM; the boot IIFE is stripped).
        const panelModuleFiles = [
            "components/qr.ts",
            "state/store.ts",
            "components/query.ts",
            "components/dom.ts",
            "api/client.ts",
            "components/urls.ts",
            "components/sheet.ts",
            "components/theme.ts",
            "views/status.ts",
            "components/backup.ts",
            "views/login.ts",
        ];
        const panelJs =
            panelModuleFiles
                .map((rel) =>
                    ts
                        .transpileModule(fs.readFileSync(path.join(panelDir, rel), "utf8"), {
                            compilerOptions: {
                                module: ts.ModuleKind.ESNext,
                                target: ts.ScriptTarget.ES2020,
                            },
                        })
                        .outputText.replace(/^import[\s\S]*?from\s+["'][^"']+["'];?\n/gm, "")
                        .replace(/^export /gm, ""),
                )
                .join("\n")
                .replace("__PANEL_TOKEN_JSON__", '"test-token"') +
            `\nglobalThis.__panel = { QR, esc, safeGameHref, safeWebUrl, safeImg, webButtonHtml,
            normalizeSmsTarget, smsKey, setSmsCooldown, smsCooldownLeft, smsFailureNeedsCooldown,
            smsCooldowns, qrPollDecision, qrPollDelay, qrThrottleLeft, qrGenAt, qrCacheKey,
            validateStatus, loginConfirmState, modeConfirmState, accountConfirmState, subConfirmState,
            api, load, loadConfirmed, closeSheet, openSheet, humanErr, stopPoll, startQr,
            qrTextFits, QR_TEXT_MAX_BYTES, qrLoginBaseline, qrExpiredLoginConfirmState,
            BACKUP_FILE_MAX_BYTES, backupFileSizeOk, backupFileName, readBackupFile,
            getSt: () => ui.st, setSt: (v) => { ui.st = v; },
            getGame: () => ui.game, setGame: (v) => { ui.game = v; },
            getSheetGen: () => ui.sheetGen };`;
        const makeEl = (id: unknown) => {
            const classes = new Set();
            return {
                id,
                style: {},
                dataset: {},
                disabled: false,
                isConnected: true,
                textContent: "",
                innerHTML: "",
                className: "",
                value: "",
                href: "",
                classList: {
                    add: (...c: unknown[]) => c.forEach((x) => classes.add(x)),
                    remove: (...c: unknown[]) => c.forEach((x) => classes.delete(x)),
                    contains: (c: unknown) => classes.has(c),
                    toggle: (c: unknown) => (classes.has(c) ? classes.delete(c) : classes.add(c)),
                },
                setAttribute(k: string, v: unknown) {
                    (this as unknown as Record<string, unknown>)[k] = v;
                },
                getAttribute(k: string) {
                    return (this as unknown as Record<string, unknown>)[k] ?? null;
                },
                addEventListener() {},
                focus() {},
                querySelectorAll: () => [],
                closest: () => null,
            };
        };
        const els = new Map();
        const lsStore = new Map();
        let fetchHandler: (...args: unknown[]) => unknown = async () => ({
            ok: true,
            status: 200,
            text: async () => "{}",
        });
        const uiBox: Record<string, unknown> & {
            __panel?: Record<string, (...args: unknown[]) => unknown>;
        } = {
            document: {
                getElementById: (id: unknown) => {
                    if (!els.has(id)) els.set(id, makeEl(id));
                    return els.get(id);
                },
                querySelectorAll: () => [],
                querySelector: () => null,
                createElement: () => makeEl(""),
                body: makeEl("body"),
                activeElement: null,
                hidden: false,
                addEventListener() {},
            },
            window: {},
            location: {
                search: "?game=ma75",
                pathname: "/netease-panel",
                href: "https://mgbsdk.matrix.netease.com/netease-panel?game=ma75",
            },
            history: { replaceState() {} },
            localStorage: {
                getItem: (k: unknown) => (lsStore.has(k) ? lsStore.get(k) : null),
                setItem: (k: unknown, v: unknown) => lsStore.set(k, String(v)),
                removeItem: (k: unknown) => lsStore.delete(k),
            },
            fetch: (...a: unknown[]) => (fetchHandler as (...args: unknown[]) => unknown)(...a),
            AbortController,
            URL,
            URLSearchParams,
            TextEncoder,
            Uint8Array,
            Array,
            Math,
            Date,
            JSON,
            Map,
            Set,
            Promise,
            setTimeout,
            clearTimeout,
            setInterval,
            clearInterval,
            console,
        };
        vm.createContext(uiBox);
        vm.runInContext(panelJs, uiBox);
        type PanelValue = ((...args: unknown[]) => PanelValue) & {
            [key: string]: PanelValue;
        };
        const P = uiBox.__panel as unknown as PanelValue;
        assert.ok(P, "panel exports missing");

        // esc / safeGameHref
        assert.equal(P.esc(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
        assert.equal(P.esc(null), "");
        assert.equal(P.safeGameHref("com.netease.id5"), "com.netease.id5://");
        assert.equal(P.safeGameHref("com.netease.ma75://open"), "com.netease.ma75://");
        for (const bad of [
            "tel:10086",
            "sms:10086",
            "javascript:alert(1)",
            "com.evil.app",
            "netease.com",
            "",
            null,
            "com.netease.",
        ])
            assert.equal(P.safeGameHref(bad), "", `safeGameHref must reject ${bad}`);

        // safeWebUrl is bound to the channel; exact hosts where the target is fixed.
        assert.equal(
            P.safeWebUrl("https://passport.vivo.com.cn/#/login?client_id=67", "nearme_vivo"),
            "https://passport.vivo.com.cn/#/login?client_id=67",
        );
        assert.equal(P.safeWebUrl("https://passport.vivo.com.cn.evil.example/", "nearme_vivo"), "");
        assert.equal(P.safeWebUrl("https://evil.vivo.com.cn/", "nearme_vivo"), "");
        assert.equal(
            P.safeWebUrl("https://passport.vivo.com.cn/", "oppo"),
            "",
            "vivo URL must not pass for oppo",
        );
        assert.equal(
            P.safeWebUrl("https://muc.heytap.com/account-external-sdk/login", "oppo"),
            "https://muc.heytap.com/account-external-sdk/login",
        );
        assert.equal(P.safeWebUrl("https://id.heytap.com/", "oppo"), "");
        assert.equal(
            P.safeWebUrl("https://open.kuaishou.com/web/oauth/login?sid=x", "kuaishou_new"),
            "https://open.kuaishou.com/web/oauth/login?sid=x",
        );
        assert.equal(P.safeWebUrl("https://www.kuaishou.com/", "kuaishou_new"), "");
        assert.equal(
            P.safeWebUrl("https://ptlogin.4399.com/oauth", "4399com"),
            "https://ptlogin.4399.com/oauth",
        );
        assert.equal(P.safeWebUrl("https://4399.com.evil.example/", "4399com"), "");
        assert.equal(
            P.safeWebUrl("https://id1.cloud.huawei.com/qr", "huawei"),
            "https://id1.cloud.huawei.com/qr",
        );
        assert.equal(
            P.safeWebUrl("https://id1.cloud.huawei.com/qr", "honor_sdk"),
            "https://id1.cloud.huawei.com/qr",
        );
        assert.equal(P.safeWebUrl("https://id1.cloud.huawei.com/qr", "4399com"), "");
        assert.equal(
            P.safeWebUrl("wtloginmqq3://ptlogin/qlogin?qrcode=x", "myapp_qq"),
            "wtloginmqq3://ptlogin/qlogin?qrcode=x",
        );
        assert.equal(P.safeWebUrl("wtloginmqq3://ptlogin/qlogin?qrcode=x", "oppo"), "");
        assert.equal(
            P.safeWebUrl("https://passport.vivo.com.cn/", undefined),
            "",
            "no channel, no pass",
        );
        assert.equal(P.safeWebUrl("http://passport.vivo.com.cn/", "nearme_vivo"), "");
        assert.equal(P.safeWebUrl("https://user:pass@passport.vivo.com.cn/", "nearme_vivo"), "");
        assert.equal(P.safeWebUrl("https://passport.vivo.com.cn:8443/", "nearme_vivo"), "");
        assert.equal(
            P.safeWebUrl("https://passport.vivo.com.cn:443/", "nearme_vivo"),
            "https://passport.vivo.com.cn:443/",
        );
        // webButtonHtml: panel start entry must match the sheet channel too.
        assert.ok(
            P.webButtonHtml(
                { webUrl: "/netease-panel/start/oppo?game=g37", webLabel: "网页登录" },
                "pri",
                "oppo",
            ).includes('data-start="oppo"'),
        );
        assert.equal(
            P.webButtonHtml({ webUrl: "/netease-panel/start/oppo?game=g37" }, "pri", "nearme_vivo"),
            "",
        );
        assert.equal(
            P.webButtonHtml({ webUrl: "https://passport.vivo.com.cn/" }, "pri", "oppo"),
            "",
        );

        // safeImg + CSP alignment (apex included in both, no bare https:)
        assert.equal(P.safeImg("https://heytap.com/qr.png"), "https://heytap.com/qr.png");
        assert.equal(P.safeImg("https://muc.heytap.com/qr.png"), "https://muc.heytap.com/qr.png");
        assert.equal(P.safeImg("https://heytapmobi.com/qr.png"), "https://heytapmobi.com/qr.png");
        assert.equal(P.safeImg("https://oplus.com/qr.png"), "");
        assert.equal(P.safeImg("https://heytap.com.evil.example/qr.png"), "");
        assert.equal(
            P.safeImg("data:image/png;base64,iVBORw0KGgo="),
            "data:image/png;base64,iVBORw0KGgo=",
        );
        assert.equal(P.safeImg("data:text/html;base64,PHNjcmlwdD4="), "");
        const cspMeta =
            panelHtml.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)?.[1] || "";
        const imgSrc = cspMeta.match(/img-src ([^;]+)/)?.[1] || "";
        assert.equal(
            imgSrc.trim(),
            "data: https://heytap.com https://*.heytap.com https://heytapmobi.com https://*.heytapmobi.com",
            "panel CSP img-src must exactly match safeImg (apex + subdomains, nothing else)",
        );
        assert.ok(cspMeta.includes("form-action 'none'"));

        // SMS target normalization + cooldown key equivalence (86/+86/0086, prefixes)
        assert.deepEqual(
            { ...P.normalizeSmsTarget("86", "13800138000") },
            { countryCode: "86", mobile: "13800138000" },
        );
        assert.deepEqual(
            { ...P.normalizeSmsTarget("+86", "+86 138-0013-8000") },
            { countryCode: "86", mobile: "13800138000" },
        );
        assert.deepEqual(
            { ...P.normalizeSmsTarget("0086", "008613800138000") },
            { countryCode: "86", mobile: "13800138000" },
        );
        assert.deepEqual(
            { ...P.normalizeSmsTarget("", "8613800138000") },
            { countryCode: "86", mobile: "13800138000" },
        );
        assert.deepEqual(
            { ...P.normalizeSmsTarget("1", "14155550132") },
            { countryCode: "1", mobile: "4155550132" },
        );
        assert.equal(P.normalizeSmsTarget("86", "12345"), null);
        assert.equal(P.normalizeSmsTarget("86", "23800138000"), null);
        assert.equal(P.normalizeSmsTarget("abc", "13800138000"), null);
        const smsKeys = [
            P.smsKey("uc_platform", "86", "13800138000", "ma75"),
            P.smsKey("uc_platform", "+86", "+8613800138000", "ma75"),
            P.smsKey("uc_platform", "0086", "0086 138 0013 8000", "ma75"),
        ];
        assert.ok(smsKeys[0].startsWith("smscd:v1:"));
        assert.equal(new Set(smsKeys).size, 1, "86/+86/0086 must share one cooldown key");
        assert.notEqual(P.smsKey("uc_platform", "86", "13800138001", "ma75"), smsKeys[0]);
        assert.notEqual(P.smsKey("m233", "86", "13800138000", "ma75"), smsKeys[0]);
        assert.ok(!smsKeys[0].includes("13800138000"), "cooldown key must not contain the number");
        // Persistence: survives a simulated page refresh (memory cleared), no plaintext.
        const cdNow = 1700000000000;
        P.setSmsCooldown(smsKeys[0], 60000, cdNow);
        P.smsCooldowns.clear();
        assert.equal(P.smsCooldownLeft(smsKeys[0], cdNow + 1000), 59);
        assert.ok(
            ![...lsStore.values()].join("").includes("13800138000"),
            "localStorage cooldown must not store the phone number in plaintext",
        );
        assert.equal(P.smsCooldownLeft(smsKeys[0], cdNow + 61000), 0);
        P.smsCooldowns.clear();
        assert.equal(
            P.smsCooldownLeft(smsKeys[0], cdNow + 1000),
            0,
            "expired cooldown must be pruned",
        );
        // Failure classification: dispatched failures cool down; pre-send rejections do not.
        assert.equal(P.smsFailureNeedsCooldown({ code: "request_timeout" }), true);
        assert.equal(P.smsFailureNeedsCooldown({ status: 429, code: "rate_limited" }), true);
        assert.equal(P.smsFailureNeedsCooldown({ ok: false, error: "发送太频繁" }), true);
        assert.equal(P.smsFailureNeedsCooldown({ needCaptcha: true }), false);
        assert.equal(P.smsFailureNeedsCooldown({ status: 401, code: "unauthorized" }), false);
        assert.equal(P.smsFailureNeedsCooldown({ status: 403, code: "bad_origin" }), false);
        assert.equal(P.smsFailureNeedsCooldown({ code: "unknown_game" }), false);

        // QR poll state machine: expiry beats waiting-grant; backoff grows and caps.
        assert.equal(
            P.qrPollDecision({
                now: 1000,
                startedAt: 0,
                needConfirm: false,
                confirm: false,
                inFlight: false,
            }),
            "poll",
        );
        assert.equal(
            P.qrPollDecision({
                now: 1000,
                startedAt: 0,
                needConfirm: true,
                confirm: false,
                inFlight: false,
            }),
            "waiting-grant",
        );
        assert.equal(
            P.qrPollDecision({
                now: 1000,
                startedAt: 0,
                needConfirm: true,
                confirm: true,
                inFlight: false,
            }),
            "poll",
        );
        assert.equal(
            P.qrPollDecision({
                now: 1000,
                startedAt: 0,
                needConfirm: false,
                confirm: false,
                inFlight: true,
            }),
            "busy",
        );
        assert.equal(
            P.qrPollDecision({
                now: 600000,
                startedAt: 0,
                needConfirm: true,
                confirm: false,
                inFlight: false,
            }),
            "expired",
            "need_grant must still expire",
        );
        assert.equal(
            P.qrPollDecision({
                now: 600000,
                startedAt: 0,
                needConfirm: true,
                confirm: true,
                inFlight: true,
            }),
            "expired",
        );
        // Honor grant: need_grant resets startedAt and the panel polls with a
        // 5-minute grant ttl (backend grantAt), not the 10-minute QR ttl.
        assert.equal(
            P.qrPollDecision({
                now: 299999,
                startedAt: 0,
                ttl: 300000,
                needConfirm: true,
                confirm: false,
                inFlight: false,
            }),
            "waiting-grant",
        );
        assert.equal(
            P.qrPollDecision({
                now: 300000,
                startedAt: 0,
                ttl: 300000,
                needConfirm: true,
                confirm: false,
                inFlight: false,
            }),
            "expired",
            "grant window is a real 5-minute deadline",
        );
        assert.equal(
            P.qrPollDecision({
                now: 300000,
                startedAt: 0,
                ttl: 300000,
                needConfirm: true,
                confirm: true,
                inFlight: false,
            }),
            "expired",
            "confirmed grant still expires at 5 minutes without network_error",
        );
        // network_error is not expiry evidence: one grant-window of grace past
        // the deadline, then it does expire (no infinite retry). Waiting for
        // grant confirmation gets no grace.
        assert.equal(
            P.qrPollDecision({
                now: 600001,
                startedAt: 0,
                lastStatus: "network_error",
                needConfirm: false,
                confirm: false,
                inFlight: false,
            }),
            "poll",
            "network_error grace keeps polling past QR deadline",
        );
        assert.equal(
            P.qrPollDecision({
                now: 899999,
                startedAt: 0,
                lastStatus: "network_error",
                needConfirm: false,
                confirm: false,
                inFlight: false,
            }),
            "poll",
        );
        assert.equal(
            P.qrPollDecision({
                now: 900000,
                startedAt: 0,
                lastStatus: "network_error",
                needConfirm: false,
                confirm: false,
                inFlight: false,
            }),
            "expired",
            "network_error grace is bounded",
        );
        assert.equal(
            P.qrPollDecision({
                now: 600001,
                startedAt: 0,
                lastStatus: "network_error",
                needConfirm: true,
                confirm: false,
                inFlight: false,
            }),
            "expired",
            "waiting-grant gets no network_error grace",
        );
        assert.equal(
            P.qrPollDecision({
                now: 600001,
                startedAt: 0,
                lastStatus: "network_error",
                needConfirm: true,
                confirm: true,
                inFlight: false,
            }),
            "poll",
            "confirmed grant retrying after network_error gets grace",
        );
        assert.equal(
            P.qrPollDecision({
                now: 600001,
                startedAt: 0,
                lastStatus: "pending",
                needConfirm: false,
                confirm: false,
                inFlight: false,
            }),
            "expired",
            "non-network statuses get no grace",
        );
        assert.equal(P.qrPollDelay("pending", 0), 2000);
        assert.equal(P.qrPollDelay("pending", 0, "huawei"), 600);
        assert.equal(P.qrPollDelay("scanned", 0, "honor_sdk"), 600);
        assert.equal(P.qrPollDelay("pending", 0, "oppo"), 2000);
        assert.equal(P.qrPollDelay("network_error", 1), 4000);
        assert.equal(P.qrPollDelay("network_error", 2), 8000);
        assert.equal(P.qrPollDelay("network_error", 3), 16000);
        assert.equal(P.qrPollDelay("network_error", 9), 30000);
        assert.equal(P.qrPollDelay("rate_limited", 9), 60000);
        P.qrGenAt.set(P.qrCacheKey("oppo", "ma75"), cdNow);
        P.setGame("ma75");
        assert.equal(P.qrThrottleLeft("oppo", cdNow + 1000), 2000);
        assert.equal(P.qrThrottleLeft("oppo", cdNow + 3000), 0);
        assert.equal(P.qrThrottleLeft("huawei", cdNow + 1000), 0);

        // qrText precheck is by UTF-8 bytes against the v14-L capacity (458),
        // not by character count: 153 CJK chars are 459 bytes and must not pass.
        assert.equal(P.QR_TEXT_MAX_BYTES, 458);
        assert.equal(P.qrTextFits("x".repeat(458)), true);
        assert.equal(P.qrTextFits("x".repeat(459)), false);
        assert.equal(P.qrTextFits("网".repeat(152)), true, "456 bytes fits");
        assert.equal(P.qrTextFits("网".repeat(153)), false, "459 bytes must not fit");
        assert.equal(P.qrTextFits(""), true);
        assert.equal(P.qrTextFits(null), false);

        // Backup is file-based: export downloads a .json file, import picks a
        // file (size prechecked against the server text cap before reading);
        // the paste textarea is gone.
        assert.equal(P.BACKUP_FILE_MAX_BYTES, 1100000);
        assert.equal(P.backupFileSizeOk(1100000), true);
        assert.equal(P.backupFileSizeOk(1100001), false);
        assert.equal(P.backupFileSizeOk(0), false);
        assert.equal(P.backupFileSizeOk(NaN), false);
        assert.match(
            String(P.backupFileName(new Date(2026, 11, 29, 16, 5, 9).getTime())),
            /^netease-backup-20261229-160509\.json$/,
        );
        assert.equal(
            await P.readBackupFile({ size: 12, text: async () => ' {"a":1} ' }),
            '{"a":1}',
        );
        await assert.rejects(
            Promise.resolve(P.readBackupFile({ size: 1100001, text: async () => "x" })),
            /过大/,
            "oversized backup file must be rejected before reading it in",
        );
        await assert.rejects(
            Promise.resolve(P.readBackupFile({ size: 0, text: async () => "" })),
            /为空/,
        );
        await assert.rejects(Promise.resolve(P.readBackupFile(null)), /选择备份文件/);
        assert.ok(
            !panelHtml.includes("<textarea") &&
                !panelHtml.includes("bkInText") &&
                !panelHtml.includes("粘贴"),
            "panel must not keep the paste-backup textarea",
        );
        assert.ok(
            panelHtml.includes('type="file"') &&
                panelHtml.includes('accept=".json,application/json"'),
            "backup import must offer a .json file picker",
        );
        assert.ok(
            panelHtml.includes("downloadBackupFile") &&
                /a\.download\s*=\s*filename/.test(panelHtml),
            "backup export must download a .json file",
        );

        // validateStatus + success predicates
        const statusFixture = (): Record<string, unknown> & {
            panelGame?: string;
            games: Record<string, unknown>[];
            modes: Record<string, unknown>[];
        } => ({
            ok: true,
            gameId: "ma75",
            panelGame: "ma75",
            gameName: "光·遇",
            version: "1",
            appScheme: "com.netease.ma75",
            paramOverride: "",
            activeMode: "ios",
            panelMode: "ios",
            qrRemember: false,
            stateError: "",
            games: [
                {
                    id: "ma75",
                    name: "光·遇",
                    activeMode: "ios",
                    activeModeName: "官服 iOS",
                    paramOverride: "",
                },
            ],
            modes: [
                {
                    id: "ios",
                    name: "官服iOS",
                    shortName: "iOS",
                    desc: "",
                    auth: "none",
                    active: true,
                    loggedIn: false,
                    nick: "",
                    activeAccountId: "",
                    accounts: [],
                },
                {
                    id: "oppo",
                    name: "OPPO",
                    shortName: "OPPO",
                    desc: "",
                    auth: "redirect",
                    active: false,
                    loggedIn: true,
                    nick: "n",
                    activeAccountId: "a1",
                    accounts: [
                        {
                            id: "a1",
                            nick: "n",
                            uid: "1",
                            updatedAt: 1,
                            subOpenId: "s1",
                            subAccounts: [{ subOpenId: "s1", nickName: "小号" }],
                        },
                    ],
                },
            ],
        });
        assert.equal(P.validateStatus(statusFixture()).gameId, "ma75");
        // panelGame (persisted last-selected game): kept when valid, defaults to
        // gameId when absent (older backend), rejected when not a known game.
        assert.equal(P.validateStatus(statusFixture()).panelGame, "ma75");
        const noPanelGame = statusFixture();
        delete noPanelGame.panelGame;
        assert.equal(P.validateStatus(noPanelGame).panelGame, "ma75");
        const otherPanelGame = statusFixture();
        otherPanelGame.games.push({
            id: "g37",
            name: "阴阳师",
            activeMode: "ios",
            activeModeName: "官服 iOS",
            paramOverride: "",
        });
        otherPanelGame.panelGame = "g37";
        assert.equal(
            P.validateStatus(otherPanelGame).panelGame,
            "g37",
            "panelGame may differ from the status gameId (explicit ?game= view)",
        );
        assert.throws(
            () => P.validateStatus({ ...statusFixture(), panelGame: "nope" }),
            /上次游戏不在游戏列表/,
        );
        assert.throws(
            () => P.validateStatus({ ...statusFixture(), ok: false, error: "boom" }),
            /boom/,
        );
        assert.throws(
            () => P.validateStatus({ ...statusFixture(), gameId: "nope" }),
            /不在游戏列表/,
        );
        assert.throws(() => {
            const f = statusFixture();
            f.modes[1].active = true;
            P.validateStatus(f);
        }, /不唯一/);
        assert.throws(() => {
            const f = statusFixture();
            f.modes[0].active = false;
            P.validateStatus(f);
        }, /不唯一/);
        assert.throws(() => P.validateStatus({ ...statusFixture(), activeMode: "oppo" }), /不一致/);
        assert.throws(
            () => P.validateStatus({ ...statusFixture(), panelMode: "oppo" }),
            /面板模式未生效/,
        );
        assert.throws(() => {
            const f = statusFixture();
            f.games.push({ ...f.games[0] });
            P.validateStatus(f);
        }, /重复/);
        assert.throws(() => {
            const f = statusFixture();
            f.modes.push({ ...f.modes[0] });
            P.validateStatus(f);
        }, /重复/);
        // Login/mode/account/sub confirmation: loggedIn alone is never enough.
        const confBase = P.validateStatus(statusFixture());
        assert.equal(
            P.loginConfirmState(confBase, "oppo"),
            "unconfirmed",
            "loggedIn but not active must not confirm",
        );
        assert.equal(P.modeConfirmState(confBase, "oppo"), "unconfirmed");
        const confActive = P.validateStatus({
            ...statusFixture(),
            activeMode: "oppo",
            panelMode: "oppo",
            modes: statusFixture().modes.map((m) => ({ ...m, active: m.id === "oppo" })),
        });
        assert.equal(P.loginConfirmState(confActive, "oppo"), "active");
        assert.equal(P.modeConfirmState(confActive, "oppo"), "active");
        assert.equal(P.accountConfirmState(confActive, "oppo", "a1"), "active");
        assert.equal(P.accountConfirmState(confActive, "oppo", "other"), "unconfirmed");
        assert.equal(P.subConfirmState(confActive, "oppo", "s1"), "active");
        assert.equal(P.subConfirmState(confActive, "oppo", "s2"), "unconfirmed");
        const confParam = P.validateStatus({
            ...statusFixture(),
            paramOverride: "ios",
            panelMode: "oppo",
        });
        assert.equal(P.loginConfirmState(confParam, "oppo"), "param-override");
        assert.equal(P.modeConfirmState(confParam, "oppo"), "param-override");
        assert.equal(P.accountConfirmState(confParam, "oppo", "a1"), "param-override");
        const confParamWrongPanel = P.validateStatus({
            ...statusFixture(),
            paramOverride: "ios",
            panelMode: "ios",
        });
        assert.equal(P.loginConfirmState(confParamWrongPanel, "oppo"), "unconfirmed");
        // Expired-QR readback: a login that already existed at QR generation
        // must not confirm the expired QR; only a changed account or a newer
        // updatedAt (this scan landing) does. No baseline login -> any
        // confirmed login on readback counts.
        const baseActive = P.qrLoginBaseline(confActive, "oppo");
        assert.deepEqual({ ...baseActive }, { confirmed: true, accountId: "a1", updatedAt: 1 });
        assert.equal(
            P.qrExpiredLoginConfirmState(confActive, "oppo", baseActive),
            "unconfirmed",
            "pre-existing login must not confirm an expired QR",
        );
        const confNewer = P.validateStatus({
            ...statusFixture(),
            activeMode: "oppo",
            panelMode: "oppo",
            modes: statusFixture().modes.map((m) =>
                m.id === "oppo"
                    ? {
                          ...m,
                          active: true,
                          accounts: (m.accounts as Record<string, unknown>[]).map((a) => ({
                              ...a,
                              updatedAt: 2,
                          })),
                      }
                    : { ...m, active: false },
            ),
        });
        assert.equal(
            P.qrExpiredLoginConfirmState(confNewer, "oppo", baseActive),
            "active",
            "newer updatedAt means this scan landed",
        );
        const baseNone = P.qrLoginBaseline(confBase, "oppo");
        assert.equal(baseNone.confirmed, false);
        assert.equal(P.qrExpiredLoginConfirmState(confActive, "oppo", baseNone), "active");
        assert.equal(P.qrExpiredLoginConfirmState(confBase, "oppo", baseNone), "unconfirmed");

        // api(): parameters in the POST body, never the query; errors keep status/code.
        let captured: {
            url: string;
            opt: { method?: string; body?: string; headers?: Record<string, string> };
        } | null = null;
        fetchHandler = async (url, opt) => {
            captured = {
                url: String(url),
                opt: opt as { method?: string; body?: string; headers?: Record<string, string> },
            };
            return { ok: true, status: 200, text: async () => '{"ok":true}' };
        };
        P.setGame("ma75");
        await P.api("account/select", { ch: "oppo", aid: "a1" });
        assert.equal(captured!.url, "/netease-panel/api/account/select");
        assert.ok(!captured!.url.includes("?"), "panel params must not enter the query string");
        assert.equal(captured!.opt.method, "POST");
        assert.deepEqual(JSON.parse(String(captured!.opt.body)), {
            ch: "oppo",
            aid: "a1",
            game: "ma75",
        });
        assert.equal(captured!.opt.headers!["X-Panel-Token"], "test-token");
        fetchHandler = async () => ({
            ok: false,
            status: 401,
            text: async () => '{"ok":false,"error":"unauthorized"}',
        });
        await assert.rejects(
            Promise.resolve(P.api("qr/poll", { ch: "oppo", confirm: "0" })),
            (e: unknown) => {
                const err = e as { status?: number; code?: string; message?: string };
                return (
                    err.status === 401 &&
                    err.code === "unauthorized" &&
                    /凭证已过期/.test(String(err.message))
                );
            },
        );
        // api() external abort: cancelling via the caller's signal rejects as
        // "aborted" (not request_timeout), and a pre-aborted signal never fetches.
        let extFetchCalls = 0;
        fetchHandler = (url, opt) => {
            extFetchCalls++;
            return new Promise((_, rej) =>
                (opt as { signal: AbortSignal }).signal.addEventListener(
                    "abort",
                    () => {
                        const e = new Error("aborted");
                        e.name = "AbortError";
                        rej(e);
                    },
                    { once: true },
                ),
            );
        };
        const extCtl = new AbortController();
        const extPromise = Promise.resolve(P.api("status", {}, undefined, extCtl.signal));
        extCtl.abort();
        await assert.rejects(
            extPromise,
            (e: unknown) => (e as { code?: string }).code === "aborted",
            "external abort must not be reported as a timeout",
        );
        const preCtl = new AbortController();
        preCtl.abort();
        await assert.rejects(
            Promise.resolve(P.api("status", {}, undefined, preCtl.signal)),
            (e: unknown) => (e as { code?: string }).code === "aborted",
        );
        assert.equal(extFetchCalls, 1, "pre-aborted api() must not fetch");

        // load(): a superseded load reports "stale", distinct from ok/fail, and the
        // newer state wins.
        const resolvers: ((value: unknown) => void)[] = [],
            loadSignals: AbortSignal[] = [];
        fetchHandler = (url, opt) => {
            loadSignals.push((opt as { signal: AbortSignal }).signal);
            return new Promise((res) => resolvers.push(res));
        };
        const statusReply = () => ({
            ok: true,
            status: 200,
            text: async () => JSON.stringify(statusFixture()),
        });
        const load1 = P.load();
        const load2 = P.load();
        assert.equal(loadSignals[0].aborted, true, "new load must abort the in-flight load");
        assert.equal(loadSignals[1].aborted, false);
        resolvers[1](statusReply());
        assert.equal(await load2, "ok");
        resolvers[0](statusReply());
        assert.equal(await load1, "stale");
        assert.equal(P.getSt().gameId, "ma75");
        fetchHandler = async () => ({
            ok: false,
            status: 500,
            text: async () => '{"error":"boom"}',
        });
        assert.equal(await P.load(), "fail");

        // Sheet generation: closing clears sensitive DOM and invalidates in-flight ops.
        P.setSt(P.validateStatus(statusFixture()));
        const genBefore = P.getSheetGen();
        P.openSheet("oppo");
        assert.ok(P.getSheetGen() > genBefore);
        assert.ok(els.get("sheet").innerHTML.includes("已保存账号"));
        const genOpen = P.getSheetGen();
        P.closeSheet();
        assert.ok(P.getSheetGen() > genOpen);
        assert.equal(
            els.get("sheet").innerHTML,
            "",
            "closeSheet must clear sheet DOM (phone/code residue)",
        );

        // stopPoll() cancels the in-flight qr/poll request (not just the timer),
        // and an expired poll readback-confirms login before declaring expiry.
        const flushTicks = async (n = 8) => {
            for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
        };
        const jsonReply = (obj: unknown) => ({
            ok: true,
            status: 200,
            text: async () => JSON.stringify(obj),
        });
        let pollSignal: AbortSignal | null = null;
        fetchHandler = (url, opt) => {
            const href = String(url);
            const signal = (opt as { signal?: AbortSignal } | undefined)?.signal;
            if (href.endsWith("/qr/start"))
                return Promise.resolve(
                    jsonReply({ ok: true, sid: "s-oppo", kind: "text", qrText: "hello" }),
                );
            if (href.endsWith("/qr/poll")) {
                pollSignal = signal || null;
                return new Promise((_, rej) =>
                    (opt as { signal: AbortSignal }).signal.addEventListener(
                        "abort",
                        () => {
                            const e = new Error("aborted");
                            e.name = "AbortError";
                            rej(e);
                        },
                        { once: true },
                    ),
                );
            }
            return Promise.reject(new Error("unexpected fetch " + url));
        };
        P.setSt(P.validateStatus(statusFixture()));
        await P.startQr({ id: "oppo", shortName: "OPPO" }, makeEl("loginBody"));
        await flushTicks();
        assert.ok(pollSignal && !(pollSignal as AbortSignal).aborted, "qr/poll must be in flight");
        P.stopPoll();
        assert.equal(
            (pollSignal as AbortSignal | null)?.aborted,
            true,
            "stopPoll must abort the in-flight qr/poll",
        );
        await flushTicks();

        // Expired, but the scan landed: readback status confirms login, so the
        // panel reports success instead of expiry (poll first, then status).
        const expiredUrls: string[] = [];
        const huaweiActive = {
            ...statusFixture(),
            activeMode: "huawei",
            panelMode: "huawei",
            modes: [
                { ...statusFixture().modes[0], active: false },
                {
                    id: "huawei",
                    name: "华为",
                    shortName: "华为",
                    desc: "",
                    auth: "qr",
                    active: true,
                    loggedIn: true,
                    nick: "n",
                    activeAccountId: "a9",
                    accounts: [
                        {
                            id: "a9",
                            nick: "n",
                            uid: "9",
                            updatedAt: 5,
                            subOpenId: "",
                            subAccounts: [],
                        },
                    ],
                },
            ],
        };
        fetchHandler = (url) => {
            const href = String(url);
            expiredUrls.push(href);
            if (href.endsWith("/qr/start"))
                return Promise.resolve(
                    jsonReply({ ok: true, sid: "s-hw", kind: "text", qrText: "hello" }),
                );
            if (href.endsWith("/qr/poll"))
                return Promise.resolve(
                    jsonReply({ ok: true, status: "expired", msg: "二维码已过期" }),
                );
            if (href.endsWith("/status")) return Promise.resolve(jsonReply(huaweiActive));
            return Promise.reject(new Error("unexpected fetch " + url));
        };
        P.setSt(P.validateStatus(statusFixture())); // huawei not logged in at QR generation
        await P.startQr({ id: "huawei", shortName: "华为" }, makeEl("loginBody"));
        await flushTicks(12);
        assert.ok(
            expiredUrls.findIndex((u) => u.endsWith("/qr/poll")) <
                expiredUrls.findIndex((u) => u.endsWith("/status")),
            "expired poll must read back status before declaring expiry",
        );
        assert.ok(
            els.get("qrState").innerHTML.includes("登录成功"),
            `expired-but-logged-in must report success, got: ${els.get("qrState").innerHTML}`,
        );
        assert.equal(
            (P.getSt().modes as unknown as { id: string; loggedIn: boolean }[]).find(
                (m) => m.id === "huawei",
            )?.loggedIn,
            true,
        );

        // Expired and readback shows no login: expiry stands.
        fetchHandler = (url) => {
            const href = String(url);
            if (href.endsWith("/qr/start"))
                return Promise.resolve(
                    jsonReply({ ok: true, sid: "s-bili", kind: "text", qrText: "hello" }),
                );
            if (href.endsWith("/qr/poll"))
                return Promise.resolve(
                    jsonReply({ ok: true, status: "expired", msg: "二维码已过期，请重新生成" }),
                );
            if (href.endsWith("/status")) return Promise.resolve(jsonReply(statusFixture()));
            return Promise.reject(new Error("unexpected fetch " + url));
        };
        P.setSt(P.validateStatus(statusFixture()));
        await P.startQr({ id: "bilibili_sdk", shortName: "B站" }, makeEl("loginBody"));
        await flushTicks(12);
        assert.ok(
            els.get("qrState").innerHTML.includes("二维码已过期"),
            `expired without login must stay expired, got: ${els.get("qrState").innerHTML}`,
        );
        assert.ok(!els.get("qrState").innerHTML.includes("登录成功"));

        // QR encoding correctness: decode the SVG matrix back (format BCH, unmask,
        // deinterleave, Reed-Solomon syndromes, byte-mode payload + padding).
        const QR_VER_L: [number, number, number, number, number, number, number, number[]][] = [
            // [version,total,ecPerBlock,b1,d1,b2,d2,alignCenters] level L
            [1, 26, 7, 1, 19, 0, 0, []],
            [2, 44, 10, 1, 34, 0, 0, [6, 18]],
            [3, 70, 15, 1, 55, 0, 0, [6, 22]],
            [4, 100, 20, 1, 80, 0, 0, [6, 26]],
            [5, 134, 26, 1, 108, 0, 0, [6, 30]],
            [6, 172, 18, 2, 68, 0, 0, [6, 34]],
            [7, 196, 20, 2, 78, 0, 0, [6, 22, 38]],
            [8, 242, 24, 2, 97, 0, 0, [6, 24, 42]],
            [9, 292, 30, 2, 116, 0, 0, [6, 26, 46]],
            [10, 346, 18, 2, 68, 2, 69, [6, 28, 50]],
            [11, 404, 20, 4, 81, 0, 0, [6, 30, 54]],
            [12, 466, 24, 2, 92, 2, 93, [6, 32, 58]],
            [13, 532, 26, 4, 107, 0, 0, [6, 34, 62]],
            [14, 581, 30, 3, 115, 1, 116, [6, 26, 46, 66]],
        ];
        const gfExp = new Uint8Array(512),
            gfLog = new Uint8Array(256);
        for (let i = 0, x = 1; i < 255; i++) {
            gfExp[i] = x;
            gfLog[x] = i;
            x <<= 1;
            if (x & 256) x ^= 285;
        }
        for (let i = 255; i < 512; i++) gfExp[i] = gfExp[i - 255];
        const gfMul = (a: number, b: number) => (a && b ? gfExp[gfLog[a] + gfLog[b]] : 0);
        function decodeQrSvg(svg: string, label: unknown) {
            const size = Number(svg.match(/viewBox="0 0 (\d+) \d+"/)![1]);
            const ver = (size - 17) / 4;
            assert.ok(
                Number.isInteger(ver) && ver >= 1 && ver <= 14,
                `${label}: bad version ${ver}`,
            );
            const mat = Array.from({ length: size }, () => new Uint8Array(size));
            for (const m of String(svg).matchAll(/M(\d+),(\d+)h(\d+)v1h-\3z/g))
                for (let i = 0; i < Number(m[3]); i++) mat[Number(m[2])][Number(m[1]) + i] = 1;
            // Finder patterns + timing + dark module
            const finderAt = (r0: number, c0: number) => {
                for (let dr = 0; dr < 7; dr++)
                    for (let dc = 0; dc < 7; dc++) {
                        const on =
                            dr === 0 ||
                            dr === 6 ||
                            dc === 0 ||
                            dc === 6 ||
                            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
                        assert.equal(
                            mat[r0 + dr][c0 + dc],
                            on ? 1 : 0,
                            `${label}: finder at ${r0},${c0}`,
                        );
                    }
            };
            finderAt(0, 0);
            finderAt(0, size - 7);
            finderAt(size - 7, 0);
            for (let i = 8; i < size - 8; i++) {
                assert.equal(mat[6][i], i % 2 === 0 ? 1 : 0, `${label}: timing row`);
                assert.equal(mat[i][6], i % 2 === 0 ? 1 : 0, `${label}: timing col`);
            }
            assert.equal(mat[size - 8][8], 1, `${label}: dark module`);
            // Format info: level L, mask 0 => known bits 111011111000100, both copies.
            const fA = [
                [8, 0],
                [8, 1],
                [8, 2],
                [8, 3],
                [8, 4],
                [8, 5],
                [8, 7],
                [8, 8],
                [7, 8],
                [5, 8],
                [4, 8],
                [3, 8],
                [2, 8],
                [1, 8],
                [0, 8],
            ];
            const fB = [
                [size - 1, 8],
                [size - 2, 8],
                [size - 3, 8],
                [size - 4, 8],
                [size - 5, 8],
                [size - 6, 8],
                [size - 7, 8],
                [8, size - 8],
                [8, size - 7],
                [8, size - 6],
                [8, size - 5],
                [8, size - 4],
                [8, size - 3],
                [8, size - 2],
                [8, size - 1],
            ];
            const fmtA = fA.map(([r, c]) => mat[r][c]).join("");
            const fmtB = fB.map(([r, c]) => mat[r][c]).join("");
            assert.equal(fmtA, "111011111000100", `${label}: format bits A`);
            assert.equal(fmtB, fmtA, `${label}: format copies differ`);
            // Reserved map, then zigzag extraction with mask-0 unmasking.
            const [, total, ec, b1, d1, b2, d2, align] = QR_VER_L[ver - 1];
            const res = Array.from({ length: size }, () => new Uint8Array(size));
            const reserve = (r: number, c: number) => {
                if (r >= 0 && c >= 0 && r < size && c < size) res[r][c] = 1;
            };
            for (const [r0, c0] of [
                [0, 0],
                [0, size - 7],
                [size - 7, 0],
            ])
                for (let dr = -1; dr <= 7; dr++)
                    for (let dc = -1; dc <= 7; dc++) reserve(r0 + dr, c0 + dc);
            for (let i = 0; i < size; i++) {
                reserve(6, i);
                reserve(i, 6);
            }
            for (const r of align)
                for (const c of align) {
                    if (res[r][c]) continue;
                    for (let dr = -2; dr <= 2; dr++)
                        for (let dc = -2; dc <= 2; dc++) {
                            reserve(r + dr, c + dc);
                            assert.equal(
                                mat[r + dr][c + dc],
                                Math.abs(dr) === 2 || Math.abs(dc) === 2 || (!dr && !dc) ? 1 : 0,
                                `${label}: alignment at ${r},${c}`,
                            );
                        }
                }
            for (let i = 0; i < 9; i++) {
                reserve(8, i);
                reserve(i, 8);
            }
            for (let i = 0; i < 8; i++) {
                reserve(8, size - 1 - i);
                reserve(size - 1 - i, 8);
            }
            reserve(size - 8, 8);
            if (ver >= 7) {
                for (let i = 0; i < 6; i++)
                    for (let j = 0; j < 3; j++) {
                        reserve(size - 11 + j, i);
                        reserve(i, size - 11 + j);
                    }
                // Version info BCH: 18 bits, generator 0x1f25.
                let vb = 0;
                for (let i = 0; i < 18; i++) vb |= mat[Math.floor(i / 3)][size - 11 + (i % 3)] << i;
                assert.equal(vb >> 12, ver, `${label}: version info value`);
                let rem = vb;
                for (let i = 17; i >= 12; i--) if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
                assert.equal(rem, 0, `${label}: version info BCH`);
            }
            const bits: number[] = [];
            let up = true;
            for (let c = size - 1; c >= 1; c -= 2) {
                if (c === 6) c--;
                for (let k = 0; k < size; k++) {
                    const r = up ? size - 1 - k : k;
                    for (let dc = 0; dc < 2; dc++) {
                        const cc = c - dc;
                        if (!res[r][cc]) bits.push(mat[r][cc] ^ ((r + cc) % 2 === 0 ? 1 : 0));
                    }
                }
                up = !up;
            }
            const codewords: number[] = [];
            for (let i = 0; i + 8 <= bits.length && codewords.length < total; i += 8) {
                let v = 0;
                for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
                codewords.push(v);
            }
            assert.equal(codewords.length, total, `${label}: codeword count`);
            // Deinterleave blocks and verify Reed-Solomon syndromes are all zero.
            const blockData: number[][] = [],
                blockEc: number[][] = [];
            let idx = 0;
            const dataLens = [...Array(b1).fill(d1), ...Array(b2).fill(d2)];
            const maxD = Math.max(d1, d2);
            for (const len of dataLens) blockData.push(new Array(len));
            for (let i = 0; i < maxD; i++)
                for (let b = 0; b < dataLens.length; b++)
                    if (i < dataLens[b]) blockData[b][i] = codewords[idx++];
            for (let b = 0; b < dataLens.length; b++) blockEc.push(new Array(ec));
            for (let i = 0; i < ec; i++)
                for (let b = 0; b < dataLens.length; b++) blockEc[b][i] = codewords[idx++];
            assert.equal(idx, total, `${label}: deinterleave consumed all codewords`);
            for (let b = 0; b < dataLens.length; b++) {
                const poly = [...blockData[b], ...blockEc[b]];
                for (let root = 0; root < ec; root++) {
                    let acc = 0;
                    for (const coef of poly) acc = gfMul(acc, gfExp[root]) ^ coef;
                    assert.equal(acc, 0, `${label}: RS syndrome block ${b} root ${root}`);
                }
            }
            // Byte-mode payload + terminator/padding.
            const dataCw = blockData.flat();
            const dbits = dataCw.flatMap((b) =>
                Array.from({ length: 8 }, (_, i) => (b >> (7 - i)) & 1),
            );
            let pos = 0;
            const take = (n: number) => {
                let v = 0;
                for (let i = 0; i < n; i++) v = (v << 1) | dbits[pos++];
                return v;
            };
            assert.equal(take(4), 0b0100, `${label}: byte mode indicator`);
            const len = take(ver < 10 ? 8 : 16);
            const bytes = Array.from({ length: len }, () => take(8));
            const padStart = Math.ceil(pos / 8) * 8;
            for (let i = pos; i < padStart; i++)
                assert.equal(dbits[i], 0, `${label}: terminator/alignment zeros`);
            for (let i = padStart / 8, p = 0; i < dataCw.length; i++, p++)
                assert.equal(dataCw[i], p % 2 === 0 ? 0xec : 0x11, `${label}: pad byte ${p}`);
            return Buffer.from(bytes).toString("utf8");
        }
        for (const [label, text] of [
            ["short", "HELLO"],
            ["url", "https://example.com/ok?a=1&b=2"],
            ["utf8", "网易游戏多渠道登录·扫码确认"],
            ["mid", "x".repeat(120)],
            [
                "long-v10plus",
                "https://passport.vivo.com.cn/#/login?client_id=67&redirect_uri=" + "a".repeat(220),
            ],
            ["near-capacity", "y".repeat(440)],
            ["max-458", "y".repeat(458)],
        ]) {
            const svg = P.QR.renderSvg(text);
            assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"), `${label}: svg shape`);
            assert.equal(decodeQrSvg(String(svg), label), text, `${label}: QR payload round-trip`);
        }
        // 渲染性能：横向合并后子路径数须明显少于黑格数；同文本二次渲染走缓存返回同一字符串。
        {
            const text = "y".repeat(458);
            const svg = P.QR.renderSvg(text);
            const segments = (svg.match(/M\d+,\d+h\d+v1h-\d+z/g) || []).length;
            const dark = [...String(svg).matchAll(/M\d+,\d+h(\d+)v1h-\d+z/g)].reduce(
                (a, m) => a + Number(m[1]),
                0,
            );
            assert.ok(
                segments > 0 && segments < dark * 0.75,
                `QR runs merged: ${segments} segments vs ${dark} dark modules`,
            );
            assert.equal(P.QR.renderSvg(text), svg, "QR svg cache returns identical string");
        }
        assert.throws(
            () => P.QR.renderSvg("z".repeat(459)),
            /too long/,
            "459 bytes exceeds v14-L capacity",
        );
        assert.throws(() => P.QR.renderSvg("z".repeat(500)), /too long/);
    });
});
