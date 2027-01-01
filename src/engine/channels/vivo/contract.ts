import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
// Channel contract. Names come from the shared factory context.
export function installContract(ctx: ChannelCtx) {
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
    const { handleVivoCallbackResponse, prepareVivoSession, startVivoQr } = ctx;
    const __contract = {
        id: "nearme_vivo",
        displayName: "VIVO",
        modeAliases: ["VIVO", "nearme_vivo"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.openId, c.subOpenId),
        prepare: (state: unknown, gid: string, force: unknown) =>
            prepareVivoSession(state, gid, force),
        startQr: (state: unknown, gid: string) => startVivoQr(state, gid),
        subAccountField: "subOpenId",
        pendingKey: "pendingVivo",
        pendingRedirectUrl: (existing: Record<string, unknown>) => {
            const redirectUri =
                "https://joint.vivo.com.cn/game-subaccount-login?from=login&__nn=" + existing.nonce;
            return (
                "https://passport.vivo.com.cn/#/login?client_id=67&redirect_uri=" +
                encodeURIComponent(redirectUri) +
                "&cha=1"
            );
        },
        startLogin: (state: Record<string, unknown>, gid: string) => {
            if (!getChannelCfg(gid, "nearme_vivo"))
                return { ok: false, error: "当前游戏未配置 VIVO 渠道" };
            const nonce = randomHex(32);
            state.panelGame = gid;
            state.redirectGame = gid;
            state.pendingVivo = { gameId: gid, nonce, createdAt: Date.now() };
            if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" };
            const redirectUri =
                "https://joint.vivo.com.cn/game-subaccount-login?from=login&__nn=" + nonce;
            return {
                ok: true,
                url:
                    "https://passport.vivo.com.cn/#/login?client_id=67&redirect_uri=" +
                    encodeURIComponent(redirectUri) +
                    "&cha=1",
            };
        },
        matchResponse: (url: string) => {
            const m = VIVO_CB_RE.exec(url);
            return m ? () => handleVivoCallbackResponse(m[1] || "") : null;
        },
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
