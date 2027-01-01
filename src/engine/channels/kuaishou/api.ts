import type { ChannelCtx } from "../types";
import { asJson } from "../types";
// Channel section installed onto the shared factory context.
export function installKuaishouApi(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        KUAISHOU_OAUTH_RE,
        PANEL_BASE,
        PENDING_LOGIN_TTL_MS,
        credUpdatedWithin,
        doneOnce,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        findHeaderKey,
        formatErr,
        freshAgeMs,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        isHostOrSubdomain,
        isPlainObject,
        isTransientHttpStatus,
        loadState,
        markPrepareTransient,
        notify,
        parseQuery,
        randomHex,
        randomUuid,
        req,
        resolveGameId,
        resp,
        safeJsonParse,
        saveChannelCred,
        saveState,
        timingSafeEqual,
        urlHostOf,
    } = ctx;
    function ensureKuaishouDevice(state: unknown, gameId: string) {
        const gs = getGameState(state, gameId);
        let d = isPlainObject(gs.devices.kuaishou_new) ? gs.devices.kuaishou_new : null;
        if (!d || !d.did || !d.udid) {
            d = {
                did: "ANDROID_" + randomHex(16),
                udid: randomUuid(),
            };
            gs.devices.kuaishou_new = d;
            saveState(state);
        }
        return d;
    }

    function kuaishouCallbackPrefix(cfg: Record<string, unknown>) {
        const pkg = String((cfg && cfg.package_name) || "").trim();
        return pkg ? pkg + "://login/result" : "";
    }

    function kuaishouBuildLoginUrl(
        cfg: Record<string, unknown>,
        forceLogin: unknown,
        oauthState: unknown,
    ) {
        const kc = CHANNEL_COMMON.kuaishou;
        const appId = String((cfg && cfg.app_id) || "").trim();
        const redirectUri = kuaishouCallbackPrefix(cfg);
        if (!appId || !redirectUri) throw new Error("缺少快手渠道参数");
        const query =
            "app_id=" +
            encodeURIComponent(appId) +
            "&response_type=code" +
            "&state=" +
            encodeURIComponent(String(oauthState || "")) +
            "&scope=" +
            encodeURIComponent(String(kc.defaultScope)) +
            "&redirect_uri=" +
            encodeURIComponent(redirectUri);
        if (forceLogin) {
            const followUrl = "https://open.kuaishou.com/oauth2/web/api/redirect?" + query;
            const stsUrl =
                "https://open.kuaishou.com/oauth2/web/api/sts?followUrl=" +
                encodeURIComponent(followUrl);
            return (
                "https://open.kuaishou.com/web/oauth/login?sid=kuaishou.oauth&callback=" +
                encodeURIComponent(stsUrl)
            );
        }
        return kc.oauthAuthorizeUrl + "?" + query;
    }

    function kuaishouMatchCallbackLocation(state: Record<string, unknown>, loc: unknown) {
        const raw = String(loc || "").trim();
        if (!raw) return null;
        const m = /^([a-z0-9._-]+):\/\/login\/result(?:\?([^#]*))?$/i.exec(raw);
        if (!m) return null;
        const schemePkg = m[1].toLowerCase();
        const qs = m[2] || "";
        // 与本次发起的 pending 绑定：游戏包名匹配 + 未过期；state
        // 仿 VIVO：回传了就必须匹配，缺失不直接失败（无证据服务端
        // 必回传 state，强校验会让刚授权也进不去），改靠 pending
        // 存在+时效+回调侧一次性消费绑定。
        const pk = state && isPlainObject(state.pendingKuaishou) ? state.pendingKuaishou : null;
        if (
            !pk ||
            !getGame(pk.gameId) ||
            !pk.state ||
            !freshAgeMs(pk.createdAt, PENDING_LOGIN_TTL_MS)
        ) {
            return null;
        }
        const cfg = getChannelCfg(pk.gameId, "kuaishou_new");
        if (
            !cfg ||
            String(cfg.package_name || "")
                .trim()
                .toLowerCase() !== schemePkg
        )
            return null;
        const q = parseQuery(qs);
        if (q.state !== undefined && !timingSafeEqual(String(q.state), String(pk.state)))
            return null;
        return (
            PANEL_BASE +
            "/kuaishou/callback/" +
            encodeURIComponent(String(pk.gameId)) +
            (qs ? "?" + qs : "")
        );
    }

    function kuaishouBuildHeaders(
        cfg: unknown,
        dev: unknown,
        contentType: unknown,
        gameToken: string,
        gameId: string,
    ) {
        const kc = CHANNEL_COMMON.kuaishou;
        const cfgView = (cfg || {}) as Record<string, unknown>;
        const devView = (dev || {}) as Record<string, unknown>;
        const appId = String(cfgView.app_id || "").trim();
        const pkg = String(cfgView.package_name || "").trim();
        const did = String(devView.did || "").trim();
        const cookieParts = ["app_id=" + appId];
        if (did) cookieParts.push("did=" + did);
        cookieParts.push("language=zh-CN");
        if (gameToken) cookieParts.push("game_token=" + gameToken);
        if (gameId) cookieParts.push("game_id=" + gameId);

        const headers: Record<string, unknown> = {};
        if (contentType) headers["Content-Type"] = contentType;
        headers["Cookie"] = cookieParts.join("; ");
        headers["device-id"] = did;
        headers["kanas-device-id"] = did;
        headers["os"] = "ANDROID_PHONE";
        headers["os-version"] = "14";
        headers["device-model"] = "Pixel+6";
        headers["device-rom"] = "Android";
        headers["network-type"] = "WIFI";
        headers["sdk-version"] = kc.defaultAllinSdkVersion;
        headers["kwai-sdk-version"] = kc.defaultKwaiSdkVersion;
        headers["app-version"] = String(cfgView.version_name || "1.0.0");
        headers["app-version-code"] = String(cfgView.version_code || "100");
        headers["packageName"] = pkg;
        headers["channel"] = "ks";
        headers["user-agent"] = "game-cloud-sdk";
        headers["sdk-branch"] = "fixLoginRiskControl";
        headers["locale"] = "zh_CN";
        headers["context-app-id"] = appId;
        return headers;
    }

    function kuaishouRealnameType(certificated: unknown, adult: unknown) {
        if (!certificated) return 2;
        return adult ? 0 : 1;
    }

    function kuaishouParseUserInfo(obj: unknown) {
        if (!isPlainObject(obj)) return null;
        const nick = String(obj.user_name || "").trim();
        const hasRealnameFields = Object.hasOwn(obj, "certificated") || Object.hasOwn(obj, "adult");
        if (!nick && !hasRealnameFields) return null;
        return {
            nick,
            certificated: obj.certificated === true,
            adult: obj.adult === true,
            hasRealnameFields,
        };
    }

    // M3：不再发明 6 小时 expireAt。无过期字段置未知（0），prepare
    // 以 updatedAt 节奏复查、过期/未知先 user_info 活验，不判死。
    const KUAISHOU_RECHECK_MS = 6 * 60 * 60 * 1000;
    function kuaishouTokenExpireAt(json: unknown) {
        if (isPlainObject(json)) {
            const dur = Number(json.expires_in || json.expire_in || json.token_expires_in || 0);
            if (dur > 0 && dur < 31536000) return Date.now() + dur * 1000;
            const abs = Number(
                json.expire_time ||
                    json.expires_at ||
                    json.token_expire_time ||
                    json.expireTime ||
                    0,
            );
            if (abs > 0) return abs < 1e12 ? abs * 1000 : abs;
        }
        return 0;
    }
    function kuaishouEffectiveExpireAt(cred: Record<string, unknown>) {
        const exp = Number((cred && cred.gameTokenExpireAt) || 0);
        return exp > 0 ? exp : 0;
    }

    async function kuaishouExchangeOauthCode(cfg: unknown, dev: unknown, code: unknown) {
        const kc = CHANNEL_COMMON.kuaishou;
        const body = JSON.stringify({ code: String(code || "") });
        const resp = await fetchDirect(
            String(kc.gameApiHost) + String(kc.pathGameLogin),
            "POST",
            kuaishouBuildHeaders(cfg, dev, "application/json; charset=utf-8", "", ""),
            body,
        );
        if (Number(resp.statusCode) !== 200) {
            throw new Error("快手登录接口异常 (HTTP " + resp.statusCode + ")");
        }
        let json: unknown = null;
        try {
            json = safeJsonParse(String(resp.body || ""));
        } catch (_) {
            throw new Error("快手登录响应解析失败");
        }
        const result = Number(json && asJson(json).result !== undefined ? asJson(json).result : -1);
        if (result !== 1) {
            const errMsg =
                String((json && asJson(json).error_msg) || "").trim() ||
                (result === 100201116
                    ? "该快手账号已被封禁"
                    : "快手登录失败 (code=" + result + ")");
            throw new Error(errMsg);
        }
        const gameId = String((json && asJson(json).game_id) || "").trim();
        const gameToken = String((json && asJson(json).game_token) || "").trim();
        if (!gameId || !gameToken) throw new Error("快手登录未返回有效凭据");
        return {
            gameId,
            gameToken,
            refreshToken: String((json && asJson(json).refresh_token) || "").trim(),
            gameTokenExpireAt: kuaishouTokenExpireAt(json),
            userInfo: kuaishouParseUserInfo(json && asJson(json).user_info),
        };
    }

    async function kuaishouRefreshGameToken(
        cfg: unknown,
        dev: unknown,
        refreshToken: unknown,
        gameId: string,
    ) {
        const kc = CHANNEL_COMMON.kuaishou;
        const form = encodeForm({
            refresh_token: String(refreshToken || ""),
            game_id: String(gameId || ""),
        });
        const resp = await fetchDirect(
            String(kc.gameApiHost) + String(kc.pathRefreshToken),
            "POST",
            kuaishouBuildHeaders(cfg, dev, "application/x-www-form-urlencoded", "", ""),
            form,
        );
        if (Number(resp.statusCode) !== 200) {
            throw new Error("快手续期异常 (HTTP " + resp.statusCode + ")");
        }
        let json: unknown = null;
        try {
            json = safeJsonParse(String(resp.body || ""));
        } catch (_) {
            throw new Error("快手续期响应解析失败");
        }
        const result = Number(json && asJson(json).result !== undefined ? asJson(json).result : -1);
        if (result !== 1) throw new Error("快手续期失败 (code=" + result + ")");
        const newToken = String((json && asJson(json).game_token) || "").trim();
        if (!newToken) throw new Error("快手续期未返回有效 token");
        return {
            gameId: String((json && asJson(json).game_id) || "").trim() || String(gameId || ""),
            gameToken: newToken,
            refreshToken: String((json && asJson(json).refresh_token) || "").trim(),
            gameTokenExpireAt: kuaishouTokenExpireAt(json),
            userInfo: kuaishouParseUserInfo(json && asJson(json).user_info),
        };
    }

    async function kuaishouQueryUserInfo(
        cfg: unknown,
        dev: unknown,
        gameId: string,
        gameToken: unknown,
        diagOut: Record<string, unknown>,
    ) {
        const kc = CHANNEL_COMMON.kuaishou;
        const url =
            String(kc.gameApiHost) +
            String(kc.pathUserInfo) +
            "?game_id=" +
            encodeURIComponent(String(gameId || ""));
        let resp;
        try {
            resp = await fetchDirect(
                url,
                "GET",
                kuaishouBuildHeaders(cfg, dev, "", String(gameToken || ""), gameId),
            );
        } catch (err) {
            if (diagOut && errLooksTransient(err)) diagOut.transient = true;
            return null;
        }
        if (Number(resp.statusCode) !== 200) {
            if (diagOut && isTransientHttpStatus(resp.statusCode)) diagOut.transient = true;
            else if (diagOut) diagOut.explicit = true;
            return null;
        }
        let json: unknown = null;
        try {
            json = safeJsonParse(String(resp.body || ""));
        } catch (_) {
            if (diagOut) diagOut.transient = true;
            return null;
        }
        if (Number(json && asJson(json).result !== undefined ? asJson(json).result : -1) !== 1) {
            if (diagOut) diagOut.explicit = true;
            return null;
        }
        // M3：result=1 即活验成功，profile 为空也算成功（不覆盖
        // 已有 nick/realname）。
        return (
            kuaishouParseUserInfo(json) || {
                nick: "",
                certificated: false,
                adult: false,
                hasRealnameFields: false,
                profileEmpty: true,
            }
        );
    }
    Object.assign(ctx, {
        KUAISHOU_RECHECK_MS,
        ensureKuaishouDevice,
        kuaishouBuildHeaders,
        kuaishouBuildLoginUrl,
        kuaishouCallbackPrefix,
        kuaishouEffectiveExpireAt,
        kuaishouExchangeOauthCode,
        kuaishouMatchCallbackLocation,
        kuaishouParseUserInfo,
        kuaishouQueryUserInfo,
        kuaishouRealnameType,
        kuaishouRefreshGameToken,
        kuaishouTokenExpireAt,
    });
}
