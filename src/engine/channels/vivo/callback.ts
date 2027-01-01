import type { ChannelCtx } from "../types";
// Channel section installed onto the shared factory context.
export function installVivoCallback(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        PANEL_BASE,
        PANEL_PATH,
        PENDING_LOGIN_TTL_MS,
        VIVO_CB_RE,
        aes128CbcDecrypt,
        aes128CbcEncrypt,
        base64EncodeBytes,
        bytesToHexLower,
        bytesToUtf8,
        credUpdatedWithin,
        doneOnce,
        encodeForm,
        errLooksTransient,
        escapeXml,
        fetchDirect,
        findChannelCredById,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hexToBytes,
        htmlRedirectInResponse,
        htmlResponseReply,
        isHostOrSubdomain,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        loadState,
        log,
        markPrepareTransient,
        md5Hex,
        mergeSetCookies,
        notify,
        parseCookieString,
        parseDerRsaSpki,
        parseQuery,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaPkcs1v15Encrypt,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        timingSafeEqual,
        urlHostOf,
        utf8ToBytes,
    } = ctx;
    const {
        vivoFailHtml,
        vivoFetchSubAccountsWithRetry,
        vivoResultTransient,
        vivoRetryHtml,
        vivoUseSubAccountWithRetry,
    } = ctx;
    async function handleVivoCallbackResponse(qs: unknown) {
        const query = parseQuery(qs || "");
        if (!query.openid) return doneOnce({});

        const reqCookie = getHeader(req.headers, "Cookie");
        const state = loadState();
        const pend = isPlainObject(state.pendingVivo) ? state.pendingVivo : null;
        // 回调绑定：__nn 是我们嵌进 redirect_uri 的 nonce，无证据上游
        // 会原样回传（4399 已证上游只带自己的参数、附加参数不回传，
        // 强制回传校验会让每次登录必失败）。故 __nn 存在（含空值）
        // 时必须与 pending nonce 匹配；缺失时不直接失败，改以
        // pending 存在+10 分钟时效+成功后一次性消费绑定本次发起，
        // 再辅以 Referer 校验：Referer 若存在必须来自 vivo.com.cn
        // 域（登录页 passport.vivo.com.cn、回调页自身重试 reload 的
        // joint.vivo.com.cn 均在域内），跨站构造的回调导航会带攻击
        // 者源的 Referer，据此拒绝且不消费 pending。Referer 缺失
        // （浏览器策略剥离）不拒绝，避免误伤正常登录。
        const referer = String(getHeader(req.headers, "Referer") || "");
        const refererOk = !referer || isHostOrSubdomain(urlHostOf(referer), "vivo.com.cn");
        const nnOk =
            query.__nn === undefined ||
            (isPlainObject(pend) &&
                Boolean(pend.nonce) &&
                timingSafeEqual(String(query.__nn), String(pend.nonce)));
        if (
            !pend ||
            !getGame(pend.gameId) ||
            !pend.nonce ||
            !freshAgeMs(pend.createdAt, PENDING_LOGIN_TTL_MS) ||
            !nnOk ||
            !refererOk
        ) {
            return htmlResponseReply(
                "<h3>VIVO 登录校验失败</h3><p>请从控制面板重新发起登录。</p><p><a href='" +
                    PANEL_BASE +
                    "'>返回控制面板</a></p>",
            );
        }
        // 回调 claim：并发重复回调只允许一个消费，失败释放 claim 供重试页重试
        if (pend.claimId && freshAgeMs(pend.claimAt, 45000)) {
            return htmlResponseReply(vivoRetryHtml((parseInt(query._vretry || "0", 10) || 0) + 1));
        }
        const vivoClaimId = randomHex(16);
        pend.claimId = vivoClaimId;
        pend.claimAt = Date.now();
        state.pendingVivo = pend;
        if (!saveState(state)) return doneOnce({});
        const releaseVivoClaim = () => {
            try {
                const fresh = loadState();
                const fp = isPlainObject(fresh.pendingVivo) ? fresh.pendingVivo : null;
                if (fp && fp.claimId === vivoClaimId) {
                    delete fp.claimId;
                    delete fp.claimAt;
                    fresh.pendingVivo = fp;
                    saveState(fresh);
                }
            } catch (_) {}
        };
        const gid = pend.gameId;
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "nearme_vivo");
        if (!cfg) {
            releaseVivoClaim();
            return htmlResponseReply(
                "<h3>当前游戏未配置 VIVO 渠道</h3><p><a href='" +
                    PANEL_BASE +
                    "?game=" +
                    encodeURIComponent(String(gid)) +
                    "'>返回控制面板</a></p>",
            );
        }
        let cookies = mergeSetCookies(parseCookieString(reqCookie), resp.headers || {});
        const retryCount = parseInt(query._vretry || "0", 10) || 0;
        /** @type {any} */
        let info;
        try {
            info = await vivoFetchSubAccountsWithRetry(cfg, cookies);
        } catch (err) {
            releaseVivoClaim();
            return htmlResponseReply(
                vivoFailHtml(gid, { msg: "VIVO 小号拉取异常：" + formatErr(err) }),
            );
        }
        if (
            !info.ok ||
            !Array.isArray((info.data as Record<string, unknown>).subAccounts) ||
            ((info.data as Record<string, unknown>).subAccounts as unknown[]).length === 0
        ) {
            log(
                "vivo_subaccounts_fail",
                "gid=" +
                    gid +
                    " retry=" +
                    retryCount +
                    " http=" +
                    info.http +
                    " code=" +
                    info.code +
                    " cookies=" +
                    Object.keys(cookies).length,
            );
            releaseVivoClaim();
            // 自动重载重试仅瞬时失败/空列表同步滞后；明确拒绝直接
            // 进失败页（仍可人工点重新拉取），不白等两轮
            if (retryCount < 2 && vivoResultTransient(info))
                return htmlResponseReply(vivoRetryHtml(retryCount + 1));
            return htmlResponseReply(vivoFailHtml(gid, info));
        }
        cookies = info.cookies as Record<string, string>;
        const subs = (
            (info.data as Record<string, unknown>).subAccounts as Record<string, unknown>[]
        )
            .map((s: Record<string, unknown>) => ({
                subOpenId: String(s.subOpenId || ""),
                nickName: String(s.nickName || "默认帐号"),
            }))
            .filter((s: Record<string, unknown>) => s.subOpenId);
        if (subs.length === 0) {
            releaseVivoClaim();
            return htmlResponseReply(
                "<h3>未找到可用的 VIVO 小号</h3><p><a href='" +
                    PANEL_BASE +
                    "?game=" +
                    encodeURIComponent(String(gid)) +
                    "'>返回控制面板</a></p>",
            );
        }

        const gs = getGameState(state, gid);
        const openId = String((info.data as Record<string, unknown>).openId || "");
        if (!openId || openId !== String(query.openid)) {
            // info 无 openId 不用 query 参数冒充；与回调 openid
            // 不一致疑似串号，拒绝保存、不消费 pending。
            releaseVivoClaim();
            return htmlResponseReply(vivoFailHtml(gid, { msg: "VIVO 账号信息不一致，请重新登录" }));
        }
        const prev = findChannelCredById(gs, "nearme_vivo", openId) || {};
        const chosen = prev.subOpenId
            ? subs.find((s: Record<string, unknown>) => s.subOpenId === prev.subOpenId)
            : subs[0];
        if (!chosen) {
            // 已选小号不在列表：不静默切第一个、不覆盖选择
            releaseVivoClaim();
            return htmlResponseReply(
                vivoFailHtml(gid, { msg: "此前选择的小号不在列表中，请在面板重新选择" }),
            );
        }
        const useRes = await vivoUseSubAccountWithRetry(cfg, cookies, chosen.subOpenId);
        cookies = (useRes.cookies as Record<string, string>) || cookies;
        if (!useRes.ok || !useRes.openToken) {
            // 小号授权失败：不保存残缺凭据、不消费 pending，保留重试机会
            releaseVivoClaim();
            return htmlResponseReply(vivoFailHtml(gid, { msg: "VIVO 小号授权失败，请重试" }));
        }

        const cred = {
            openId,
            nick:
                String((info.data as Record<string, unknown>).nickName || "") +
                "-" +
                chosen.nickName,
            subOpenId: chosen.subOpenId,
            openToken: useRes.openToken,
            subAccounts: subs,
            cookies,
            updatedAt: Date.now(),
        };
        saveChannelCred(gs, "nearme_vivo", cred);
        gs.activeMode = "nearme_vivo";
        state.panelGame = String(gid);
        state.pendingVivo = null; // 一次性消费（失败重试期间保留，成功后清除）
        if (!saveState(state)) {
            releaseVivoClaim();
            return htmlResponseReply(vivoFailHtml(gid, { msg: "VIVO 登录保存失败，请重试" }));
        }
        notify(
            (game ? game.name : gid) + " VIVO 登录成功",
            cred.nick,
            "共 " + subs.length + " 个小号，可在面板切换",
        );
        return htmlRedirectInResponse(
            PANEL_BASE + "?game=" + encodeURIComponent(String(gid)) + "&msg=vivo_ok",
            "VIVO 登录成功",
        );
    }
    Object.assign(ctx, { handleVivoCallbackResponse });
}
