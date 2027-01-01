import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
// Channel contract. Names come from the shared factory context.
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        PANEL_BASE,
        UC_RECHECK_CB_RE,
        aes128CbcDecrypt,
        aes128CbcEncrypt,
        base64DecodeBytes,
        base64EncodeBytes,
        bytesToUtf8,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        htmlReply,
        isHttpsUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        loadState,
        localRateLimit,
        log,
        markPrepareTransient,
        md5Hex,
        notify,
        parseDerRsaSpki,
        parseQuery,
        randomBytes,
        randomHex,
        randomUuid,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaPkcs1v15Encrypt,
        saveChannelCred,
        saveState,
        sha256Hex,
        utf8ToBytes,
    } = ctx;
    const { prepareUcSession, renderUcRecheckCallbackHtml } = ctx;
    const __contract = {
        id: "uc_platform",
        displayName: "九游",
        modeAliases: ["九游", "uc_platform"],
        accountId: (c: Record<string, unknown>) => channelAccountId(c.passportKey, c.accountId),
        prepare: (state: unknown, gid: string, force: unknown) =>
            prepareUcSession(state, gid, force),
        // 阈值与 prepare 一致：300 秒
        provenValid: (c: Record<string, unknown>, nowSec: number) =>
            Number(c.sidExpireTime || 0) > nowSec + 300,
        subAccountField: "accountId",
        matchRequest: (url: string) => {
            const m = UC_RECHECK_CB_RE.exec(url);
            if (!m) return null;
            return () => {
                const q = parseQuery(m[1] || "");
                const ac = String(q.auth_code || q.authCode || q.token || q.st || q.code || "")
                    .trim()
                    .slice(0, 4096);
                const state = loadState();
                const pr = isPlainObject(state.pendingUcRecheck) ? state.pendingUcRecheck : null;
                const cbRid = (pr && pr.rid) || "";
                if (ac && pr) {
                    state.pendingUcRecheck = Object.assign({}, pr, {
                        authCode: ac,
                        createdAt: Date.now(),
                    });
                    saveState(state);
                    log("uc recheck_cb", "mikasa codeLen=" + ac.length);
                }
                return htmlReply("HTTP/1.1 200 OK", renderUcRecheckCallbackHtml(cbRid, ac));
            };
        },
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
