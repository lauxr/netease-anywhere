import type { ChannelCtx } from "../types";
// Channel section installed onto the shared factory context.
export function installUcRecheck(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        PANEL_BASE,
        UC_RECHECK_CB_RE,
        aes128CbcDecrypt,
        aes128CbcEncrypt,
        base64DecodeBytes,
        base64EncodeBytes,
        bytesToUtf8,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        htmlReply,
        isHttpsUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        loadState,
        localRateLimit,
        log,
        markPrepareTransient,
        md5Hex,
        notify,
        parseDerRsaSpki,
        parseQuery,
        randomBytes,
        randomHex,
        randomUuid,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaPkcs1v15Encrypt,
        saveChannelCred,
        saveState,
        sha256Hex,
        utf8ToBytes,
    } = ctx;
    // ── 九游二次安全验证（上游 v2.2.1）──────────────────────────
    // 发码/登录触发风控（112/113/213）时返回 authUrl，面板弹验证页；
    // 验证完成跳 http://mikasa.ackerman/login/onRecheckSuccess?auth_code=
    // 由 router 合成回调页并把 authCode 存 pendingUcRecheck，面板轮询
    // 取回后带 authCode 重发原请求。authUrl 只放行 https。
    function ucAppendRedirectUri(rawUrl: unknown, cbUrl: unknown) {
        const u = String(rawUrl || "").trim();
        if (!u || !cbUrl) return u;
        const enc = encodeURIComponent(String(cbUrl));
        if (/([?&])redirect_uri=[^&#]*/i.test(u)) {
            return u.replace(/([?&])redirect_uri=[^&#]*/i, "$1redirect_uri=" + enc);
        }
        const hashIdx = u.indexOf("#");
        const base = hashIdx >= 0 ? u.slice(0, hashIdx) : u;
        const hash = hashIdx >= 0 ? u.slice(hashIdx) : "";
        const sep = base.indexOf("?") >= 0 ? "&" : "?";
        return base + sep + "redirect_uri=" + enc + hash;
    }

    function ucBuildRecheckReply(
        state: Record<string, unknown>,
        gid: string,
        action: unknown,
        sc: string,
        res: Record<string, unknown>,
        stMsg: unknown,
    ) {
        const d = isPlainObject(res && res.data) ? (res.data as Record<string, unknown>) : {};
        const rawUrl = String(d.authUrl || d.auth_url || "").trim();
        if (!rawUrl || !isHttpsUrl(rawUrl)) {
            return {
                ok: false,
                error: "触发九游安全风控(code=" + sc + ")，未返回验证地址，请稍后重试",
            };
        }
        const rid = randomHex(12);
        const finalUrl = ucAppendRedirectUri(
            rawUrl,
            "http://mikasa.ackerman/login/onRecheckSuccess",
        );
        state.pendingUcRecheck = { rid, authCode: "", createdAt: Date.now() };
        if (!saveState(state)) {
            return { ok: false, error: "九游安全验证状态保存失败，请重试" };
        }
        log("uc recheck", "game=" + gid + " action=" + action + " code=" + sc);
        return {
            ok: false,
            needRecheck: true,
            rid,
            recheckCode: sc,
            authUrl: finalUrl,
            msg: String(stMsg || "触发九游二次安全验证"),
            error: String(stMsg || "触发九游二次安全验证"),
        };
    }

    function renderUcRecheckCallbackHtml(rid: unknown, authCode: unknown) {
        const msg = JSON.stringify({
            type: "uc_recheck_ok",
            rid: String(rid || ""),
            authCode: String(authCode || ""),
        });
        return (
            "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>" +
            "<title>九游安全验证</title><body style='font-family:-apple-system,sans-serif;text-align:center;padding:40px 20px'>" +
            "<h3>" +
            (authCode ? "验证已通过，正在返回控制面板..." : "未收到验证凭证") +
            "</h3>" +
            "<p><a href='" +
            PANEL_BASE +
            "'>返回控制面板</a></p><script>" +
            "var m=" +
            msg +
            ";if(m.authCode){try{if(parent&&parent!==window)parent.postMessage(m,'*');}catch(_){}" +
            "try{if(opener)opener.postMessage(m,'*');}catch(_){}setTimeout(function(){try{window.close();}catch(_){}},500);}</script></body>"
        );
    }

    function ucIsRecheckCode(sc: unknown) {
        return sc === 112 || sc === 113 || sc === 213;
    }
    Object.assign(ctx, {
        renderUcRecheckCallbackHtml,
        ucAppendRedirectUri,
        ucBuildRecheckReply,
        ucIsRecheckCode,
    });
}
