import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
// Channel contract. Names come from the shared factory context.
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        credUpdatedWithin,
        encodeForm,
        errLooksTransient,
        escapeXml,
        fetchDirect,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        hwCtrId,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        mergeSetCookies,
        notify,
        parseQuery,
        parseXmlTag,
        qrMsgLooksExpired,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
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
    const { prepareHonorSession, startHonorQr } = ctx;
    const __contract = {
        id: "honor_sdk",
        displayName: "荣耀",
        modeAliases: ["荣耀", "honor_sdk"],
        accountId: (c: Record<string, unknown>) =>
            channelAccountId(
                c.userId,
                c.unionToken && (c.unionToken as Record<string, unknown>).openId,
            ),
        prepare: (state: unknown, gid: string) => prepareHonorSession(state, gid),
        startQr: (state: unknown, gid: string) => startHonorQr(state, gid),
        sauthOptions: { escapeSlash: false, strictUrlEncodeValues: false },
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
