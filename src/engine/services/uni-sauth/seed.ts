import type { ServiceCtx } from "../types";
export function installUniSauthSeed(ctx: ServiceCtx) {
    const {
        BASE64_RE,
        HEX_SHA256_RE,
        PANEL_BASE,
        SAUTH_PLAN_PREFIX,
        base64DecodeUtf8,
        base64EncodeUtf8,
        channelTraits,
        doneOnce,
        encodeUrlQueryAllowed,
        findHeaderKey,
        findSavedQrUser,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getEffectiveMode,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        hmacSha256Hex,
        isPlainObject,
        jsonReply,
        loadState,
        log,
        notify,
        parseJwtExp,
        peekSauthPlan,
        prepareChannelSession,
        quoteStrict,
        randomHex,
        readSauthPlans,
        refreshNeteaseQrAccessToken,
        removeSauthPlan,
        replaySavedQrUniSauth,
        req,
        resp,
        safeJsonParse,
        saveState,
        syncSavedQrOauth2,
        urlHostOf,
        utf8ToBytes,
        writeSauthPlan,
    } = ctx;
    function updateContentLength(headers: Record<string, unknown>, bodyText: unknown) {
        const contentLenKey = findHeaderKey(headers, "Content-Length");
        if (contentLenKey) {
            headers[contentLenKey] = String(utf8ToBytes(bodyText).length);
        }
    }

    function buildSimulatorSauthStr(
        seedObj: Record<string, unknown>,
        loginCh: unknown,
        appCh: unknown,
        username: unknown,
        strictValues: unknown,
        uid: string,
    ) {
        const orderedKeys = [
            "gameid",
            "login_channel",
            "app_channel",
            "platform",
            "username",
            "udid",
            "sessionid",
            "sdk_version",
            "ip",
            "aim_info",
            "deviceid",
            "get_access_token",
            "client_login_sn",
            "source_app_channel",
            "source_platform",
            "version",
            "pay_channel",
            "uid",
            "sdkuid",
            "full_uid",
            "session",
            "device_id",
        ];
        const skipKeys = {
            sdk_udid: 1,
            channel_gameid: 1,
            sdk_ext_info: 1,
            hostid: 1,
            sdklog: 1,
            is_unisdk_guest: 1,
        };
        const m: Record<string, unknown> = {};
        for (const k of Object.keys(seedObj || {})) {
            if (
                !(skipKeys as Record<string, unknown>)[k] &&
                (seedObj as Record<string, unknown>)[k] !== undefined &&
                (seedObj as Record<string, unknown>)[k] !== null
            ) {
                m[k] = (seedObj as Record<string, unknown>)[k];
            }
        }
        const finalUid = String(uid || m.sdkuid || "");
        if (username) {
            m.username = username;
            m.full_uid = username;
        }
        if (loginCh) m.login_channel = loginCh;
        if (appCh) {
            m.app_channel = appCh;
            m.pay_channel = appCh;
            if (!m.source_app_channel) m.source_app_channel = appCh;
        }
        if (!m.source_platform && m.platform) m.source_platform = m.platform;
        if (m.sdk_version) m.version = m.sdk_version;
        if (finalUid) {
            m.uid = finalUid;
            m.sdkuid = finalUid;
        }
        if (m.sessionid !== undefined && m.sessionid !== null) m.session = m.sessionid;
        if (m.deviceid !== undefined && m.deviceid !== null) m.device_id = m.deviceid;

        const parts: string[] = [];
        const seen: Record<string, unknown> = {};
        const encodeVal = (k: unknown, v: unknown) => {
            // strictValues（华为等渠道要求）：连 !'()* 也百分号编码；
            // 非 strict 与官方模拟器一致用 encodeURIComponent。
            const s = strictValues
                ? quoteStrict(v)
                : encodeURIComponent(String(v === undefined || v === null ? "" : v));
            return k === "username" || k === "full_uid" ? s.replace(/%40/g, "@") : s;
        };
        for (const k of orderedKeys) {
            if (Object.hasOwn(m, k)) {
                parts.push(k + "=" + encodeVal(k, m[k]));
                seen[k] = 1;
            }
        }
        for (const k of Object.keys(m)) {
            if (!seen[k]) parts.push(k + "=" + encodeVal(k, m[k]));
        }
        return parts.join("&");
    }
    Object.assign(ctx, { buildSimulatorSauthStr, updateContentLength });
}
