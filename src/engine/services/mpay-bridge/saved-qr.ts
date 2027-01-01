import type { JsonObject, ServiceCtx } from "../types";
export function installMpaySavedQr(ctx: ServiceCtx) {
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
    function findSavedQrUser(gs: Record<string, unknown>, uid: string) {
        if (!isPlainObject(gs) || !uid) return null;
        const key = String(uid);
        if (
            isPlainObject(gs.savedQrUsers) &&
            isPlainObject(gs.savedQrUsers[key]) &&
            isPlainObject(gs.savedQrUsers[key].sauth)
        ) {
            return gs.savedQrUsers[key];
        }
        if (
            isPlainObject(gs.savedQrSauth) &&
            isPlainObject(gs.savedQrSauth.sauth) &&
            String(gs.savedQrSauth.uid || "") === key
        ) {
            return gs.savedQrSauth;
        }
        return null;
    }

    function parseJwtExp(tok: string) {
        if (typeof tok !== "string") return 0;
        const parts = tok.split(".");
        if (parts.length !== 3) return 0;
        try {
            let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
            while (b64.length % 4) b64 += "=";
            const obj = safeJsonParse(base64DecodeUtf8(b64), null);
            return Number(obj && (obj as JsonObject).exp) || 0;
        } catch (_) {
            return 0;
        }
    }

    async function refreshNeteaseQrAccessToken(
        gameProfile: Record<string, unknown>,
        sauthUrl: unknown,
        pathGameId: string,
        refreshToken: unknown,
    ) {
        if (!gameProfile || !gameProfile.sign_key || !refreshToken) {
            return { ok: false, token: "", rejected: false };
        }
        const m = /^(https:\/\/[^/]+)(\/[^/]+\/sdk)\/uni_sauth/.exec(String(sauthUrl || ""));
        if (!m) return { ok: false, token: "", rejected: false };
        const refreshPath = m[2] + "/iam/oauth2/refresh";
        const refreshUrl = m[1] + refreshPath;
        const body = JSON.stringify({ refresh_token: refreshToken });
        const ts = String(Math.floor(Date.now() / 1000));
        const nonce = randomHex(32).toUpperCase();
        const sign = hmacSha256Hex(
            gameProfile.sign_key,
            "POST" + refreshPath + body + "\n" + ts + "\n" + nonce,
        );
        const resp = await fetchDirect(
            refreshUrl,
            "POST",
            {
                "Content-Type": "application/json",
                Accept: "application/json",
                "X-Gas-Timestamp": ts,
                "X-Gas-Nonce": nonce,
                "X-Client-Sign": sign,
                "X-Common-SDK": "ios=2.9.3",
            },
            body,
        );
        let d: JsonObject = {};
        try {
            d = (safeJsonParse(resp.body || "{}", {}) || {}) as JsonObject;
        } catch (_) {}
        const tok =
            (typeof d.access_token === "string" && d.access_token) ||
            (isPlainObject(d.data) &&
                typeof d.data.access_token === "string" &&
                d.data.access_token) ||
            (isPlainObject(d.oauth2) &&
                typeof d.oauth2.access_token === "string" &&
                d.oauth2.access_token) ||
            "";
        const httpCode = Number(resp.statusCode || 0);
        const apiCode = Number(d && d.code);
        log(
            "mpay oauth2_refresh",
            "game=" +
                pathGameId +
                " http=" +
                httpCode +
                " code=" +
                String(d.code) +
                " hasTok=" +
                Boolean(tok),
        );
        if (httpCode === 200 && apiCode === 200 && tok) {
            return { ok: true, token: tok, rejected: false };
        }
        const rejected =
            httpCode === 401 ||
            httpCode === 403 ||
            apiCode === 400 ||
            apiCode === 401 ||
            apiCode === 403;
        return { ok: false, token: "", rejected };
    }

    function syncSavedQrOauth2(
        g: Record<string, unknown>,
        pathGameId: string,
        uid: string,
        loginObj: Record<string, unknown>,
    ) {
        const oauth2 =
            isPlainObject(loginObj) && isPlainObject(loginObj.oauth2) ? loginObj.oauth2 : null;
        if (!uid || !oauth2) return false;
        const rec = findSavedQrUser(g, uid);
        if (!rec) return false;
        let changed = false;
        const rt = typeof oauth2.refresh_token === "string" ? oauth2.refresh_token : "";
        if (rt && rt !== rec.refreshToken) {
            rec.refreshToken = rt;
            rec.refreshUpdatedAt = Date.now();
            changed = true;
        }
        const at = typeof oauth2.access_token === "string" ? oauth2.access_token : "";
        const newAtExp = parseJwtExp(at);
        if (at && newAtExp > 0) {
            const curAtExp = parseJwtExp(
                isPlainObject(rec.sauth) ? String(rec.sauth.access_token || "") : "",
            );
            if (!curAtExp || newAtExp > curAtExp) {
                rec.sauth = Object.assign({}, isPlainObject(rec.sauth) ? rec.sauth : {}, {
                    access_token: at,
                });
                rec.refreshedAt = Date.now();
                changed = true;
            }
        }
        if (changed) {
            rec.updatedAt = Date.now();
            if (isPlainObject(g.savedQrSauth) && String(g.savedQrSauth.uid || "") === String(uid)) {
                g.savedQrSauth = rec;
            }
            if (isPlainObject(g.savedQrUsers)) g.savedQrUsers[String(uid)] = rec;
            log(
                "mpay saved_qr_oauth2",
                "game=" +
                    pathGameId +
                    " uid=" +
                    uid +
                    " rt=" +
                    Boolean(rt) +
                    " atJwt=" +
                    Boolean(newAtExp > 0),
            );
        }
        return changed;
    }

    async function replaySavedQrUniSauth(
        gameProfile: Record<string, unknown>,
        rp: Record<string, unknown>,
        newTok: unknown,
    ) {
        if (
            !gameProfile ||
            !gameProfile.sign_key ||
            !isPlainObject(rp) ||
            !isPlainObject(rp.rewritten) ||
            !newTok
        ) {
            return null;
        }
        const rObj = Object.assign({}, rp.rewritten, { access_token: newTok });
        const rRaw = JSON.stringify(rObj);
        const rBody = rp.escapeSlash ? rRaw.replace(/\//g, "\\/") : rRaw;
        const rHeaders: Record<string, string> = {
            "Content-Type": "application/json",
            Accept: "application/json",
        };
        if (rp.commonSdk) rHeaders["X-Common-SDK"] = String(rp.commonSdk);
        if (rp.userAgent) rHeaders["User-Agent"] = String(rp.userAgent);
        let rGas = "";
        if (rp.hasGas) {
            const rTs = String(Math.floor(Date.now() / 1000));
            const rNonce = randomHex(32).toUpperCase();
            rHeaders["X-Gas-Timestamp"] = rTs;
            rHeaders["X-Gas-Nonce"] = rNonce;
            rGas = "\n" + rTs + "\n" + rNonce;
        }
        rHeaders[String(rp.signKeyName || "X-Client-Sign")] = hmacSha256Hex(
            gameProfile.sign_key,
            rp.signPrefix + rBody + rGas,
        );
        return await fetchDirect(rp.url, "POST", rHeaders, rBody);
    }
    Object.assign(ctx, {
        findSavedQrUser,
        parseJwtExp,
        refreshNeteaseQrAccessToken,
        replaySavedQrUniSauth,
        syncSavedQrOauth2,
    });
}
