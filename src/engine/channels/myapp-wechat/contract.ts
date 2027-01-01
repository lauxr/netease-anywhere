import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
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
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        resolveGameId,
        resp,
        saveChannelCred,
        saveState,
    } = ctx;
    const { startMyAppQr, prepareMyAppSession } = ctx;
    const __contract = {
        id: "myapp",
        displayName: "微信",
        modeAliases: ["微信", "myapp"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.openid),
        prepare: (state: unknown, gid: string, force: unknown) =>
            prepareMyAppSession(state, gid, force),
        provenValid: (cred: Record<string, unknown>, nowSec: number) =>
            Number(cred.issuedAt) > 0 &&
            Number(cred.atkExpire) > 0 &&
            Number(cred.issuedAt) + Number(cred.atkExpire) > nowSec + 120,
        startQr: (state: unknown, gid: string) => startMyAppQr(state, gid),
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
