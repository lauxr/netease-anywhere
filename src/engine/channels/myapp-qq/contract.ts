import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
// Channel contract. Names come from the shared factory context.
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        fetchNickJsonShortTimeout,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hmacSha256Base64,
        isDangerousKey,
        isHostOrSubdomain,
        isHttpsUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        notify,
        parseQuery,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        randomUuid,
        realnameJson,
        resolveGameId,
        resp,
        safeHostUrl,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        urlHostOf,
        withIoRecorder,
        ysdkSig,
    } = ctx;
    const { prepareMyAppQqSession, startMyAppQqQr, verifyMyAppQqSession } = ctx;
    const __contract = {
        id: "myapp_qq",
        displayName: "QQ",
        modeAliases: ["QQ", "myapp_qq"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.openid),
        prepare: (state: unknown, gid: string) => prepareMyAppQqSession(state, gid),
        provenValid: (cred: Record<string, unknown>, nowSec: number) =>
            Number(cred.issuedAt) > 0 &&
            Number(cred.atkExpire) > 0 &&
            Number(cred.issuedAt) + Number(cred.atkExpire) > nowSec + 120,
        startQr: (state: unknown, gid: string) => startMyAppQqQr(state, gid),
        verify: (state: unknown, gid: string) => verifyMyAppQqSession(state, gid),
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
