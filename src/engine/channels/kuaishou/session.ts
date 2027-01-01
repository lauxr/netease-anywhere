import type { ChannelCtx } from "../types";
// Channel section installed onto the shared factory context.
export function installKuaishouSession(ctx: ChannelCtx) {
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
        KUAISHOU_RECHECK_MS,
        ensureKuaishouDevice,
        kuaishouEffectiveExpireAt,
        kuaishouQueryUserInfo,
        kuaishouRealnameType,
        kuaishouRefreshGameToken,
    } = ctx;
    async function prepareKuaishouSession(state: unknown, gameId: string, forceRefresh: unknown) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "kuaishou_new");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "kuaishou_new");
        if (!cfg || !c) return null;
        const appId = String(cfg.app_id || "").trim();
        const pkg = String(cfg.package_name || "").trim();
        if (!appId || !pkg) return null;

        const kc = CHANNEL_COMMON.kuaishou;
        const dev = ensureKuaishouDevice(state, gid);
        const cred = Object.assign({}, c);

        const ksGameId = String(cred.gameId || "").trim();
        let gameToken = String(cred.gameToken || "").trim();
        let refreshToken = String(cred.refreshToken || "").trim();
        let nick = String(cred.nick || "").trim();
        let realnameType =
            [0, 1, 2].indexOf(Number(cred.realnameType)) !== -1 ? Number(cred.realnameType) : 2;
        let diag = "kuaishou_cached";
        if (!ksGameId || !gameToken) return null;

        const expireAt = kuaishouEffectiveExpireAt(cred);
        const knownExpired = expireAt > 0 && Date.now() >= expireAt - 60000;
        const localProvenValid = expireAt > 0 && Date.now() < expireAt - 60000;
        // 复查节奏：force、已知临近过期、或未知过期且距上次活验/
        // 续期超过 6 小时。过期本身不判死（M3），先活验/续期。
        const needRefresh =
            Boolean(forceRefresh) ||
            knownExpired ||
            (expireAt <= 0 && !credUpdatedWithin(cred, KUAISHOU_RECHECK_MS));
        let ksTransient = false;
        let ksRefreshExplicit = false;
        let ksInfoExplicit = false;

        const applyUserInfo = (ui: Record<string, unknown>) => {
            if (!ui) return;
            if (ui.nick) {
                nick = String(ui.nick);
                cred.nick = nick;
            }
            if (ui.hasRealnameFields) {
                // realname 落盘（L5）：活验拿到实名信息即持久化
                realnameType = kuaishouRealnameType(ui.certificated, ui.adult);
                cred.certificated = Boolean(ui.certificated);
                cred.adult = Boolean(ui.adult);
                cred.realnameType = realnameType;
            }
        };
        const persistCred = () => {
            cred.gameId = ksGameId;
            cred.gameToken = gameToken;
            cred.refreshToken = refreshToken;
            if (nick) cred.nick = nick;
            cred.updatedAt = Date.now();
            saveChannelCred(gs, "kuaishou_new", cred);
            saveState(state);
        };
        const tryRefresh = async () => {
            const refreshed = await kuaishouRefreshGameToken(cfg, dev, refreshToken, ksGameId);
            if (refreshed.gameId && refreshed.gameId !== ksGameId) return "identity";
            gameToken = refreshed.gameToken as string;
            if (refreshed.refreshToken) refreshToken = refreshed.refreshToken as string;
            applyUserInfo(refreshed.userInfo as Record<string, unknown>);
            cred.gameTokenExpireAt = (refreshed.gameTokenExpireAt as number) || 0;
            persistCred();
            diag = "kuaishou_refreshed";
            return "ok";
        };
        const tryUserInfo = async () => {
            const uiDiag: Record<string, unknown> = {};
            const ui = await kuaishouQueryUserInfo(cfg, dev, ksGameId, gameToken, uiDiag);
            if (ui) {
                applyUserInfo(ui);
                persistCred(); // nick/realname/updatedAt 落盘（L5）
                diag = "kuaishou_info_ok";
                return "ok";
            }
            if (uiDiag.transient) ksTransient = true;
            if (uiDiag.explicit) ksInfoExplicit = true;
            return uiDiag.explicit ? "explicit" : "transient";
        };

        if (needRefresh && refreshToken) {
            try {
                const r = await tryRefresh();
                if (r === "identity") return null; // M1 identity 变化拒绝
            } catch (err) {
                if (errLooksTransient(err)) ksTransient = true;
                else ksRefreshExplicit = true;
            }
            if (diag === "kuaishou_cached") {
                // M4：refresh 明确失败只证伪 refreshToken，不否决
                // gameToken——再 user_info 活验 gameToken 本身。
                const uiRes = await tryUserInfo();
                if (uiRes === "explicit") return null; // gameToken 被直接证伪
            }
        } else if (needRefresh || !localProvenValid) {
            // 无 refreshToken 且过期/未知/force：先 user_info 活验（M3）
            const uiRes = await tryUserInfo();
            if (uiRes === "explicit") {
                if (refreshToken) {
                    try {
                        const r = await tryRefresh();
                        if (r === "identity") return null;
                    } catch (err) {
                        if (errLooksTransient(err)) ksTransient = true;
                        else return null;
                    }
                } else {
                    return null;
                }
            }
        } else {
            // 本地窗口内也活验 user_info；明确拒绝先 refresh 换新
            // token，瞬时故障放行未过期 cached。
            const uiRes = await tryUserInfo();
            if (uiRes === "explicit" && refreshToken) {
                try {
                    const r = await tryRefresh();
                    if (r === "identity") return null;
                    ksInfoExplicit = false;
                } catch (err) {
                    if (errLooksTransient(err)) ksTransient = true;
                    else ksRefreshExplicit = true;
                }
            } else if (uiRes === "explicit") {
                return null;
            }
        }

        if (diag === "kuaishou_cached") {
            if (ksInfoExplicit) return null; // gameToken 已被 user_info 明确证伪，无条件拒绝 cached
            // 本地未过期 = 已知未过期，或未知过期且 updatedAt 在
            // 未证过期窗口内；已知已过期绝不降级放行旧 token。
            const localNotExpired = localProvenValid || (expireAt <= 0 && credUpdatedWithin(cred));
            if (ksRefreshExplicit && !ksTransient) {
                // 续期明确失败、gameToken 未被证伪：本地未过期时
                // 降级放行（M4）。
                if (localNotExpired) {
                    diag = "cached_unverified_explicit";
                } else {
                    return null;
                }
            } else if (ksTransient) {
                if (localNotExpired) {
                    diag = "cached_unverified";
                } else {
                    markPrepareTransient(gid, "kuaishou_new");
                    return null;
                }
            } else if (localProvenValid) {
                diag = "cached_unverified";
            } else {
                return null;
            }
        }
        if (ksRefreshExplicit && refreshToken) {
            // 续期已被明确拒绝、靠 user_info/cached 兜底成功：
            // refreshToken 已死，清掉避免下次重复走死续期；
            // 不刷新 updatedAt，不给 cached 窗口续命。
            refreshToken = "";
            cred.refreshToken = "";
            saveChannelCred(gs, "kuaishou_new", cred);
            saveState(state);
        }
        const loginCh = String(cfg.login_channel || "kuaishou_new");
        const appCh = String(cfg.app_channel || kc.defaultAppChannel);
        const realname = JSON.stringify({ realname_type: realnameType });
        return {
            channel: "kuaishou_new",
            loginChannel: loginCh,
            appChannel: appCh,
            sdkVersion: String(cfg.sdk_version || kc.defaultSdkVersion),
            uid: ksGameId,
            session: gameToken,
            escapeSlash: true,
            extraReq: { is_unisdk_guest: 0, get_access_token: "1", realname },
            extraSeed: { realname },
            diag,
        };
    }
    Object.assign(ctx, { prepareKuaishouSession });
}
