import type { ServiceCtx } from "../types";
export function installPanelStatus(ctx: ServiceCtx) {
    const {
        GAMES,
        MODES,
        PANEL_BASE,
        PANEL_PATH,
        PANEL_TOKEN_GRACE_MS,
        PANEL_TOKEN_KEY,
        PANEL_TOKEN_TTL_MS,
        PENDING_LOGIN_TTL_MS,
        PLATFORM_ID,
        PLATFORM_LABEL,
        QR_POLL_CLAIM_TTL_MS,
        SCRIPT_VERSION,
        attachStateBase,
        channelTraits,
        clearChannelCreds,
        clearChannelPendingSlots,
        deepEqualJson,
        env,
        escapeXml,
        exportBackup,
        extractChannelUid,
        formatErr,
        freshAgeMs,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getModesForGame,
        getParamModeOverride,
        handleKuaishouCallback,
        htmlReply,
        importBackup,
        isPlainObject,
        jsonReply,
        listChannelContracts,
        loadState,
        m233AppLoginBySms,
        m233AppSendSms,
        m233CaptchaCreate,
        m233CaptchaVerify,
        parseQuery,
        persistentClaimFresh,
        pollBiliQr,
        pollHonorQr,
        pollHuaweiQr,
        pollMyAppQqQr,
        pollMyAppQr,
        pollOppoQr,
        pollVivoQr,
        qrExpiredByAge,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        randomHex,
        redirectReply,
        removeChannelAccount,
        req,
        resetAllStoredData,
        resolveGameId,
        safeJsonParse,
        saveChannelCred,
        saveState,
        selectChannelAccount,
        singleFlight,
        stateBackupWarning,
        storeRead,
        storeWrite,
        syncStateInPlace,
        timingSafeEqual,
        ucLoginBySms,
        ucSendSms,
        ucSwitchSubAccount,
        verifyChannelSession,
        vivoUseSubAccount,
    } = ctx;
    function summarizeState(state: Record<string, unknown>, gameId: string) {
        const gid = resolveGameId(gameId || state.panelGame);
        const game = getGame(gid);
        const gs = getGameState(state, gid);
        const paramOverride = getParamModeOverride(gid);
        const effectiveMode = paramOverride || gs.activeMode || "ios";
        const modesForGame = getModesForGame(gid);
        const games = Object.keys(GAMES).map((id) => {
            const g = GAMES[id];
            const st = getGameState(state, id);
            const po = getParamModeOverride(id);
            const em = po || st.activeMode || "ios";
            const activeMeta = MODES.find((m) => m.id === em);
            return {
                id,
                name: g.name,
                activeMode: em,
                activeModeName: activeMeta ? activeMeta.shortName || activeMeta.name : em,
                paramOverride: po,
                channelCount: Object.keys(g.channels || {}).length,
            };
        });
        const list = modesForGame.map((m) => {
            if (m.auth === "none") {
                return {
                    id: m.id,
                    name: m.name,
                    shortName: m.shortName || m.name,
                    desc: m.desc,
                    auth: m.auth,
                    active: effectiveMode === m.id,
                    loggedIn: true,
                    nick: "",
                    updatedAt: 0,
                };
            }
            const bucket = getChannelBucket(gs, m.id);
            const activeEntry =
                bucket.list.find((e) => e.id === bucket.activeId) || bucket.list[0] || null;
            const c = activeEntry ? activeEntry.cred : null;
            const accounts = bucket.list.map((e) => {
                const ec = e.cred || {};
                const acc: Record<string, unknown> = {
                    id: e.id,
                    nick: ec.nick ? String(ec.nick) : e.id,
                    uid: extractChannelUid(m.id, ec),
                    updatedAt: ec.updatedAt ? Number(ec.updatedAt) : 0,
                };
                const _subF1 = channelTraits(m.id) && channelTraits(m.id)!.subAccountField;
                if (_subF1 && Array.isArray(ec.subAccounts)) {
                    acc.subAccounts = ec.subAccounts;
                    acc.subOpenId = ec[_subF1] || "";
                }
                return acc;
            });
            const item: Record<string, unknown> = {
                id: m.id,
                name: m.name,
                shortName: m.shortName || m.name,
                desc: m.desc,
                auth: m.auth,
                active: effectiveMode === m.id,
                loggedIn: Boolean(c),
                nick: c && c.nick ? String(c.nick) : "",
                updatedAt: c && c.updatedAt ? Number(c.updatedAt) : 0,
                activeAccountId: bucket.activeId || "",
                accounts,
            };
            const _subF2 = channelTraits(m.id) && channelTraits(m.id)!.subAccountField;
            if (_subF2 && c && Array.isArray(c.subAccounts)) {
                item.subAccounts = c.subAccounts;
                item.subOpenId = c[_subF2] || "";
            }
            return item;
        });
        const appScheme = String((game && game.app_scheme) || "").trim();
        return {
            ok: true,
            stateError: state.__stateReadFailed
                ? "本地凭证数据读取失败，已阻止覆盖保存，请重启 Anywhere 后重试"
                : state.__stateCorrupt
                  ? "本地凭证数据已损坏且没有可用备份，账号无法读取。可以在下方「清除全部登录数据」重置后重新登录"
                  : state.__stateRecovered
                    ? "本地凭证数据曾损坏，已从上一份完好备份恢复，请确认账号状态"
                    : "",
            // 警告由真实存储状态推导，不用跨请求恒假的内存标志
            backupWarning: stateBackupWarning(),
            pruneWarning:
                ctx._lastPruneWarning ||
                (typeof state.pruneWarning === "string" ? state.pruneWarning : ""),
            version: SCRIPT_VERSION,
            platform: PLATFORM_ID,
            platformLabel: PLATFORM_LABEL,
            gameId: gid,
            // 面板上次选中的游戏（持久化在 state 里）：刷新/重开面板
            // 不带 ?game= 时 status 按 panelGame 返回，面板据此恢复。
            panelGame: resolveGameId(state.panelGame),
            gameName: game ? game.name : gid,
            appScheme,
            qrRemember: Boolean(state.qrRemember),
            paramOverride,
            paramOverrideWarning:
                paramOverride &&
                paramOverride !== "ios" &&
                paramOverride !== "official" &&
                !getChannelCred(gs, paramOverride)
                    ? "参数覆盖的渠道尚未登录，登录游戏将被阻止，请先在面板登录该渠道"
                    : "",
            panelMode: gs.activeMode,
            games,
            activeMode: effectiveMode,
            modes: list,
        };
    }
    Object.assign(ctx, { summarizeState });
}
