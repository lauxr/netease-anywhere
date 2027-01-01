import type { ChannelState } from "../../channels/types";
import type { JsonObject, ServiceCtx } from "../types";
import { assemblePanelHtml } from "./html";
export function installPanelToken(ctx: ServiceCtx) {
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
    function renderPanelHtml(panelToken: unknown) {
        const html = assemblePanelHtml();
        const tokenJson = JSON.stringify(String(panelToken || "")).replace(/</g, "\\u003c");
        if (html.split("__PANEL_TOKEN_JSON__").length !== 2) {
            throw new Error("panel_html_token_placeholder");
        }
        return html.replace("__PANEL_TOKEN_JSON__", tokenJson);
    }

    // 面板 token：记录 {cur, prev, issuedAt, prevUntil} 持久化到
    // Anywhere.store，内嵌面板 HTML，前端以 X-Panel-Token 头回传。
    // 4 小时轮换，旧 token 保留 5 分钟宽限（已打开的面板页不失效）；
    // GET 面板本身无鉴权内嵌 token 是同机信任边界（见 README），
    // 脚本侧以 Origin 强制 + 短 TTL + legacy 失效收敛残留面。
    // API 鉴权只读校验、绝不顺手创建 token；创建/轮换是同步读-写段，
    // 单 VM 内原子，不会出现首次并发双 token 互相覆盖。持久化失败时
    // fail-closed 报错，不发一个下次请求就对不上的临时 token。
    function readPanelTokenRecord() {
        // 读失败抛错：ensurePanelToken 不得把读失败当无 token 而
        // 新建覆盖，panelTokenValid 捕获后按无效处理。
        const raw = storeRead(PANEL_TOKEN_KEY);
        if (!raw) return null;
        if (/^[a-f0-9]{64}$/.test(raw))
            return { cur: raw, prev: "", issuedAt: 0, prevUntil: 0, legacy: true };
        const rec = safeJsonParse(raw, null);
        if (!isPlainObject(rec) || !/^[a-f0-9]{64}$/.test(String(rec.cur || ""))) return null;
        return {
            cur: String(rec.cur),
            prev: /^[a-f0-9]{64}$/.test(String(rec.prev || "")) ? String(rec.prev) : "",
            issuedAt: Number(rec.issuedAt || 0),
            prevUntil: Number(rec.prevUntil || 0),
        };
    }
    function ensurePanelToken(forceRotate: unknown) {
        const now = Date.now();
        const rec = readPanelTokenRecord();
        if (rec && !forceRotate && !rec.legacy && freshAgeMs(rec.issuedAt, PANEL_TOKEN_TTL_MS)) {
            return rec.cur;
        }
        const token = randomHex(64);
        // legacy 裸 token 不保留 prev 宽限：它无签发时间、疑似
        // 长期残留，轮换后必须立即失效，不能借宽限再活 5 分钟。
        const keepPrev = Boolean(rec) && !rec!.legacy;
        const next = {
            cur: token,
            prev: keepPrev ? rec!.cur : "",
            issuedAt: now,
            prevUntil: keepPrev ? now + PANEL_TOKEN_GRACE_MS : 0,
        };
        const raw = JSON.stringify(next);
        if (!storeWrite(raw, PANEL_TOKEN_KEY)) {
            throw new Error("panel_token_persist_failed");
        }
        const winner = readPanelTokenRecord();
        if (!winner) throw new Error("panel_token_persist_failed");
        return winner.cur !== token && winner.issuedAt >= now ? winner.cur : token;
    }
    function panelTokenValid(provided: unknown) {
        let rec: JsonObject | null = null;
        try {
            rec = readPanelTokenRecord();
        } catch (_) {
            return false;
        }
        if (!rec || !provided) return false;
        const now = Date.now();
        if (rec.legacy) return false; // legacy 裸 token 永不过期问题：必须重新打开面板轮换
        if (timingSafeEqual(provided, rec.cur)) {
            return freshAgeMs(rec.issuedAt, PANEL_TOKEN_TTL_MS);
        }
        return (
            Boolean(rec.prev) &&
            now < Number(rec.prevUntil) &&
            Number(rec.prevUntil) <= now + PANEL_TOKEN_GRACE_MS + 60000 &&
            timingSafeEqual(provided, rec.prev)
        );
    }
    function clearPendingForGame(state: Record<string, unknown>, gid: string, channelId: string) {
        // 删账号/切模式/切账号时清掉该游戏在途登录 pending，防旧流程
        // 完成后把模式/账号切回去。channelId 给定时只清该渠道相关项。
        const gs = getGameState(state, gid);
        if (channelId) delete gs.pendingQr[channelId];
        else gs.pendingQr = {};
        clearChannelPendingSlots(state, gid, channelId);
        if (isPlainObject(state.pendingBridgeQrByGame)) {
            const pb = state.pendingBridgeQrByGame[gid] as Record<string, unknown> | undefined;
            if (pb && (!channelId || pb.mode === channelId))
                delete state.pendingBridgeQrByGame[gid];
        }
        // 切模式/切账号/删账号同时撤销已建立的 bridge 会话，
        // 不让虚拟用户在切换后仍以旧账号身份被 users 接口续期
        // （users 侧另有 effectiveMode/activeId 校验兜底参数覆盖
        // 等非面板切换）。channelId 给定时只撤该渠道的会话。
        if (isPlainObject(state.lastBridgeSessionByGame)) {
            const sess = state.lastBridgeSessionByGame[gid] as Record<string, unknown> | undefined;
            if (sess && (!channelId || sess.mode === channelId)) {
                delete state.lastBridgeSessionByGame[gid];
            }
        }
    }
    function modeResponse(state: unknown, gid: string, extra: unknown) {
        const gs = getGameState(state, gid);
        const paramOverride = getParamModeOverride(gid);
        return Object.assign(
            {
                ok: true,
                gameId: gid,
                activeMode: paramOverride || gs.activeMode || "ios",
                panelMode: gs.activeMode || "ios",
                paramOverride,
                paramOverrideWarning:
                    paramOverride &&
                    paramOverride !== "ios" &&
                    paramOverride !== "official" &&
                    !getChannelCred(gs, paramOverride)
                        ? "参数覆盖的渠道尚未登录，登录游戏将被阻止，请先在面板登录该渠道"
                        : "",
            },
            extra || {},
        );
    }

    async function startRedirectLogin(state: unknown, gid: string, ch: string) {
        const traits = channelTraits(ch);
        if (traits && traits.startLogin) return traits.startLogin(state as ChannelState, gid);
        return { ok: false, error: "unsupported_start_channel" };
    }
    Object.assign(ctx, {
        clearPendingForGame,
        ensurePanelToken,
        modeResponse,
        panelTokenValid,
        readPanelTokenRecord,
        renderPanelHtml,
        startRedirectLogin,
    });
}
