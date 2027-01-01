import type { ChannelCtx } from "../types";
// Channel section installed onto the shared factory context.
export function installKuaishouOauth(ctx: ChannelCtx) {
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
    const { kuaishouMatchCallbackLocation } = ctx;
    function handleKuaishouOauthResponse() {
        const state = loadState();
        const status = getResponseStatus(resp);
        const loc = getHeader(resp.headers, "Location");
        if (loc) {
            const cbUrl = kuaishouMatchCallbackLocation(state, loc);
            if (cbUrl) {
                const hdrs = Object.assign({}, resp.headers || {});
                const locKey = findHeaderKey(hdrs, "Location") || "Location";
                hdrs[locKey] = cbUrl;
                return doneOnce({ status, headers: hdrs });
            }
        }
        if (typeof resp.body === "string" && resp.body.trim().startsWith("{")) {
            try {
                const obj = safeJsonParse(resp.body);
                if (isPlainObject(obj) && typeof obj.location === "string") {
                    const cbUrl = kuaishouMatchCallbackLocation(state, obj.location);
                    if (cbUrl) {
                        obj.location = cbUrl;
                        const out = JSON.stringify(obj);
                        const hdrs = Object.assign({}, resp.headers || {});
                        for (const k of Object.keys(hdrs)) {
                            if (/^(?:content-length|content-encoding|transfer-encoding)$/i.test(k))
                                delete hdrs[k];
                        }
                        return doneOnce({ status, headers: hdrs, body: out });
                    }
                }
            } catch (_) {}
        }
        return doneOnce({});
    }
    Object.assign(ctx, { handleKuaishouOauthResponse });
}
