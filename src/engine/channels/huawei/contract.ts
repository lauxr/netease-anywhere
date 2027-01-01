import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
// Channel contract. Names come from the shared factory context.
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        encodeForm,
        errLooksTransient,
        escapeXml,
        fetchDirect,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        mergeSetCookies,
        notify,
        parseXmlTag,
        qrExpiredByAge,
        qrMsgLooksExpired,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomDigits,
        randomHex,
        randomUuid,
        realnameJson,
        resolveGameId,
        resp,
        safeHostUrl,
        saveChannelCred,
        saveState,
        serializeCookies,
        sha256Hex,
    } = ctx;
    const { prepareHuaweiSession, startHuaweiQr } = ctx;
    const __contract = {
        id: "huawei",
        displayName: "华为",
        modeAliases: ["华为", "huawei"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.userId),
        prepare: (state: unknown, gid: string, force: unknown) =>
            prepareHuaweiSession(state, gid, force),
        startQr: (state: unknown, gid: string) => startHuaweiQr(state, gid),
        sauthOptions: { escapeSlash: false, strictUrlEncodeValues: true },
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
