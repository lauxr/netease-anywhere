import { type ChannelContract, type ChannelCtx, channelAccountId } from "../types";
export function installContract(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        OPPO_BRIDGE_RE,
        OPPO_WEB_RE,
        getChannelCfg,
        getGameState,
        randomHex,
        resolveGameId,
        saveState,
    } = ctx;
    const {
        ensureOppoDevice,
        handleOppoBridgeRequest,
        handleOppoWebRequest,
        handleOppoWebResponse,
        prepareOppoSession,
        startOppoQr,
    } = ctx;
    const __contract = {
        id: "oppo",
        displayName: "OPPO",
        modeAliases: ["OPPO", "oppo"],
        accountId: (c: Record<string, unknown>) =>
            channelAccountId(
                c.loginResp && (c.loginResp as Record<string, unknown>).ssoid,
                c.chosenAccountId,
            ),
        prepare: (state: unknown, gid: string) => prepareOppoSession(state, gid),
        startQr: (state: unknown, gid: string) => startOppoQr(state, gid),
        subAccountField: "chosenAccountId",
        pendingKey: "pendingOppoWeb",
        pendingRedirectUrl: () => CHANNEL_COMMON.oppo.loginUrl,
        startLogin: (state: Record<string, unknown>, gid: string) => {
            if (!getChannelCfg(gid, "oppo"))
                return { ok: false, error: "当前游戏未配置 OPPO 渠道" };
            ensureOppoDevice(state, gid, "");
            state.panelGame = gid;
            state.redirectGame = gid;
            state.pendingOppoWeb = {
                gameId: gid,
                nonce: randomHex(32),
                createdAt: Date.now(),
                authVerifyCount: 0,
            };
            if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" };
            return { ok: true, url: CHANNEL_COMMON.oppo.loginUrl };
        },
        matchRequest: (url: string) => {
            const bm = OPPO_BRIDGE_RE.exec(url);
            if (bm) return () => handleOppoBridgeRequest(bm[1] || "");
            if (OPPO_WEB_RE.test(url)) return () => handleOppoWebRequest(url);
            return null;
        },
        matchResponse: (url: string) => {
            if (OPPO_WEB_RE.test(url) && !OPPO_BRIDGE_RE.test(url))
                return () => handleOppoWebResponse(url);
            return null;
        },
    };
    ctx.__contract = __contract as unknown as ChannelContract;
}
