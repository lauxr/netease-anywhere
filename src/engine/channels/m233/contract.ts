import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
// Channel contract. Names come from the shared factory context.
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        aes128EcbDecrypt,
        aes128EcbEncrypt,
        base64DecodeBytes,
        base64EncodeBytes,
        bytesToUtf8,
        consumeSingleUseToken,
        credUpdatedWithin,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        formatErr,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hasPersistentStore,
        isPlainObject,
        isTransientHttpStatus,
        localRateLimit,
        log,
        markPrepareTransient,
        notify,
        randomDigits,
        randomHex,
        randomUuid,
        realnameJson,
        removeChannelAccount,
        resolveGameId,
        resp,
        safeJsonParse,
        saveChannelCred,
        saveState,
        selectChannelAccount,
        sha256Hex,
        storeWrite,
        utf8ToBytes,
    } = ctx;
    const { prepareM233Session } = ctx;
    const __contract = {
        id: "m233",
        displayName: "233乐园",
        modeAliases: ["233乐园", "m233"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.m233Uuid),
        prepare: (state: unknown, gid: string, force: unknown) =>
            prepareM233Session(state, gid, force ? { silent: true } : undefined),
        isProvenAdult: (cred: Record<string, unknown>) => Number(cred.m233Age || 0) >= 18,
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
