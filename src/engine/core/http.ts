import { createCoreConfig } from "./config/index";
import { createCoreCrypto } from "./crypto";
import { createCoreUtils } from "./engine-utils";
import {
    anywhereHttp,
    getProcessDeadline,
    MIN_HTTP_TIMEOUT_MS,
    redactSensitiveText,
} from "./runtime";
import { createCoreStateBackup } from "./state/backup";
import { createCoreStateCrypto } from "./state/crypto";
import { createCoreStateGuard } from "./state/guard";
import { createCoreState } from "./state/state";
import type { EngineCore, EngineEnv } from "./types";

export function createCoreHttp(core: EngineCore) {
    const PANEL_CSP_HEADER =
        "default-src 'none'; script-src 'unsafe-inline' https://captcha-sec.heytapmobi.com; style-src 'unsafe-inline'; img-src data: https://heytap.com https://*.heytap.com https://heytapmobi.com https://*.heytapmobi.com; connect-src 'self' https://captcha-sec.heytapmobi.com; frame-src https:; font-src data: https://captcha-sec.heytapmobi.com; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";

    // ── HTTP Helpers (Anywhere.http) ─────────────────────────

    function getResponseStatus(resp: Record<string, unknown>) {
        if (!resp) return 0;
        if (resp.status !== undefined && resp.status !== null) return Number(resp.status);
        if (resp.statusCode !== undefined && resp.statusCode !== null)
            return Number(resp.statusCode);
        return 0;
    }

    function parseHttpStatusCode(status: unknown) {
        if (typeof status === "number") return status;
        const m = /(\d{3})/.exec(String(status || ""));
        return m ? parseInt(m[1], 10) : 200;
    }

    function formatErr(err: unknown) {
        if (!err) return "unknown_error";
        if (typeof err === "string") return redactSensitiveText(err);
        const rec = err as { message?: unknown; error?: unknown };
        if (typeof rec.message === "string" && rec.message) return redactSensitiveText(rec.message);
        if (typeof rec.error === "string" && rec.error) return redactSensitiveText(rec.error);
        try {
            return redactSensitiveText(JSON.stringify(err));
        } catch (_) {
            return redactSensitiveText(String(err));
        }
    }
    // 实名属性：只按上游确证数据声明；未知一律 realname_type=2
    // （未确证），绝不伪造 age=22/成年。确证成年=0、未成年=1。
    function realnameJson(age: unknown, certificated: unknown) {
        const a = Number(age || 0);
        if (a > 0) return JSON.stringify({ realname_type: a >= 18 ? 0 : 1, age: a });
        if (certificated === true) return JSON.stringify({ realname_type: 0, duration: 0 });
        return JSON.stringify({ realname_type: 2, duration: 0 });
    }

    let _ioRecorder: { httpResponses: number; ioErrors: number } | null = null;

    async function withIoRecorder(
        fn: (io: { httpResponses: number; ioErrors: number }) => unknown,
    ) {
        const prev = _ioRecorder;
        const io = { httpResponses: 0, ioErrors: 0 };
        _ioRecorder = io;
        try {
            return await fn(io);
        } finally {
            _ioRecorder = prev;
        }
    }

    // Anywhere.http 无 SSRF 过滤：上游 host 白名单 fail-closed。
    // 仅允许各渠道官方域后缀；上游返回的 redirect/login_url 等动态 URL
    // 在各自调用点另行校验后才可进入此处。
    // 精确主机优先；仅动态子域不可枚举的官方域保留后缀
    // （4399 登录页、OPPO/VIVO/QQ/华为荣耀账号域）。
    const UPSTREAM_EXACT_HOSTS = [
        "m.4399api.com",
        "wpg-api.biligame.com",
        "game.bilibili.com",
        "id1.cloud.huawei.com",
        "setting1.hicloud.com",
        "oauth-login.platform.hicloud.com",
        "jgw-drcn.jos.dbankcloud.cn",
        "gamecenter-api-drcn.hispace.hihonorcloud.com",
        "hnid-drcn.cloud.hihonor.com",
        "hnid-drcn.platform.hihonorcloud.com",
        "login.platform.hihonorcloud.com",
        "hnid-dra.cloud.hihonor.com",
        "hnid-dra.platform.hihonorcloud.com",
        "hnoauth-login-dra.cloud.hihonor.com",
        "hnid-dre.cloud.hihonor.com",
        "hnid-dre.platform.hihonorcloud.com",
        "hnoauth-login-dre.cloud.hihonor.com",
        "hnid-drru.cloud.hihonor.com",
        "hnid-drru.platform.hihonorcloud.com",
        "hnoauth-login-drru.cloud.hihonor.com",
        "passport.vivo.com.cn",
        "joint.vivo.com.cn",
        "muc.heytap.com",
        "safe.heytap.com",
        "id.heytap.com",
        "titan.heytap.com",
        "id-cn.heytap.com",
        "uc-client-cn.heytapmobi.com",
        "client-uc.heytapmobi.com",
        "isdk.heytapmobi.com",
        "ysdk.qq.com",
        "api.weixin.qq.com",
        "open.weixin.qq.com",
        "long.open.weixin.qq.com",
        "graph.qq.com",
        "openmobile.qq.com",
        "ssl.ptlogin2.qq.com",
        "xui.ptlogin2.qq.com",
        "sdk.9game.cn",
        "sdk-account.9game.cn",
        "open.kuaishou.com",
        "game-channel.gamed.kuaishou.com",
        "api.233lyly.com",
        "sso.233lyly.com",
        "combine.233lyly.com",
        // 扫码缓存 oauth2 续期/重放直连 uni_sauth 域（仅 6 游戏子域）
        "mgbsdk.matrix.netease.com",
        "mgb-ma75.unisdk.netease.com",
        "mgb-g66.unisdk.netease.com",
        "mgb-h55.unisdk.netease.com",
        "mgb-g37.unisdk.netease.com",
        "mgb-u5.unisdk.netease.com",
        "mgb-ma78.unisdk.netease.com",
    ];
    const UPSTREAM_HOST_SUFFIXES = [
        "4399.com",
        "4399api.com",
        "heytap.com",
        "heytapmobi.com",
        "vivo.com.cn",
        "qq.com",
        "huawei.com",
        "hicloud.com",
        "hihonor.com",
        "hihonorcloud.com",
        "honorcloud.com",
    ];
    function urlPortOf(urlStr: unknown) {
        const m = /^[a-z][a-z0-9+.-]*:\/\/[^/?#:@]+(?::(\d+))?(?:[/?#]|$)/i.exec(
            String(urlStr || "").trim(),
        );
        return m && m[1] ? Number(m[1]) : 0;
    }
    function isAllowedUpstreamUrl(urlStr: unknown) {
        const url = String(urlStr);
        const host = core.urlHostOf(url);
        if (!host) return false;
        const https = /^https:\/\//i.test(url);
        const http9 =
            /^http:\/\//i.test(url) && (host === "sdk.9game.cn" || host === "sdk-account.9game.cn");
        if (!https && !http9) return false;
        const port = urlPortOf(url);
        if (https && port && port !== 443) return false;
        if (http9 && port && port !== 80) return false;
        if (UPSTREAM_EXACT_HOSTS.indexOf(host) !== -1) return true;
        return UPSTREAM_HOST_SUFFIXES.some((d) => core.isHostOrSubdomain(host, d));
    }
    function safeHostUrl(url: string, suffixes: unknown[]) {
        const u = String(url || "").trim();
        if (!core.isHttpsUrl(u)) return "";
        const host = core.urlHostOf(u);
        return suffixes.some((d: unknown) => core.isHostOrSubdomain(host, d)) ? u : "";
    }

    async function fetchDirect(url: string, method: unknown, headers: unknown, body: unknown) {
        const urlStr = String(url || "");
        if (!isAllowedUpstreamUrl(urlStr)) {
            if (_ioRecorder) _ioRecorder.ioErrors++;
            throw new Error("blocked_upstream_host:" + (core.urlHostOf(urlStr) || "invalid"));
        }
        const h = Object.assign({}, headers || {}) as Record<string, unknown>;
        for (const k of Object.keys(h)) {
            if (core.FORWARD_STRIP_RE.test(k)) delete h[k];
        }
        const upper = String(method || "GET").toUpperCase();
        const reqBody =
            upper === "POST" || upper === "PUT" || upper === "PATCH"
                ? typeof body === "string"
                    ? body
                    : ""
                : undefined;
        try {
            // reserveMs 约 1500：响应回来后还要解析 + saveState
            // 落盘（加密+备份整表写），从 deadline 窗口先扣掉，
            // 免得上游吃满剩余时间、轮换 token 来不及落盘就被
            // 看门狗杀掉。短 deadline 时按比例缩减预留：至少留
            // MIN_HTTP_TIMEOUT_MS 给请求本身，剩余本就不足一次
            // 最小请求时预留归零、维持 anywhereHttp 原 timeout
            // 语义，不因预留把可发出的短请求提前判死。
            let reserveMs = 1500;
            if (getProcessDeadline() > 0) {
                const leftMs = getProcessDeadline() - Date.now();
                reserveMs = Math.max(0, Math.min(1500, leftMs - MIN_HTTP_TIMEOUT_MS));
            }
            const r = await anywhereHttp(upper, urlStr, h, reqBody, 12000, reserveMs);
            if (_ioRecorder) _ioRecorder.httpResponses++;
            return { statusCode: Number(r.status), headers: r.headers, body: r.body };
        } catch (e) {
            if (_ioRecorder) _ioRecorder.ioErrors++;
            const host = core.urlHostOf(urlStr);
            throw new Error(String(formatErr(e)) + (host ? " (" + host + ")" : ""));
        }
    }

    function syntheticResponse(
        statusCode: unknown,
        headers: unknown,
        body: unknown,
        extraHeaders?: unknown,
    ) {
        const bodyStr = body === undefined || body === null ? "" : String(body);
        const h = Object.assign({}, headers || {}, extraHeaders || {}) as Record<string, string>;
        for (const k of Object.keys(h)) {
            if (core.HOP_HEADER_RE.test(k)) delete h[k];
        }
        if (!core.findHeaderKey(h, "Cache-Control")) h["Cache-Control"] = "no-store";
        if (!core.findHeaderKey(h, "Referrer-Policy")) h["Referrer-Policy"] = "no-referrer";
        if (!core.findHeaderKey(h, "X-Content-Type-Options"))
            h["X-Content-Type-Options"] = "nosniff";
        // Anywhere owns framing (Content-Length is dropped and recomputed);
        // empty-body responses (e.g. 302) need no explicit length.
        if (bodyStr.length === 0) {
            h["Content-Length"] = "0";
        }
        core.doneOnce({
            response: {
                status: Number(statusCode) || 200,
                headers: h,
                body: bodyStr,
            },
        });
    }

    core._panelSaveGuard = false;
    function jsonReply(statusCode: unknown, obj: Record<string, unknown>, extraHeaders?: unknown) {
        // 面板请求期间任一 saveState 失败时，不假成功：ok/status:ok 改报保存失败。
        if (
            core._panelSaveGuard &&
            core._lastSaveFailed &&
            core.isPlainObject(obj) &&
            (obj.ok === true || obj.status === "ok")
        ) {
            // 含 QR poll status:ok
            obj = Object.assign({}, obj, {
                ok: false,
                status: "error",
                error: "保存失败：凭证未能落盘，请重试",
                msg: "保存失败：凭证未能落盘，请重试",
            });
            statusCode = 500;
        }
        // 本次保存发生容量修剪时把警告带回面板响应显式展示，
        // 不静默删账号后假装一切正常。
        if (
            core._panelSaveGuard &&
            core._lastPruneWarning &&
            core.isPlainObject(obj) &&
            obj.ok === true &&
            !obj.warning
        ) {
            obj = Object.assign({}, obj, { warning: core._lastPruneWarning });
        }
        syntheticResponse(
            statusCode,
            { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
            JSON.stringify(obj),
            extraHeaders,
        );
    }

    function htmlReply(status: unknown, html: unknown, extraHeaders?: unknown) {
        syntheticResponse(
            parseHttpStatusCode(status),
            {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "no-store",
                "X-Frame-Options": "DENY",
                "Content-Security-Policy": PANEL_CSP_HEADER,
            },
            html,
            extraHeaders,
        );
    }

    function redirectReply(location: unknown) {
        const loc = String(location || "");
        if (!core.isHttpsUrl(loc) && loc.indexOf(core.PANEL_PATH) !== 0) {
            return htmlReply("HTTP/1.1 400 Bad Request", "<h3>跳转地址不合法</h3>");
        }
        syntheticResponse(302, { Location: location, "Cache-Control": "no-store" }, "");
    }

    function htmlResponseReply(html: unknown) {
        const bodyStr = String(html || "");
        core.doneOnce({
            status: 200,
            headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "no-store",
                "Referrer-Policy": "no-referrer",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
                "Content-Security-Policy": PANEL_CSP_HEADER,
            },
            body: bodyStr,
        });
    }

    function htmlRedirectInResponse(location: unknown, title: unknown) {
        const rawUrl = String(location || core.PANEL_BASE);
        const safeUrl =
            core.isHttpsUrl(rawUrl) || rawUrl.indexOf(core.PANEL_PATH) === 0
                ? rawUrl
                : core.PANEL_BASE;
        const escUrl = core.escapeXml(safeUrl);
        const html =
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
            '<meta http-equiv="refresh" content="0;url=' +
            escUrl +
            '">' +
            "<title>" +
            core.escapeXml(title || "正在返回控制台") +
            "</title></head><body>" +
            '<p>登录成功，正在返回控制台... <a href="' +
            escUrl +
            '">点击继续</a></p>' +
            "<script>location.replace(" +
            JSON.stringify(safeUrl) +
            ");</script></body></html>";
        htmlResponseReply(html);
    }

    // ── prepare 瞬时故障分类（各渠道共用）─────────────────────
    // 网络异常 / HTTP 408·429·5xx 视为瞬时故障：本地凭据未过期时
    // 放行 cached 会话（diag=cached_unverified，不冒充活验）；
    // 明确过期/鉴权拒绝仍 fail-closed。无显式过期字段的渠道以
    // updatedAt（上次登录/续期成功）30 天内为「未证过期」窗口，
    // 放行不刷新 updatedAt，窗口不会被瞬时放行无限续命。
    const CACHED_FALLBACK_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
    function isTransientHttpStatus(status: unknown) {
        const n = Number(status || 0);
        return n === 408 || n === 429 || n >= 500;
    }
    function errLooksTransient(err: Record<string, unknown>) {
        const msg = String((err && err.message) || err || "");
        if (/blocked_upstream_host/i.test(msg)) return false;
        return /network|timeout|timed out|fetch|socket|econn|enotfound|eai_again|connection|temporar|unavailable|HTTP 5\d\d|HTTP 408|HTTP 429|空响应|解析失败|系统繁忙|服务异常|稍后再试/i.test(
            msg,
        );
    }
    function credUpdatedWithin(cred: Record<string, unknown>, maxAgeMs: number) {
        return (
            Boolean(cred) && core.freshAgeMs(cred.updatedAt, maxAgeMs || CACHED_FALLBACK_MAX_AGE_MS)
        );
    }

    // prepare 瞬时失败标记（按 game:channel 键控）：prepare 返回 null
    // 时把「瞬时故障」这一事实留给 verify 分类为 network_error，
    // 不与明确拒绝混成 expired（H5）。哨兵对象会污染 uni_sauth 的
    // session 判定，故用键控标记而非改 prepare 返回形状。
    const _prepareTransientByKey = Object.create(null);
    function markPrepareTransient(gid: string, ch: string) {
        _prepareTransientByKey[String(gid) + ":" + String(ch)] = true;
    }
    function clearPrepareTransient(gid: string, ch: string) {
        delete _prepareTransientByKey[String(gid) + ":" + String(ch)];
    }
    function consumePrepareTransient(gid: string, ch: string) {
        const k = String(gid) + ":" + String(ch);
        const v = Boolean(_prepareTransientByKey[k]);
        delete _prepareTransientByKey[k];
        return v;
    }

    return {
        CACHED_FALLBACK_MAX_AGE_MS,
        PANEL_CSP_HEADER,
        UPSTREAM_EXACT_HOSTS,
        UPSTREAM_HOST_SUFFIXES,
        _ioRecorder,
        _prepareTransientByKey,
        clearPrepareTransient,
        consumePrepareTransient,
        credUpdatedWithin,
        errLooksTransient,
        fetchDirect,
        formatErr,
        getResponseStatus,
        htmlRedirectInResponse,
        htmlReply,
        htmlResponseReply,
        isAllowedUpstreamUrl,
        isTransientHttpStatus,
        jsonReply,
        markPrepareTransient,
        parseHttpStatusCode,
        realnameJson,
        redirectReply,
        safeHostUrl,
        syntheticResponse,
        urlPortOf,
        withIoRecorder,
    };
}

export function createCore(env: EngineEnv) {
    const core = {
        env,
        _channelAccountIdResolver: null,
        _engineEpoch: "__epoch_read_failed__",
        _stateKeyCache: null,
        _lastSaveFailed: false,
        _lastBackupFailed: false,
        _lastPruneWarning: "",
        _auxIndexReadFailed: false,
        _panelSaveGuard: false,
    } as EngineCore;
    Object.assign(core, createCoreConfig(core));
    Object.assign(core, createCoreUtils(core));
    Object.assign(core, createCoreCrypto(core));
    Object.assign(core, createCoreState(core));
    Object.assign(core, createCoreStateCrypto(core));
    Object.assign(core, createCoreStateGuard(core));
    Object.assign(core, createCoreStateBackup(core));
    Object.assign(core, createCoreHttp(core));
    return {
        // ── Config, Constants & Route Patterns ──
        BASE64_RE: core.BASE64_RE,
        BRIDGE_CODE_PREFIX: core.BRIDGE_CODE_PREFIX,
        BRIDGE_EXCHANGE_KEY: core.BRIDGE_EXCHANGE_KEY,
        BRIDGE_EXCHANGE_TTL_MS: core.BRIDGE_EXCHANGE_TTL_MS,
        BRIDGE_TOKEN: core.BRIDGE_TOKEN,
        BRIDGE_UID: core.BRIDGE_UID,
        CHANNEL_COMMON: core.CHANNEL_COMMON,
        GAMES: core.GAMES,
        HEX_SHA256_RE: core.HEX_SHA256_RE,
        HOP_HEADER_RE: core.HOP_HEADER_RE,
        KUAISHOU_OAUTH_RE: core.KUAISHOU_OAUTH_RE,
        M4399_CB_RE: core.M4399_CB_RE,
        MODES: core.MODES,
        MPAY_CONFIG_RE: core.MPAY_CONFIG_RE,
        MPAY_CREATE_LOGIN_RE: core.MPAY_CREATE_LOGIN_RE,
        MPAY_EXCHANGE_TOKEN_RE: core.MPAY_EXCHANGE_TOKEN_RE,
        MPAY_GAME_USER_RE: core.MPAY_GAME_USER_RE,
        MPAY_LOGIN_METHODS_RE: core.MPAY_LOGIN_METHODS_RE,
        MPAY_QR_CV: core.MPAY_QR_CV,
        MPAY_QUERY_RE: core.MPAY_QUERY_RE,
        MPAY_USERS_API_RE: core.MPAY_USERS_API_RE,
        OPPO_BRIDGE_RE: core.OPPO_BRIDGE_RE,
        OPPO_WEB_RE: core.OPPO_WEB_RE,
        PANEL_BASE: core.PANEL_BASE,
        PANEL_PATH: core.PANEL_PATH,
        PANEL_RE: core.PANEL_RE,
        PANEL_TOKEN_GRACE_MS: core.PANEL_TOKEN_GRACE_MS,
        PANEL_TOKEN_KEY: core.PANEL_TOKEN_KEY,
        PANEL_TOKEN_TTL_MS: core.PANEL_TOKEN_TTL_MS,
        PENDING_LOGIN_TTL_MS: core.PENDING_LOGIN_TTL_MS,
        PLATFORM_ID: core.PLATFORM_ID,
        PLATFORM_LABEL: core.PLATFORM_LABEL,
        QR_POLL_CLAIM_TTL_MS: core.QR_POLL_CLAIM_TTL_MS,
        SAUTH_PLAN_PREFIX: core.SAUTH_PLAN_PREFIX,
        SAUTH_RE: core.SAUTH_RE,
        SCRIPT_VERSION: core.SCRIPT_VERSION,
        STATE_KEY: core.STATE_KEY,
        UC_RECHECK_CB_RE: core.UC_RECHECK_CB_RE,
        VIVO_CB_RE: core.VIVO_CB_RE,
        // ── Runtime Environment, Logging & General Helpers ──
        env: core.env,
        req: core.req,
        resp: core.resp,
        log: core.log,
        notify: core.notify,
        formatErr: core.formatErr,
        cloneJson: core.cloneJson,
        deepEqualJson: core.deepEqualJson,
        safeJsonParse: core.safeJsonParse,
        jsonObj: core.jsonObj,
        isPlainObject: core.isPlainObject,
        isDangerousKey: core.isDangerousKey,
        escapeXml: core.escapeXml,
        parseXmlTag: core.parseXmlTag,
        freshAgeMs: core.freshAgeMs,
        getGame: core.getGame,
        getModesForGame: core.getModesForGame,
        resolveGameId: core.resolveGameId,
        getChannelCfg: core.getChannelCfg,
        isValidChannelId: core.isValidChannelId,
        realnameJson: core.realnameJson,
        setChannelAccountIdResolver: core.setChannelAccountIdResolver,
        // ── Crypto, Hashing, Random & Encoding ──
        aes128CbcDecrypt: core.aes128CbcDecrypt,
        aes128CbcEncrypt: core.aes128CbcEncrypt,
        aes128CtrCrypt: core.aes128CtrCrypt,
        aes128EcbDecrypt: core.aes128EcbDecrypt,
        aes128EcbEncrypt: core.aes128EcbEncrypt,
        base64DecodeBytes: core.base64DecodeBytes,
        base64DecodeUtf8: core.base64DecodeUtf8,
        base64EncodeBytes: core.base64EncodeBytes,
        base64EncodeUtf8: core.base64EncodeUtf8,
        bytesToHexLower: core.bytesToHexLower,
        bytesToUtf8: core.bytesToUtf8,
        decryptStoredText: core.decryptStoredText,
        hexToBytes: core.hexToBytes,
        hmacSha1Base64: core.hmacSha1Base64,
        hmacSha256Base64: core.hmacSha256Base64,
        hmacSha256Hex: core.hmacSha256Hex,
        md5Hex: core.md5Hex,
        parseDerRsaSpki: core.parseDerRsaSpki,
        randomBytes: core.randomBytes,
        randomDigits: core.randomDigits,
        randomHex: core.randomHex,
        randomUuid: core.randomUuid,
        rsaOaepSha1Encrypt: core.rsaOaepSha1Encrypt,
        rsaPkcs1v15Encrypt: core.rsaPkcs1v15Encrypt,
        secureRandomInt: core.secureRandomInt,
        sha256Hex: core.sha256Hex,
        timingSafeEqual: core.timingSafeEqual,
        utf8ToBytes: core.utf8ToBytes,
        // ── HTTP, URL, Cookie & Reply Primitives ──
        doneOnce: core.doneOnce,
        encodeForm: core.encodeForm,
        encodeUrlQueryAllowed: core.encodeUrlQueryAllowed,
        fetchDirect: core.fetchDirect,
        findHeaderKey: core.findHeaderKey,
        getHeader: core.getHeader,
        getResponseStatus: core.getResponseStatus,
        htmlRedirectInResponse: core.htmlRedirectInResponse,
        htmlReply: core.htmlReply,
        htmlResponseReply: core.htmlResponseReply,
        isAllowedUpstreamUrl: core.isAllowedUpstreamUrl,
        isHostOrSubdomain: core.isHostOrSubdomain,
        isHttpsUrl: core.isHttpsUrl,
        isOppoStaticUrl: core.isOppoStaticUrl,
        isTransientHttpStatus: core.isTransientHttpStatus,
        jsonReply: core.jsonReply,
        mergeSetCookies: core.mergeSetCookies,
        parseCookieString: core.parseCookieString,
        parseQuery: core.parseQuery,
        quoteStrict: core.quoteStrict,
        redirectReply: core.redirectReply,
        safeHostUrl: core.safeHostUrl,
        serializeCookies: core.serializeCookies,
        syntheticResponse: core.syntheticResponse,
        urlHostOf: core.urlHostOf,
        withIoRecorder: core.withIoRecorder,
        // ── State, Storage, Backup & Account Management ──
        attachStateBase: core.attachStateBase,
        clearChannelCreds: core.clearChannelCreds,
        consumeSingleUseToken: core.consumeSingleUseToken,
        consumeTransientSlot: core.consumeTransientSlot,
        credUpdatedWithin: core.credUpdatedWithin,
        exportBackup: core.exportBackup,
        extractChannelUid: core.extractChannelUid,
        findChannelCredById: core.findChannelCredById,
        getChannelBucket: core.getChannelBucket,
        getChannelCred: core.getChannelCred,
        getGameState: core.getGameState,
        hasPersistentStore: core.hasPersistentStore,
        importBackup: core.importBackup,
        loadState: core.loadState,
        localRateLimit: core.localRateLimit,
        makeEmptyGameState: core.makeEmptyGameState,
        normalizeState: core.normalizeState,
        peekSauthPlan: core.peekSauthPlan,
        persistChannelBucket: core.persistChannelBucket,
        persistentClaimFresh: core.persistentClaimFresh,
        readSauthPlans: core.readSauthPlans,
        readTransientSlot: core.readTransientSlot,
        removeChannelAccount: core.removeChannelAccount,
        removeSauthPlan: core.removeSauthPlan,
        resetAllStoredData: core.resetAllStoredData,
        saveChannelCred: core.saveChannelCred,
        saveState: core.saveState,
        selectChannelAccount: core.selectChannelAccount,
        singleFlight: core.singleFlight,
        stateBackupWarning: core.stateBackupWarning,
        storeRead: core.storeRead,
        storeWrite: core.storeWrite,
        syncStateInPlace: core.syncStateInPlace,
        writeSauthPlan: core.writeSauthPlan,
        writeTransientSlot: core.writeTransientSlot,
        // ── Shared Login, QR & Prepare Helpers ──
        clearPrepareTransient: core.clearPrepareTransient,
        consumePrepareTransient: core.consumePrepareTransient,
        decodeSauthJsonFlexible: core.decodeSauthJsonFlexible,
        errLooksTransient: core.errLooksTransient,
        markPrepareTransient: core.markPrepareTransient,
        qrExpiredByAge: core.qrExpiredByAge,
        qrMsgLooksExpired: core.qrMsgLooksExpired,
        qrPendingSid: core.qrPendingSid,
        qrPollIsCurrent: core.qrPollIsCurrent,
        qrStaleResult: core.qrStaleResult,
        // ── Mutable Runtime State Accessors ──
        get _lastBackupFailed() {
            return core._lastBackupFailed;
        },
        set _lastBackupFailed(v) {
            core._lastBackupFailed = v;
        },
        get _lastPruneWarning() {
            return core._lastPruneWarning;
        },
        set _lastPruneWarning(v) {
            core._lastPruneWarning = v;
        },
        get _lastSaveFailed() {
            return core._lastSaveFailed;
        },
        set _lastSaveFailed(v) {
            core._lastSaveFailed = v;
        },
        get _panelSaveGuard() {
            return core._panelSaveGuard;
        },
        set _panelSaveGuard(v) {
            core._panelSaveGuard = v;
        },
    };
}
