import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
// Channel contract. Names come from the shared factory context.
export function installContract(ctx: ChannelCtx) {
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
    const {
        handleKuaishouOauthResponse,
        kuaishouBuildLoginUrl,
        kuaishouEffectiveExpireAt,
        prepareKuaishouSession,
    } = ctx;
    const __contract = {
        id: "kuaishou_new",
        displayName: "快手",
        modeAliases: ["快手", "kuaishou_new"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.gameId),
        prepare: (state: unknown, gid: string, force: unknown) =>
            prepareKuaishouSession(state, gid, force),
        provenValid: (c: unknown) => kuaishouEffectiveExpireAt(c) > Date.now() + 3600000,
        pendingKey: "pendingKuaishou",
        isProvenAdult: (cred: Record<string, unknown>) => Number(cred.realnameType) === 0,
        startLogin: (state: Record<string, unknown>, gid: string) => {
            const cfg = getChannelCfg(gid, "kuaishou_new");
            if (!cfg) return { ok: false, error: "当前游戏未配置快手渠道" };
            const gs = getGameState(state, gid);
            const oauthState = randomHex(32);
            state.panelGame = gid;
            state.redirectGame = gid;
            state.pendingKuaishou = { gameId: gid, state: oauthState, createdAt: Date.now() };
            if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" };
            const forceKsLogin =
                Boolean(gs.devices && gs.devices.kuaishou_new) ||
                getChannelBucket(gs, "kuaishou_new").list.length > 0;
            return { ok: true, url: kuaishouBuildLoginUrl(cfg, forceKsLogin, oauthState) };
        },
        matchResponse: (url: string) => {
            if (KUAISHOU_OAUTH_RE.test(url)) return () => handleKuaishouOauthResponse();
            return null;
        },
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
