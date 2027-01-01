import type { ChannelCtx, JsonView } from "../types";
import { asJson } from "../types";
// Channel section installed onto the shared factory context.
export function installMyAppQqSession(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        fetchNickJsonShortTimeout,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hmacSha256Base64,
        isDangerousKey,
        isHostOrSubdomain,
        isHttpsUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        notify,
        parseQuery,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        randomUuid,
        realnameJson,
        resolveGameId,
        resp,
        safeHostUrl,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        urlHostOf,
        withIoRecorder,
        ysdkSig,
    } = ctx;
    async function prepareMyAppQqSession(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "myapp_qq");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "myapp_qq");
        if (!cfg || !c || !c.openid || !c.atk) return null;
        const nowSec = Math.floor(Date.now() / 1000);
        const localWindowValid =
            Number(c.issuedAt) > 0 &&
            Number(c.atkExpire) > 0 &&
            Number(c.issuedAt) + Number(c.atkExpire) > nowSec + 60;
        let qqDiag = "qq_cached_unverified";
        let qqLiveOk = false;
        let qqTransient = false;
        let qqExplicitInvalid = false;
        try {
            // H1 统一判定：本地窗口过期/未知不再硬门禁判死，回上游
            // get_user_info 活验（与 verify 同一判定）；活验成功即放行，
            // 不回写 issuedAt 假装续期（rtk 未使用）。本地窗口内时
            // get_user_info 只是资料接口，失败不致命，diag 标明未活验；
            // 窗口外必须活验成功才放行。
            const uResp = await fetchDirect(
                "https://graph.qq.com/user/get_user_info?" +
                    encodeForm({
                        access_token: c.atk,
                        oauth_consumer_key: cfg.offer_id,
                        openid: c.openid,
                    }),
                "GET",
                {},
            );
            let uJson: JsonView = {};
            try {
                uJson = jsonObj(uResp.body);
            } catch (_) {
                uJson = {};
            }
            if (
                Number(uResp.statusCode) >= 200 &&
                Number(uResp.statusCode) < 300 &&
                Number(uJson.ret) === 0
            ) {
                qqLiveOk = true;
                qqDiag = "qq_info_ok";
            } else if (
                [100012, 100014, 100015, 100016, 100026, 100027].indexOf(Number(uJson.ret)) !==
                    -1 ||
                /access_token.*(expired|invalid|revoked)|token.*(过期|失效|撤销)|授权.*(过期|失效|撤销)/i.test(
                    String(uJson.msg || uJson.message || ""),
                )
            ) {
                // 与 verify 同一明确失效 ret 列表：atk 已被证伪，
                // 本地窗口未过期也不能 cached 放行。
                qqExplicitInvalid = true;
            } else if (
                isTransientHttpStatus(uResp.statusCode) ||
                uJson.ret === undefined ||
                Number(uJson.ret) === -1
            ) {
                qqTransient = true;
            }
        } catch (err) {
            if (errLooksTransient(err)) qqTransient = true;
        }
        if (qqExplicitInvalid) return null;
        if (!localWindowValid && !qqLiveOk) {
            if (qqTransient) markPrepareTransient(gid, "myapp_qq");
            return null;
        }

        const extraDataStr = JSON.stringify({
            login_type: 2,
            session_id: "openid",
            session_type: "kp_actoken",
            openid: c.openid,
            openkey: c.atk,
            pf: c.pf || "",
            pfkey: c.pfKey || "",
            zoneid: "1",
        });

        return {
            channel: "myapp",
            loginChannel: "myapp",
            appChannel: "myapp",
            sdkVersion: cfg.sdk_version,
            uid: c.openid,
            session: c.atk,
            escapeSlash: true,
            extraReq: {
                is_unisdk_guest: 0,
                get_access_token: "1",
                extra_data: extraDataStr,
                realname: realnameJson(0, false),
            },
            extraSeed: {
                extra_data: extraDataStr,
                realname: realnameJson(0, false),
            },
            diag: qqDiag,
        };
    }

    async function verifyMyAppQqSession(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "myapp_qq");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "myapp_qq");
        if (!cfg || !c)
            return { ok: true, status: "expired", message: "未找到 QQ 登录凭据，请重新登录" };
        const openid = String(c.openid || "").trim();
        const atk = String(c.atk || "").trim();
        const qqAppId = String(cfg.offer_id || "").trim();
        if (!openid || !atk || !qqAppId) {
            return { ok: true, status: "expired", message: "QQ 登录凭据不完整，请重新登录" };
        }
        return withIoRecorder(async (io) => {
            try {
                const resp = await fetchDirect(
                    "https://graph.qq.com/user/get_user_info?" +
                        encodeForm({
                            access_token: atk,
                            oauth_consumer_key: qqAppId,
                            openid,
                        }),
                    "GET",
                    {},
                );
                let json: unknown = null;
                try {
                    json = jsonObj(resp.body);
                } catch (_) {}
                if (isTransientHttpStatus(resp.statusCode)) {
                    return {
                        ok: true,
                        status: "network_error",
                        message: "QQ 服务暂时不可用，请稍后重试",
                    };
                }
                if (
                    Number(resp.statusCode) >= 200 &&
                    Number(resp.statusCode) < 300 &&
                    json &&
                    Number(asJson(json).ret) === 0
                ) {
                    const cred = Object.assign({}, c);
                    const nick =
                        String(asJson(json).nickname || "").trim() ||
                        String(cred.nick || "").trim() ||
                        openid;
                    cred.nick = nick;
                    cred.updatedAt = Date.now();
                    saveChannelCred(gs, "myapp_qq", cred);
                    // 活验成功不假装续期：rtk 未使用，不回写 issuedAt/atkExpire
                    // 续窗；prepare 与 verify 同以 get_user_info 活验判定（H1）。
                    if (!saveState(state)) {
                        return {
                            ok: true,
                            status: "network_error",
                            message: "QQ 凭证保存失败，请稍后重试",
                        };
                    }
                    return {
                        ok: true,
                        status: "valid",
                        nick,
                        diag: "qq_info_ok",
                        message: "凭证有效",
                    };
                }
                // ret 分类（L4）：仅明确的 token 失效/过期/撤销/未授权判
                // expired；系统繁忙、资料权限、未知 ret 与解析失败都只是
                // 「暂时无法确认」，不判死凭据。
                const qqRet =
                    json && asJson(json).ret !== undefined ? Number(asJson(json).ret) : NaN;
                const qqMsg = String((json && (asJson(json).msg || asJson(json).message)) || "");
                if (
                    [100012, 100014, 100015, 100016, 100026, 100027].indexOf(qqRet) !== -1 ||
                    /access_token.*(expired|invalid|revoked)|token.*(过期|失效|撤销)|授权.*(过期|失效|撤销)/i.test(
                        qqMsg,
                    )
                ) {
                    return {
                        ok: true,
                        status: "expired",
                        message: "QQ 授权已过期或失效，请重新登录",
                    };
                }
                return {
                    ok: true,
                    status: "network_error",
                    message: "QQ 授权暂时无法确认，请稍后重试",
                };
            } catch (err) {
                if ((io.httpResponses === 0 && io.ioErrors > 0) || errLooksTransient(err)) {
                    return {
                        ok: true,
                        status: "network_error",
                        message: "网络连接异常，请检查网络后重试",
                    };
                }
                return {
                    ok: true,
                    status: "network_error",
                    message: "QQ 授权暂时无法确认，请稍后重试",
                };
            }
        });
    }
    Object.assign(ctx, { prepareMyAppQqSession, verifyMyAppQqSession });
}
