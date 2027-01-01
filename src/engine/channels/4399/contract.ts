import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        M4399_CB_RE,
        PANEL_BASE,
        PENDING_LOGIN_TTL_MS,
        credUpdatedWithin,
        doneOnce,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        htmlRedirectInResponse,
        htmlResponseReply,
        isPlainObject,
        isTransientHttpStatus,
        loadState,
        markPrepareTransient,
        md5Hex,
        notify,
        parseQuery,
        quoteStrict,
        randomHex,
        realnameJson,
        req,
        resolveGameId,
        resp,
        safeHostUrl,
        safeJsonParse,
        saveChannelCred,
        saveState,
    } = ctx;
    const { start4399Login, handle4399CallbackResponse, prepare4399Session } = ctx;
    const __contract = {
        id: "4399com",
        displayName: "4399",
        modeAliases: ["4399", "4399com"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.uid),
        prepare: (state: unknown, gid: string) => prepare4399Session(state, gid),
        startLogin: (state: unknown, gid: string) => start4399Login(state, gid),
        pendingKey: "pending4399",
        matchResponse: (url: string) => {
            const m = M4399_CB_RE.exec(url);
            return m ? () => handle4399CallbackResponse(m[1] || "") : null;
        },
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
