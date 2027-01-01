import type { ChannelCtx } from "../types";
// Channel section installed onto the shared factory context.
export function installHuaweiApi(ctx: ChannelCtx) {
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
    function ensureHuaweiDevice(state: unknown, gameId: string) {
        const gs = getGameState(state, gameId);
        if (!isPlainObject(gs.devices.huawei) || !gs.devices.huawei.device_uuid) {
            gs.devices.huawei = {
                device_uuid: randomUuid(),
                deviceId: randomHex(64),
                deviceIdType: 4,
                brand: "HUAWEI",
                manufacturer: "HUAWEI",
                phoneType: "ALN-AL00",
                androidVersion: "12",
            };
            saveState(state);
        }
        return gs.devices.huawei;
    }

    function hwCtrId() {
        return String(Date.now()) + randomDigits(19);
    }

    async function hwPost(url: string, body: unknown, ctype: unknown, jar: unknown) {
        const headers: Record<string, string> = {
            "Content-Type": ctype as string,
            Authorization: String(Date.now()),
            "User-Agent": String(CHANNEL_COMMON.huawei.ua),
        };
        const ck = serializeCookies(jar);
        if (ck) headers.Cookie = ck;
        const resp = await fetchDirect(url + "&ctrID=" + hwCtrId(), "POST", headers, body);
        return {
            statusCode: Number(resp.statusCode),
            body: resp.body || "",
            cookies: mergeSetCookies(jar, resp.headers),
        };
    }
    Object.assign(ctx, { ensureHuaweiDevice, hwCtrId, hwPost });
}
