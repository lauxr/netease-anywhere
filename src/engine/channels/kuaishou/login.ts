import type { ChannelCtx, JsonView } from "../types";
// Channel section installed onto the shared factory context.
export function installKuaishouLogin(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        KUAISHOU_OAUTH_RE,
        PANEL_BASE,
        PENDING_LOGIN_TTL_MS,
        credUpdatedWithin,
        doneOnce,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        findHeaderKey,
        formatErr,
        freshAgeMs,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        isHostOrSubdomain,
        isPlainObject,
        isTransientHttpStatus,
        loadState,
        markPrepareTransient,
        notify,
        parseQuery,
        randomHex,
        randomUuid,
        req,
        resolveGameId,
        resp,
        safeJsonParse,
        saveChannelCred,
        saveState,
        timingSafeEqual,
        urlHostOf,
    } = ctx;
    const {
        ensureKuaishouDevice,
        kuaishouExchangeOauthCode,
        kuaishouQueryUserInfo,
        kuaishouRealnameType,
    } = ctx;
    async function handleKuaishouCallback(
        state: Record<string, unknown>,
        gameId: string,
        q: Record<string, unknown>,
    ) {
        const pk = isPlainObject(state.pendingKuaishou) ? state.pendingKuaishou : null;
        const gid = pk && getGame(pk.gameId) ? pk.gameId : resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "kuaishou_new");
        if (!cfg) return { ok: false, gameId: gid, error: "当前游戏未配置快手渠道" };
        // state 仿 VIVO：回传（含空值）必须匹配；缺失靠 pending+
        // 时效+一次性消费，并辅以 Referer 校验（存在时须为快手域，
        // 缺失不拒绝，避免浏览器剥离误伤）。
        const referer = String(getHeader(req.headers, "Referer") || "");
        const refererOk = !referer || isHostOrSubdomain(urlHostOf(referer), "kuaishou.com");
        const stateOk =
            !q ||
            q.state === undefined ||
            (isPlainObject(pk) &&
                Boolean(pk.state) &&
                timingSafeEqual(String(q.state), String(pk.state)));
        if (
            !pk ||
            pk.gameId !== gameId ||
            !pk.state ||
            !freshAgeMs(pk.createdAt, PENDING_LOGIN_TTL_MS) ||
            !stateOk ||
            !refererOk
        ) {
            return { ok: false, gameId: gid, error: "快手授权校验失败，请从面板重新发起" };
        }
        // claim 而非预清 pending：成功才消费，失败释放可重试
        if (pk.claimId && freshAgeMs(pk.claimAt, 45000)) {
            return { ok: false, gameId: gid, error: "快手授权正在处理中，请稍候" };
        }
        const ksClaimId = randomHex(16);
        pk.claimId = ksClaimId;
        pk.claimAt = Date.now();
        state.pendingKuaishou = pk;
        if (!saveState(state)) {
            return { ok: false, gameId: gid, error: "快手登录状态保存失败，请重新发起" };
        }
        const releaseKsClaim = () => {
            try {
                const fresh = loadState();
                const fp = isPlainObject(fresh.pendingKuaishou) ? fresh.pendingKuaishou : null;
                if (fp && fp.claimId === ksClaimId) {
                    delete fp.claimId;
                    delete fp.claimAt;
                    fresh.pendingKuaishou = fp;
                    saveState(fresh);
                }
            } catch (_) {}
        };
        const code = String((q && q.code) || "").trim();
        if (!code) {
            releaseKsClaim();
            const errMsg = String(
                (q && (q.error_description || q.error)) || "快手授权失败：未获取到授权码",
            ).trim();
            return { ok: false, gameId: gid, error: errMsg };
        }
        try {
            const dev = ensureKuaishouDevice(state, gid);
            const loginRes = await kuaishouExchangeOauthCode(cfg, dev, code);
            let userInfo = loginRes.userInfo as JsonView | null;
            if (!userInfo) {
                try {
                    userInfo = await kuaishouQueryUserInfo(
                        cfg,
                        dev,
                        loginRes.gameId,
                        loginRes.gameToken,
                    );
                } catch (_) {
                    userInfo = null;
                }
            }
            if (!userInfo)
                userInfo = {
                    nick: "",
                    certificated: false,
                    adult: false,
                    hasRealnameFields: false,
                };
            const nick = userInfo.nick || loginRes.gameId;
            const gs = getGameState(state, gid);
            const prevEntry = getChannelBucket(gs, "kuaishou_new").list.find(
                (e) => e.id === loginRes.gameId,
            );
            const prevCred = prevEntry && isPlainObject(prevEntry.cred) ? prevEntry.cred : {};
            const prevRefresh = String(prevCred.refreshToken || "");
            // userInfo 缺失或无实名字段时保留 prev 实名三字段，
            // 不以 false/2 覆盖已知的实名状态。
            const hasRn = Boolean(userInfo.hasRealnameFields);
            const certificated = hasRn
                ? Boolean(userInfo.certificated)
                : Boolean(prevCred.certificated);
            const adult = hasRn ? Boolean(userInfo.adult) : Boolean(prevCred.adult);
            const realnameType = hasRn
                ? kuaishouRealnameType(certificated, adult)
                : [0, 1, 2].indexOf(Number(prevCred.realnameType)) !== -1
                  ? Number(prevCred.realnameType)
                  : kuaishouRealnameType(certificated, adult);
            saveChannelCred(gs, "kuaishou_new", {
                gameId: loginRes.gameId,
                gameToken: loginRes.gameToken,
                refreshToken: loginRes.refreshToken || prevRefresh,
                gameTokenExpireAt: loginRes.gameTokenExpireAt || 0,
                nick,
                certificated,
                adult,
                realnameType,
                updatedAt: Date.now(),
            });
            gs.activeMode = "kuaishou_new";
            state.panelGame = gid;
            state.pendingKuaishou = null; // 成功后一次性消费
            if (!saveState(state)) {
                releaseKsClaim();
                return { ok: false, gameId: gid, error: "快手登录保存失败，请重试" };
            }
            notify((game ? game.name : gid) + " 快手 登录成功", nick, "已切换当前模式为快手");
            return { ok: true, gameId: gid, nick };
        } catch (err) {
            releaseKsClaim();
            return { ok: false, gameId: gid, error: formatErr(err) };
        }
    }
    Object.assign(ctx, { handleKuaishouCallback });
}
