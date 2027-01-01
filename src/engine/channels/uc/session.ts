import { asJson, type ChannelCtx } from "../types";
import { asUcSubAccountList, ucSubAccountItems } from "./sub-accounts";
// Channel section installed onto the shared factory context.
export function installUcSession(ctx: ChannelCtx) {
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
    const {
        ucCallApi,
        ucCallWithSiReinit,
        ucFetchAllSubAccounts,
        ucInitConfig,
        ucLoginByServiceTicket,
        ucMergeSubAccounts,
    } = ctx;
    async function prepareUcSession(state: unknown, gameId: string, forceRefresh: unknown) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "uc_platform");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "uc_platform");
        if (!cfg || !c || (!c.sid && !c.refreshToken)) return null;
        const cred = Object.assign({}, c);
        const now = Math.floor(Date.now() / 1000);
        let diag = "cached";

        // H6：sidExpireTime=0（未知）也要续期，不判死；阈值统一
        // 300 秒（needRefresh/force 门槛/verify provenValid 一致）。
        const UC_SID_MARGIN_SEC = 300;
        const sidExpire = Number(cred.sidExpireTime || 0);
        const needRefresh =
            Boolean(forceRefresh) ||
            !cred.sid ||
            !cred.accountId ||
            !(sidExpire > 0) ||
            now >= sidExpire - UC_SID_MARGIN_SEC;
        let ucTransient = false;
        let ucExplicit = false;
        let ucRefreshExplicit = false;
        let ucStExplicit = false;
        if (needRefresh) {
            let refreshed = false;
            let dev: unknown = null;
            if (cred.refreshToken && cred.sid) {
                try {
                    dev = await ucInitConfig(state, gid, false);
                    const res = await ucCallWithSiReinit(state, gid, dev, (d: unknown) =>
                        ucCallApi(cfg, d, "ucid.user.refreshLogin", {
                            sid: cred.sid,
                            refreshToken: cred.refreshToken,
                        }),
                    );
                    const st = (res && res.state) || {};
                    const d = isPlainObject(res && res.data) ? res.data : {};
                    if (Number(asJson(st).code) === 1 && asJson(d).sid) {
                        const retAid = String(asJson(d).accountId || asJson(d).ucid || "").trim();
                        if (retAid && cred.accountId && retAid !== String(cred.accountId)) {
                            return null; // identity 变化拒绝会话（M1/L3）
                        }
                        cred.sid = String(asJson(d).sid);
                        if (retAid) cred.accountId = retAid;
                        if (asJson(d).refreshToken)
                            cred.refreshToken = String(asJson(d).refreshToken);
                        if (asJson(d).serviceTicket)
                            cred.serviceTicket = String(asJson(d).serviceTicket);
                        cred.sidExpireTime = now + Number(asJson(d).timeout || 86400);
                        cred.updatedAt = Date.now();
                        refreshed = true;
                        diag = "rt_ok";
                    } else if (
                        isTransientHttpStatus(res.__httpStatus) ||
                        /繁忙|稍后再|系统|网络|timeout|unavailable/i.test(
                            String(asJson(st).msg || ""),
                        )
                    ) {
                        ucTransient = true;
                    } else {
                        ucExplicit = true;
                        ucRefreshExplicit = true;
                    }
                } catch (err) {
                    if (errLooksTransient(err)) ucTransient = true;
                    else {
                        ucExplicit = true;
                        ucRefreshExplicit = true;
                    }
                }
            }
            if (!refreshed && cred.serviceTicket && cred.accountId) {
                try {
                    if (!dev) dev = await ucInitConfig(state, gid, false);
                    const res = await ucCallWithSiReinit(state, gid, dev, (d: unknown) =>
                        ucLoginByServiceTicket(
                            cfg,
                            d,
                            cred.serviceTicket,
                            cred.accountId,
                            cred.refreshToken || "",
                        ),
                    );
                    const st = (res && res.state) || {};
                    const d = isPlainObject(res && res.data) ? res.data : {};
                    if (Number(asJson(st).code) === 1 && asJson(d).sid) {
                        const retAid = String(asJson(d).accountId || asJson(d).ucid || "").trim();
                        if (retAid && cred.accountId && retAid !== String(cred.accountId)) {
                            return null; // identity 变化拒绝会话（M1/L3）
                        }
                        cred.sid = String(asJson(d).sid);
                        if (retAid) cred.accountId = retAid;
                        if (asJson(d).refreshToken)
                            cred.refreshToken = String(asJson(d).refreshToken);
                        else if (ucRefreshExplicit) cred.refreshToken = ""; // 死 refreshToken 清掉
                        if (asJson(d).serviceTicket)
                            cred.serviceTicket = String(asJson(d).serviceTicket);
                        cred.sidExpireTime = now + Number(asJson(d).timeout || 86400);
                        cred.updatedAt = Date.now();
                        refreshed = true;
                        diag = "st_ok";
                    } else if (
                        isTransientHttpStatus(res.__httpStatus) ||
                        /繁忙|稍后再|系统|网络|timeout|unavailable/i.test(
                            String(asJson(st).msg || ""),
                        )
                    ) {
                        ucTransient = true;
                    } else {
                        ucExplicit = true;
                        ucStExplicit = true;
                    }
                } catch (err) {
                    if (errLooksTransient(err)) ucTransient = true;
                    else {
                        ucExplicit = true;
                        ucStExplicit = true;
                    }
                }
            }
            if (refreshed && forceRefresh && cred.serviceTicket) {
                try {
                    if (!dev) dev = await ucInitConfig(state, gid, false);
                    const subs = asUcSubAccountList(
                        await ucFetchAllSubAccounts(cfg, dev, cred.serviceTicket, null, 0),
                    );
                    if (subs.items.length > 0) {
                        // truncated 的不完整新列表不覆盖完整旧列表：
                        // 与旧列表合并（fresh 标签优先、旧项补齐）。
                        const merged = subs.truncated
                            ? asUcSubAccountList(ucMergeSubAccounts(subs, cred.subAccounts))
                            : subs;
                        if (
                            cred.accountId &&
                            !merged.items.some((x) => x.subOpenId === String(cred.accountId))
                        ) {
                            const prev = ucSubAccountItems(cred.subAccounts).find(
                                (x) => x.subOpenId === String(cred.accountId),
                            );
                            merged.items.unshift(
                                prev || {
                                    subOpenId: String(cred.accountId),
                                    nickName: String(cred.accountId),
                                },
                            );
                        }
                        cred.subAccounts = merged.items;
                    }
                } catch (_) {}
            }
            if (refreshed) {
                saveChannelCred(gs, "uc_platform", cred);
                saveState(state);
            }
        }

        if (!cred.sid || !cred.accountId) {
            if (ucTransient) markPrepareTransient(gid, "uc_platform"); // 混合 explicit+transient 也标
            return null;
        }
        if (diag === "cached" && !(Number(cred.sidExpireTime) > now + UC_SID_MARGIN_SEC)) {
            if (ucTransient) markPrepareTransient(gid, "uc_platform");
            return null; // sid 已过期/临近过期且续期失败：绝不放行
        }
        if (diag === "cached" && needRefresh) {
            if (ucExplicit) {
                // 续期明确失败但 sid 本地未过期：降级放行进游戏，
                // verify 不冒充 valid（混合 transient 也不冒充）。
                diag = "cached_unverified_explicit";
            } else if (ucTransient) {
                diag = "cached_unverified";
            } else if (forceRefresh) {
                diag = "cached_unverified";
            }
        }
        if (diag.indexOf("cached_unverified") === 0 && (ucRefreshExplicit || ucStExplicit)) {
            // 续期明确拒绝但 cached 兜底成功：清死字段，下次不
            // 再走死续期；不刷新 updatedAt/sidExpireTime。
            if (ucRefreshExplicit) cred.refreshToken = "";
            if (ucStExplicit) cred.serviceTicket = "";
            saveChannelCred(gs, "uc_platform", cred);
            saveState(state);
        }
        return {
            channel: "uc_platform",
            loginChannel: String(cfg.login_channel || "uc_platform"),
            appChannel: String(cfg.app_channel || "uc_platform"),
            sdkVersion: cfg.sdk_version,
            uid: String(cred.accountId),
            session: String(cred.sid),
            escapeSlash: true,
            extraReq: {
                is_unisdk_guest: 0,
                get_access_token: "1",
                realname: realnameJson(0, false),
            },
            extraSeed: { realname: realnameJson(0, false) },
            diag,
        };
    }
    Object.assign(ctx, { prepareUcSession });
}
