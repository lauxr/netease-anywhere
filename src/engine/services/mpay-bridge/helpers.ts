import type { ServiceCtx } from "../types";
export function installMpayHelpers(ctx: ServiceCtx) {
    const {
        BRIDGE_CODE_PREFIX,
        BRIDGE_EXCHANGE_KEY,
        BRIDGE_EXCHANGE_TTL_MS,
        BRIDGE_TOKEN,
        BRIDGE_UID,
        HOP_HEADER_RE,
        MODES,
        MPAY_QR_CV,
        base64DecodeUtf8,
        base64EncodeUtf8,
        buildChannelDisplayNames,
        buildChannelModeAliases,
        channelTraits,
        consumeTransientSlot,
        decodeSauthJsonFlexible,
        doneOnce,
        fetchDirect,
        findChannelCredById,
        freshAgeMs,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        hmacSha256Hex,
        isDangerousKey,
        isPlainObject,
        isValidChannelId,
        jsonReply,
        loadState,
        log,
        makeEmptyGameState,
        parseCookieString,
        parseQuery,
        quoteStrict,
        randomHex,
        readTransientSlot,
        req,
        resolveGameId,
        resp,
        safeJsonParse,
        saveState,
        sha256Hex,
        writeTransientSlot,
    } = ctx;
    function shortMpayGameId(raw: unknown) {
        const s = String(raw || "");
        const idx = s.lastIndexOf("-");
        return idx >= 0 ? s.slice(idx + 1) : s;
    }

    function getUrlQueryParam(url: string, key: unknown) {
        const qIdx = String(url || "").indexOf("?");
        if (qIdx === -1) return "";
        const q = parseQuery(String(url).slice(qIdx + 1));
        return q[String(key)] !== undefined ? String(q[String(key)]) : "";
    }

    function replaceUrlQueryParam(url: string, key: string, value: unknown) {
        const s = String(url || "");
        const qIdx = s.indexOf("?");
        if (qIdx === -1) return s + "?" + quoteStrict(key) + "=" + quoteStrict(value);
        const base = s.slice(0, qIdx);
        const parts = s.slice(qIdx + 1).split("&");
        let replaced = false;
        for (let i = 0; i < parts.length; i++) {
            const eq = parts[i].indexOf("=");
            const k = eq >= 0 ? parts[i].slice(0, eq) : parts[i];
            if (k === key) {
                parts[i] = key + "=" + quoteStrict(value);
                replaced = true;
            }
        }
        if (!replaced) parts.push(key + "=" + quoteStrict(value));
        return base + "?" + parts.join("&");
    }

    const PARAM_MODE_MAP = Object.assign(
        {
            跟随面板: "",
            panel: "",
            官服iOS: "ios",
            "官服 iOS": "ios",
            ios: "ios",
            官服安卓: "official",
            official: "official",
        },
        buildChannelModeAliases(),
    );

    const _paramOverrideCache = Object.create(null);
    function getParamModeOverride(gameId: string) {
        if (gameId in _paramOverrideCache) return _paramOverrideCache[gameId];
        const result = computeParamModeOverride(gameId);
        _paramOverrideCache[gameId] = result;
        return result;
    }
    function computeParamModeOverride(gameId: string) {
        try {
            if (
                typeof Anywhere !== "object" ||
                !Anywhere ||
                !Anywhere.params ||
                typeof Anywhere.params.get !== "function"
            ) {
                return "";
            }
            const raw = String(Anywhere.params.get("mode_" + gameId) || "").trim();
            if (!raw) return "";
            const mapped = Object.hasOwn(PARAM_MODE_MAP, raw) ? PARAM_MODE_MAP[raw] : "";
            if (!mapped) return "";
            if (mapped === "ios" || mapped === "official") return mapped;
            return getChannelCfg(gameId, mapped) ? mapped : "";
        } catch (_) {
            return "";
        }
    }

    function getEffectiveMode(gameId: string, gs: Record<string, unknown>) {
        return getParamModeOverride(gameId) || (gs && gs.activeMode) || "ios";
    }

    function isQrBridgeReady(state: unknown, gameId: string) {
        const game = getGame(gameId);
        if (!state || !game) return false;
        const gs = getGameState(state, gameId);
        const m = getEffectiveMode(gameId, gs);
        return (
            m !== "official" &&
            m !== "ios" &&
            Boolean(getChannelCfg(gameId, m)) &&
            Boolean(getChannelCred(gs, m))
        );
    }

    function buildBridgeUserResp(
        state: unknown,
        gameId: string,
        modeOverride: unknown,
        accountIdOverride: unknown,
    ) {
        const gid = resolveGameId(gameId);
        const gs = state ? getGameState(state, gid) : makeEmptyGameState();
        const mode = modeOverride || gs.activeMode || "ios";
        const cred = accountIdOverride
            ? findChannelCredById(gs, mode, accountIdOverride)
            : getChannelCred(gs, mode);
        const modeMeta = MODES.find((x) => x.id === mode);
        const label =
            cred && cred.nick ? String(cred.nick) : modeMeta ? modeMeta.name : "渠道服账号";
        const clientDataB64 = base64EncodeUtf8(JSON.stringify({ display_username: label }));
        const modeTraits = channelTraits(mode);
        const provenAdult = Boolean(
            cred && modeTraits && modeTraits.isProvenAdult && modeTraits.isProvenAdult(cred),
        );
        return {
            user: {
                id: BRIDGE_UID,
                token: BRIDGE_TOKEN,
                login_type: 1,
                login_channel: "netease",
                account: "netease_channel_bridge",
                client_username: label,
                display_username: label,
                nickname: label,
                avatar: "",
                bind_user_id: "",
                client_data: clientDataB64,
                need_aas: provenAdult ? 0 : 1,
                need_mask: 0,
                realname_status: provenAdult ? 2 : 0,
                realname_verify_status: provenAdult ? 2 : 0,
                verify_status: 0,
                mobile_bind_status: 0,
                related_login_status: 0,
                detect_is_new_user: false,
                is_new: false,
            },
            ext_info: {},
        };
    }
    Object.assign(ctx, {
        PARAM_MODE_MAP,
        _paramOverrideCache,
        buildBridgeUserResp,
        computeParamModeOverride,
        getEffectiveMode,
        getParamModeOverride,
        getUrlQueryParam,
        isQrBridgeReady,
        replaceUrlQueryParam,
        shortMpayGameId,
    });
}
