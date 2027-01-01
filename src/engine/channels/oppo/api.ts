import type { ChannelCtx } from "../types";
import { asJson } from "../types";
// OPPO request/response handlers and channel contract.
export function installOppoApi(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        HOP_HEADER_RE,
        OPPO_BRIDGE_RE,
        OPPO_WEB_RE,
        PANEL_BASE,
        PANEL_PATH,
        PENDING_LOGIN_TTL_MS,
        aes128CtrCrypt,
        base64DecodeBytes,
        base64DecodeUtf8,
        base64EncodeBytes,
        base64EncodeUtf8,
        bytesToUtf8,
        doneOnce,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        findHeaderKey,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        hmacSha1Base64,
        isHostOrSubdomain,
        isOppoStaticUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        jsonReply,
        loadState,
        markPrepareTransient,
        md5Hex,
        notify,
        parseCookieString,
        parseDerRsaSpki,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaOaepSha1Encrypt,
        safeHostUrl,
        safeJsonParse,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        syntheticResponse,
        timingSafeEqual,
        urlHostOf,
        utf8ToBytes,
    } = ctx;
    const {
        completeOppoWebLogin,
        ensureOppoDevice,
        isOppoWebActive,
        oppoBuildVerifyUrl,
        oppoInjectHtml,
        pollOppoQr,
        prepareOppoSession,
        startOppoQr,
    } = ctx;

    // ── Channel 5b: OPPO Handlers ─────────────────────────────

    const OPPO_BRIDGE_ORIGIN_RE = /^https:\/\/(?:muc|safe|id|titan)\.heytap\.com$/i;
    function oppoBridgeCorsHeaders(origin: unknown) {
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "600",
            Vary: "Origin",
        };
    }

    async function handleOppoBridgeRequest(subPath: unknown) {
        const origin = getHeader(req.headers, "Origin");
        const cors = OPPO_BRIDGE_ORIGIN_RE.test(origin as string)
            ? oppoBridgeCorsHeaders(origin)
            : null;
        if (String(req.method || "").toUpperCase() === "OPTIONS") {
            if (!cors) return jsonReply(403, { ok: false, error: "bad_origin" });
            return syntheticResponse(204, cors, "");
        }
        if (String(req.method || "").toUpperCase() !== "POST") {
            return jsonReply(405, { ok: false, error: "method_not_allowed" }, cors);
        }
        if (String(req.body || "").length > 524288) {
            return jsonReply(413, { ok: false, error: "body_too_large" }, cors);
        }
        // 来源 fail-closed：Origin 必须存在且为 heytap 登录子域；
        // Referer 若存在也必须是 heytap 域。
        if (!cors) return jsonReply(403, { ok: false, error: "bad_origin" });
        const referer = getHeader(req.headers, "Referer");
        if (referer && !isHostOrSubdomain(urlHostOf(referer), "heytap.com")) {
            return jsonReply(403, { ok: false, error: "bad_origin" }, cors);
        }
        const body = safeJsonParse(req.body || "", null);
        if (!isPlainObject(body)) return jsonReply(400, { ok: false, error: "invalid_json" }, cors);
        const state = loadState();
        const pend = isPlainObject(state.pendingOppoWeb) ? state.pendingOppoWeb : null;
        // nonce 只经 HttpOnly cookie（页面脚本读不到）；header/body 仅作
        // 非浏览器客户端兼容，注入脚本不再携带 nonce。
        const cookieJar = parseCookieString(getHeader(req.headers, "Cookie"));
        const nonce = String(cookieJar.__oppo_bridge_nonce || "");
        if (
            !pend ||
            !getGame(asJson(pend).gameId) ||
            !asJson(pend).nonce ||
            !freshAgeMs(asJson(pend).createdAt, PENDING_LOGIN_TTL_MS) ||
            !timingSafeEqual(nonce, String(asJson(pend).nonce))
        ) {
            return jsonReply(403, { ok: false, error: "no_pending_oppo_login" }, cors);
        }
        const gid = asJson(pend).gameId;
        try {
            if (subPath === "/auth_verify") {
                // 防签名预言机：字段白名单校验 + 每 pending 最多 5 次
                const oc = CHANNEL_COMMON.oppo;
                const fieldOk = (v: unknown, max: unknown) =>
                    v === undefined ||
                    v === null ||
                    (typeof v === "string" && v.length <= Number(max) && /^[\w.\-+/=:]*$/.test(v));
                if (
                    (body.bizk && String(body.bizk) !== oc.bizk) ||
                    (body.appId &&
                        String(body.appId) !== oc.appId &&
                        String(body.appId) !== "3574817") ||
                    !fieldOk(body.businessId, 128) ||
                    !fieldOk(body.processToken, 512) ||
                    !fieldOk(body.bizs, 512)
                ) {
                    return jsonReply(400, { ok: false, error: "invalid_auth_verify_params" }, cors);
                }
                asJson(pend).authVerifyCount = Number(asJson(pend).authVerifyCount || 0) + 1;
                if (Number(asJson(pend).authVerifyCount) > 5) {
                    return jsonReply(429, { ok: false, error: "auth_verify_rate_limited" }, cors);
                }
                state.pendingOppoWeb = pend;
                if (!saveState(state))
                    return jsonReply(500, { ok: false, error: "state_save_failed" }, cors);
                const dev = ensureOppoDevice(state, gid, "");
                const verifyUrl = await oppoBuildVerifyUrl(dev, body);
                return jsonReply(200, { ok: true, verifyUrl }, cors);
            }
            if (subPath === "/complete") {
                // claim 而非预清 pending：并发 complete 只允许一个进行，
                // 成功后 completeOppoWebLogin 清 pending（一次性消费），
                // 失败释放 claim，注入脚本可重试，不会 403 永久卡死。
                if (asJson(pend).claimId && freshAgeMs(asJson(pend).claimAt, 45000)) {
                    return jsonReply(409, { ok: false, error: "oppo_complete_in_progress" }, cors);
                }
                const claimId = randomHex(16);
                asJson(pend).claimId = claimId;
                asJson(pend).claimAt = Date.now();
                state.pendingOppoWeb = pend;
                if (!saveState(state))
                    return jsonReply(500, { ok: false, error: "state_save_failed" }, cors);
                try {
                    const res = await completeOppoWebLogin(state, gid, body.loginResp || body);
                    const clearCookie =
                        "__oppo_bridge_nonce=; Path=/__oppo_bridge; " +
                        "Max-Age=0; Secure; HttpOnly; SameSite=Strict";
                    return jsonReply(
                        200,
                        res,
                        Object.assign({}, cors, { "Set-Cookie": clearCookie }),
                    );
                } catch (err) {
                    try {
                        const fresh = loadState();
                        const fp = isPlainObject(fresh.pendingOppoWeb)
                            ? fresh.pendingOppoWeb
                            : null;
                        if (fp && fp.claimId === claimId) {
                            delete fp.claimId;
                            delete fp.claimAt;
                            fresh.pendingOppoWeb = fp;
                            saveState(fresh);
                        }
                    } catch (_) {}
                    throw err;
                }
            }
            return jsonReply(404, { ok: false, error: "not_found" }, cors);
        } catch (err) {
            return jsonReply(200, { ok: false, error: formatErr(err) }, cors);
        }
    }

    function isOppoInjectableRequest(url: string) {
        if (String(req.method || "GET").toUpperCase() !== "GET") return false;
        const path = String(url || "").split(/[?#]/)[0];
        if (/\/(?:api|ajax|rest)(?:\/|$)/i.test(path)) return false;
        const accept = String(getHeader(req.headers, "Accept") || "").toLowerCase();
        const dest = String(getHeader(req.headers, "Sec-Fetch-Dest") || "").toLowerCase();
        if (dest && dest !== "document" && dest !== "iframe") return false;
        return !accept || accept.indexOf("text/html") !== -1 || accept.indexOf("*/*") !== -1;
    }
    function handleOppoWebRequest(url: string) {
        const state = loadState();
        if (!isOppoWebActive(state, url) || isOppoStaticUrl(url) || !isOppoInjectableRequest(url)) {
            return doneOnce({});
        }
        const reqHdrs = Object.assign({}, req.headers || {});
        const uaKey = findHeaderKey(reqHdrs, "User-Agent");
        if (uaKey) delete reqHdrs[uaKey];
        reqHdrs["User-Agent"] = String(CHANNEL_COMMON.oppo.webviewUa);
        // bridge nonce cookie 不转发给 heytap 上游
        const cookieKey = findHeaderKey(reqHdrs, "Cookie");
        if (cookieKey) {
            const jar = parseCookieString(reqHdrs[cookieKey]);
            delete jar.__oppo_bridge_nonce;
            const ck = serializeCookies(jar);
            if (ck) reqHdrs[cookieKey] = ck;
            else delete reqHdrs[cookieKey];
        }
        // 请求相代理：响应相才能回填 Set-Cookie(HttpOnly nonce) 并保真
        // status/Content-Type；不剥 X-Frame-Options/CSP（fail-closed，
        // 上游若禁止内嵌/内联脚本则注入不生效，不绕过其安全策略）。
        return doneOnce({ headers: reqHdrs, proxyFirst: true });
    }

    function handleOppoWebResponse(url: string) {
        const state = loadState();
        if (!isOppoWebActive(state, url) || isOppoStaticUrl(url) || !isOppoInjectableRequest(url)) {
            return doneOnce({});
        }
        const status = getResponseStatus(resp);
        const ct = String(getHeader(resp.headers, "Content-Type") || "").toLowerCase();
        if (
            status !== 200 ||
            ct.indexOf("text/html") === -1 ||
            typeof resp.body !== "string" ||
            !resp.body
        ) {
            return doneOnce({});
        }
        const po = state.pendingOppoWeb;
        const gid = resolveGameId(
            (isPlainObject(po) && asJson(po).gameId) || state.redirectGame || state.panelGame,
        );
        const dev = ensureOppoDevice(state, gid, "");
        const outHdrs = Object.assign({}, resp.headers || {});
        for (const k of Object.keys(outHdrs)) {
            if (HOP_HEADER_RE.test(k)) delete outHdrs[k];
        }
        const injected = oppoInjectHtml(resp.body, dev, gid);
        return doneOnce({
            status,
            headers: outHdrs,
            body: injected,
            setCookie:
                "__oppo_bridge_nonce=" +
                String(asJson(po).nonce) +
                "; Path=/__oppo_bridge; Max-Age=600; Secure; HttpOnly; SameSite=Strict",
        });
    }

    Object.assign(ctx, {
        handleOppoBridgeRequest,
        handleOppoWebRequest,
        handleOppoWebResponse,
    });
}
