import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        credUpdatedWithin,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        md5Hex,
        notify,
        qrExpiredByAge,
        qrMsgLooksExpired,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        resolveGameId,
        resp,
        safeHostUrl,
        saveChannelCred,
        saveState,
    } = ctx;
    const { startBiliQr, prepareBiliSession } = ctx;
    const __contract = {
        id: "bilibili_sdk",
        displayName: "B站",
        modeAliases: ["B站", "bilibili_sdk"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.uid),
        prepare: (state: unknown, gid: string) => prepareBiliSession(state, gid),
        // expires 未知（0）时按 updatedAt 新鲜度判断；已知则以其为准
        provenValid: (c: Record<string, unknown>, nowSec: number) => {
            const exp = Number(c.expires || 0);
            return exp > 0 ? exp > nowSec + 60 : credUpdatedWithin(c);
        },
        startQr: (state: unknown, gid: string) => startBiliQr(state, gid),
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
