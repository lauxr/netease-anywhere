import type { ChannelCtx, JsonView } from "../types";
// Channel section installed onto the shared factory context.
export function installM233Session(ctx: ChannelCtx) {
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
    const { ensureM233Device, m233RefreshAccount, m233RefreshViaAppToken, m233RenewAppToken } = ctx;
    async function prepareM233Session(
        state: unknown,
        gameId: string,
        opts: Record<string, unknown>,
    ) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "m233");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "m233");
        if (!cfg || !c) return null;
        const appKey = String(cfg.app_key || "").trim();
        if (!appKey) return null;

        const mc = CHANNEL_COMMON.m233;
        const dev = ensureM233Device(state, gid);
        const cred = Object.assign({}, c);

        let uuid = String(cred.m233Uuid || "");
        let sessionId = String(cred.m233SessionId || "");
        let nick = String(cred.nick || "");
        let diag = "m233_direct_cached";

        const combineToken = String(cred.m233CombineToken || "");
        let appAccessToken = String(cred.m233AccessToken || "");
        let appRefreshToken = String(cred.m233RefreshToken || "");
        let appAccessExpire = Number(cred.m233AccessTokenExpire || 0);
        let refreshed: JsonView | null = null;
        const hadUuid = Boolean(uuid);
        // direct（sessionId/combine 直连校验）与 app（renew/empower）
        // 的 explicit/transient 分开记：后一路的 transient 不得
        // 覆盖洗白前一路的 explicit，反之亦然。
        let directExplicit = false;
        let directTransient = false;
        let appTransient = false;
        let appRenewExplicit = false;
        let appEmpowerExplicit = false;
        const classifyM233Err = (err: unknown) => {
            const msg = formatErr(err);
            const explicitAuth =
                /401|402|身份验证失败|过期|失效|未登录|unauthorized|invalid.*token|token.*invalid/i.test(
                    msg,
                );
            const transient = !explicitAuth && errLooksTransient(msg);
            return { msg, transient, explicit: !transient };
        };

        const directDiag: Record<string, unknown> = {};
        if (uuid && (combineToken || sessionId)) {
            try {
                refreshed = await m233RefreshAccount(
                    cfg,
                    dev,
                    uuid,
                    combineToken,
                    sessionId,
                    directDiag,
                );
                diag = "m233_direct_refresh_ok";
            } catch (err) {
                const cl = classifyM233Err(err);
                directExplicit = cl.explicit;
                directTransient = cl.transient;
                log("m233_refresh_fail", "gid=" + gid + " err=" + cl.msg);
            }
        }
        if (!refreshed && (appAccessToken || appRefreshToken)) {
            const nowMs = Date.now();
            const expMs =
                appAccessExpire > 0 && appAccessExpire < 1e12
                    ? appAccessExpire * 1000
                    : appAccessExpire;
            let renewed = false;
            const doRenew = async () => {
                const r = await m233RenewAppToken(dev, appAccessToken, appRefreshToken);
                appAccessToken = r.accessToken as string;
                appAccessExpire = r.accessTokenExpire as number;
                cred.m233AccessToken = appAccessToken;
                if (r.refreshToken) {
                    appRefreshToken = r.refreshToken as string;
                    cred.m233RefreshToken = r.refreshToken;
                }
                cred.m233AccessTokenExpire = appAccessExpire;
                renewed = true;
                appRenewExplicit = false;
                // 续期新 token 立即落盘：后续 empower 失败也不能丢轮换后的 token
                saveChannelCred(gs, "m233", cred);
                if (!saveState(state)) {
                    try {
                        console.log("[netease] m233 renew token persist failed");
                    } catch (_) {}
                }
            };
            if (appRefreshToken && (!appAccessToken || (expMs > 0 && nowMs >= expMs - 300000))) {
                try {
                    await doRenew();
                } catch (err) {
                    const cl = classifyM233Err(err);
                    if (cl.transient) appTransient = true;
                    else appRenewExplicit = true;
                    log("m233_app_renew_fail", "gid=" + gid + " err=" + cl.msg);
                }
            }
            if (appAccessToken) {
                try {
                    refreshed = await m233RefreshViaAppToken(cfg, dev, appAccessToken);
                    diag = renewed ? "m233_app_renew_ok" : "m233_app_token_ok";
                    appEmpowerExplicit = false;
                } catch (err) {
                    const cl = classifyM233Err(err);
                    if (cl.transient) appTransient = true;
                    else appEmpowerExplicit = true;
                    log("m233_app_empower_fail", "gid=" + gid + " err=" + cl.msg);
                    if (!renewed && appRefreshToken) {
                        let retryRenewOk = false;
                        try {
                            await doRenew();
                            retryRenewOk = true;
                        } catch (err2) {
                            const cl2 = classifyM233Err(err2);
                            if (cl2.transient) appTransient = true;
                            else appRenewExplicit = true;
                            log("m233_app_renew_retry_fail", "gid=" + gid + " err=" + cl2.msg);
                        }
                        if (retryRenewOk) {
                            try {
                                refreshed = await m233RefreshViaAppToken(cfg, dev, appAccessToken);
                                diag = "m233_app_renew_retry_ok";
                                appEmpowerExplicit = false;
                            } catch (err2) {
                                const cl2 = classifyM233Err(err2);
                                if (cl2.transient) appTransient = true;
                                else appEmpowerExplicit = true;
                                log("m233_app_renew_retry_fail", "gid=" + gid + " err=" + cl2.msg);
                            }
                        }
                    }
                }
            }
        }
        if (refreshed && uuid && refreshed.uuid && refreshed.uuid !== uuid) {
            return null; // identity 变化拒绝会话（M1），不静默切 active
        }
        if (refreshed) {
            uuid = refreshed.uuid as string;
            sessionId = refreshed.sessionId as string;
            if (refreshed.nickname) nick = refreshed.nickname as string;
            else if (!nick) nick = uuid;
            cred.m233Uuid = refreshed.uuid;
            if (
                refreshed.combineToken &&
                !(directDiag.combineExplicit && refreshed.combineToken === combineToken)
            ) {
                cred.m233CombineToken = refreshed.combineToken;
            } else if (directExplicit || directDiag.combineExplicit) {
                cred.m233CombineToken = ""; // 直连证伪的死 combineToken 清掉
            }
            if (appRenewExplicit) cred.m233RefreshToken = ""; // 死 app refreshToken 清掉
            cred.m233SessionId = refreshed.sessionId;
            if (refreshed.nickname) cred.m233Nickname = refreshed.nickname;
            cred.m233IsRealName = refreshed.isRealName;
            cred.m233Age = refreshed.age;
            cred.nick = nick;
            cred.updatedAt = Date.now();
            saveChannelCred(gs, "m233", cred);
            if (!hadUuid) removeChannelAccount(gs, "m233", "acct_m233"); // 补全 uuid 后删占位残留
            saveState(state);
        } else if (!(opts && opts.silent) && directExplicit) {
            // 通知只认直连明确拒绝；app 路失败/transient 不误报过期
            const game = getGame(gid);
            notify(
                (game ? game.name : gid) + " 233 乐园登录已过期",
                nick || uuid,
                "请回控制台重新短信登录 233 乐园",
            );
        }

        if (!uuid || !sessionId) {
            if ((directTransient || appTransient) && !directExplicit)
                markPrepareTransient(gid, "m233");
            return null;
        }
        if (!refreshed) {
            // sessionId 被直连明确证伪：禁 cached，app 路的
            // transient 不能洗白。直连 transient + 本地未证过期
            // 才放行 cached（app explicit 只证伪 app 凭据）。
            if (directExplicit) return null;
            if (directTransient && credUpdatedWithin(cred)) {
                diag =
                    appRenewExplicit || appEmpowerExplicit
                        ? "cached_unverified_explicit"
                        : "cached_unverified";
                if (appRenewExplicit || appEmpowerExplicit) {
                    // 兜底成功清死 app 字段，不刷新 updatedAt
                    if (appRenewExplicit) cred.m233RefreshToken = "";
                    if (appEmpowerExplicit) cred.m233AccessToken = "";
                    saveChannelCred(gs, "m233", cred);
                    saveState(state);
                }
            } else {
                if (directTransient || appTransient) markPrepareTransient(gid, "m233");
                return null;
            }
        }
        const loginCh = String(cfg.login_channel || mc.defaultLoginChannel);
        const appCh = String(cfg.app_channel || mc.defaultAppChannel);
        const realname = realnameJson(Number(cred.m233Age || 0), false);
        return {
            channel: "m233",
            loginChannel: loginCh,
            appChannel: appCh,
            sdkVersion: cfg.sdk_version || "3.2.22",
            uid: uuid,
            session: sessionId,
            escapeSlash: true,
            extraReq: { is_unisdk_guest: 0, get_access_token: "1", realname },
            extraSeed: { realname },
            diag,
        };
    }
    Object.assign(ctx, { prepareM233Session });
}
