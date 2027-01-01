import { asJson, type ChannelCtx, type JsonView } from "../types";
// Channel section installed onto the shared factory context.
export function installVivoSession(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        PANEL_BASE,
        PANEL_PATH,
        PENDING_LOGIN_TTL_MS,
        VIVO_CB_RE,
        aes128CbcDecrypt,
        aes128CbcEncrypt,
        base64EncodeBytes,
        bytesToHexLower,
        bytesToUtf8,
        credUpdatedWithin,
        doneOnce,
        encodeForm,
        errLooksTransient,
        escapeXml,
        fetchDirect,
        findChannelCredById,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hexToBytes,
        htmlRedirectInResponse,
        htmlResponseReply,
        isHostOrSubdomain,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        loadState,
        log,
        markPrepareTransient,
        md5Hex,
        mergeSetCookies,
        notify,
        parseCookieString,
        parseDerRsaSpki,
        parseQuery,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaPkcs1v15Encrypt,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        timingSafeEqual,
        urlHostOf,
        utf8ToBytes,
    } = ctx;
    const { vivoFetchSubAccounts, vivoUseSubAccount } = ctx;
    function useResCookiesRotated(cred: Record<string, unknown>, prev: Record<string, unknown>) {
        return (
            JSON.stringify((cred && cred.cookies) || {}) !==
            JSON.stringify((prev && prev.cookies) || {})
        );
    }

    async function prepareVivoSession(state: unknown, gameId: string, forceRefresh: unknown) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "nearme_vivo");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "nearme_vivo");
        if (!cfg || !c || !c.subOpenId || !c.cookies) return null;
        const cred = Object.assign({}, c);
        let diag = "cached";
        if (forceRefresh) {
            try {
                const subRes = await vivoFetchSubAccounts(cfg, cred.cookies);
                if (subRes.cookies) cred.cookies = subRes.cookies;
                if (
                    subRes.ok &&
                    subRes.data &&
                    asJson(subRes.data).openId &&
                    cred.openId &&
                    String(asJson(subRes.data).openId) !== String(cred.openId)
                ) {
                    return null; // identity 变化拒绝会话（M1）
                }
                if (
                    subRes.ok &&
                    Array.isArray(subRes.data && asJson(subRes.data).subAccounts) &&
                    (asJson(subRes.data).subAccounts as unknown[]).length > 0
                ) {
                    const subs = (asJson(subRes.data).subAccounts as JsonView[])
                        .map((s) => ({
                            subOpenId: String(s.subOpenId || ""),
                            nickName: String(s.nickName || "默认帐号"),
                        }))
                        .filter((s) => s.subOpenId);
                    if (subs.length > 0) {
                        cred.subAccounts = subs;
                        const chosen = subs.find((s) => s.subOpenId === cred.subOpenId);
                        if (!chosen) {
                            // 已选小号不在列表：不静默切到第一个；轮换
                            // cookie 落盘但不覆盖选择（L2）
                            saveChannelCred(gs, "nearme_vivo", cred);
                            saveState(state);
                            return null;
                        }
                        cred.subOpenId = chosen.subOpenId;
                        const baseNick = String(
                            asJson(subRes.data).nickName ||
                                String(cred.nick || "").split("-")[0] ||
                                "",
                        );
                        cred.nick = (baseNick ? baseNick + "-" : "") + chosen.nickName;
                    }
                }
            } catch (_) {}
        }
        let vivoTransient = false;
        try {
            const useRes = await vivoUseSubAccount(cfg, cred.cookies, cred.subOpenId);
            if (useRes.cookies) cred.cookies = useRes.cookies;
            if (useRes.ok && useRes.openToken) {
                cred.openToken = useRes.openToken;
                cred.cookies = useRes.cookies;
                cred.updatedAt = Date.now();
                saveChannelCred(gs, "nearme_vivo", cred);
                saveState(state);
                diag = "use_ok";
            } else if (isTransientHttpStatus(useRes.http)) {
                vivoTransient = true;
            }
        } catch (err) {
            if (errLooksTransient(err)) vivoTransient = true;
        }
        if (diag !== "use_ok" && useResCookiesRotated(cred, c)) {
            saveChannelCred(gs, "nearme_vivo", cred);
            saveState(state); // 失败路径 cookie 轮换落盘（L2）
        }
        if (!cred.openToken) {
            if (vivoTransient) markPrepareTransient(gid, "nearme_vivo");
            return null;
        }
        if (diag !== "use_ok") {
            if (vivoTransient && credUpdatedWithin(cred)) {
                diag = "cached_unverified"; // 瞬时故障 + 本地未证过期：放行旧 openToken
            } else {
                if (vivoTransient) markPrepareTransient(gid, "nearme_vivo");
                return null; // 明确拒绝/凭据过旧：拒绝旧 openToken
            }
        }

        return {
            channel: "nearme_vivo",
            sdkVersion: cfg.sdk_version,
            uid: String(cred.subOpenId),
            session: String(cred.openToken),
            escapeSlash: true,
            extraReq: {
                is_unisdk_guest: 0,
                get_access_token: "1",
                realname: realnameJson(0, false),
            },
            extraSeed: {
                realname: realnameJson(0, false),
            },
            diag,
        };
    }
    Object.assign(ctx, { prepareVivoSession, useResCookiesRotated });
}
