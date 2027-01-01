import type { ChannelCtx, JsonObject, JsonView } from "../types";
// Channel section installed onto the shared factory context.
export function installHuaweiSession(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        encodeForm,
        errLooksTransient,
        escapeXml,
        fetchDirect,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        mergeSetCookies,
        notify,
        parseXmlTag,
        qrExpiredByAge,
        qrMsgLooksExpired,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomDigits,
        randomHex,
        randomUuid,
        realnameJson,
        resolveGameId,
        resp,
        safeHostUrl,
        saveChannelCred,
        saveState,
        serializeCookies,
        sha256Hex,
    } = ctx;
    const { ensureHuaweiDevice, hwCtrId } = ctx;
    async function ensureHuaweiGameToken(
        cfg: Record<string, unknown>,
        cred: Record<string, unknown>,
        dev: Record<string, unknown>,
        needOpenId: unknown,
        forceRefresh: unknown,
        diagOut: Record<string, unknown>,
    ) {
        const now = Math.floor(Date.now() / 1000);
        if (
            !forceRefresh &&
            cred.accessToken &&
            cred.expiredTime &&
            now < Number(cred.expiredTime) - 60 &&
            (!needOpenId || cred.openId)
        ) {
            return cred.accessToken;
        }
        const st = cred.serviceToken as string;
        if (!st || st.length < 20) return "";
        const transformed = st.slice(0, 20) + sha256Hex(st + ":" + cfg.package_name);
        const url =
            CHANNEL_COMMON.huawei.oauthHost +
            "/oauth2/v3/silent_token?client_id=" +
            cfg.app_id +
            "&sdkVersion=61400300&ctrID=" +
            hwCtrId();
        const body = encodeForm({
            grant_type: "service_token",
            service_token: transformed,
            scope: "openid",
            device_type: "6",
            package_name: cfg.package_name,
            siteId: "1",
            device_id: dev.device_uuid,
            need_code: "true",
            client_id: cfg.app_id,
        });
        let resp;
        try {
            resp = await fetchDirect(
                url,
                "POST",
                {
                    "Content-Type": "application/x-www-form-urlencoded",
                    Authorization: String(Date.now()),
                    "User-Agent": CHANNEL_COMMON.huawei.ua,
                },
                body,
            );
        } catch (err) {
            if (diagOut) {
                if (errLooksTransient(err)) diagOut.transient = true;
                else diagOut.explicit = true;
            }
            return "";
        }
        let data: JsonObject = {};
        try {
            data = jsonObj(resp.body);
        } catch (_) {
            data = {};
        }
        if (!data.access_token || data.error) {
            if (diagOut) {
                if (isTransientHttpStatus(resp.statusCode)) diagOut.transient = true;
                else diagOut.explicit = true; // ST 被明确拒绝（M4 分类）
            }
            return "";
        }
        if (data.open_id && cred.openId && String(data.open_id) !== String(cred.openId)) {
            if (diagOut) diagOut.identityMismatch = true;
            return ""; // identity 变化拒绝会话（M1），不覆盖旧 openId
        }
        cred.accessToken = String(data.access_token);
        if (data.open_id) cred.openId = String(data.open_id);
        cred.expiredTime = now + Number(data.expire_in || data.expires_in || 3600);
        return cred.accessToken;
    }

    async function prepareHuaweiSession(state: unknown, gameId: string, forceRefresh: unknown) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "huawei");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "huawei");
        if (!cfg || !c || !c.serviceToken) return null;
        const dev = ensureHuaweiDevice(state, gid);
        const cred = Object.assign({}, c);

        if (cfg.openid_auth) {
            const hwDiag: Record<string, unknown> = {};
            // 缓存命中（未走 silent_token 网络请求）diag 标 cached，
            // 不冒充活验 ok。
            const hwCachedHit =
                !forceRefresh &&
                Boolean(cred.accessToken) &&
                Number(cred.expiredTime || 0) > Math.floor(Date.now() / 1000) + 60 &&
                Boolean(cred.openId);
            let at = await ensureHuaweiGameToken(
                cfg,
                cred,
                dev,
                true,
                Boolean(forceRefresh),
                hwDiag,
            );
            let hwDiagName = hwCachedHit && at ? "cached" : "hw_openid_ok";
            if (hwDiag.identityMismatch) return null;
            if (
                !at &&
                cred.accessToken &&
                cred.openId &&
                Number(cred.expiredTime || 0) > Math.floor(Date.now() / 1000) + 60
            ) {
                if (hwDiag.transient) {
                    at = cred.accessToken; // 瞬时故障 + 本地 token 未过期：放行 cached
                    hwDiagName = "cached_unverified";
                } else if (hwDiag.explicit) {
                    // M4：ST 明确失败只证伪 ST，accessToken 未被直接
                    // 证伪且本地未过期：降级放行，verify 不冒充 valid。
                    at = cred.accessToken;
                    hwDiagName = "cached_unverified_explicit";
                }
            }
            saveChannelCred(gs, "huawei", cred);
            saveState(state);
            if (!at || !cred.openId) {
                if (hwDiag.transient && !hwDiag.explicit) markPrepareTransient(gid, "huawei");
                return null;
            }
            const extraData = JSON.stringify({
                playerLevel: "0",
                sdk_info: {
                    openid: String(cred.openId),
                    accessToken: String(at),
                    transtition_version: 2,
                },
            });
            return {
                channel: "huawei",
                sdkVersion: cfg.sdk_version,
                uid: String(cred.openId),
                session: String(at),
                escapeSlash: false,
                strictUrlEncodeValues: true,
                extraReq: {
                    is_unisdk_guest: 0,
                    anonymous: "",
                    get_access_token: "1",
                    extra_data: extraData,
                    timestamp: "",
                    realname: realnameJson(0, false),
                },
                extraSeed: {
                    anonymous: "",
                    get_access_token: "1",
                    extra_data: extraData,
                    timestamp: "",
                    realname: realnameJson(0, false),
                },
                diag: hwDiagName,
            };
        }

        let authData: JsonView | null = null;
        let hwTransient = false;
        let hwExplicit = false;
        let hwDiagName = "hw_sign_ok";
        for (let attempt = 0; attempt < 2; attempt++) {
            const hwDiag: Record<string, unknown> = {};
            const at = await ensureHuaweiGameToken(
                cfg,
                cred,
                dev,
                false,
                Boolean(forceRefresh) && attempt === 0,
                hwDiag,
            );
            if (!at) {
                if (hwDiag.identityMismatch) return null;
                if (hwDiag.transient) hwTransient = true;
                if (hwDiag.explicit) hwExplicit = true;
                break;
            }
            const bodyObj = {
                hmsSdkVersionCode: 60100302,
                hmsSdkVersionName: "6.1.0.302",
                hmsApkVersionName: "6.14.0.302",
                hmsApkVersionCode: 61400302,
                kitver: 61400300,
                thirdAppVersion: "1.5.99",
                clientPackage: "com.huawei.gamebox",
                locale: "zh_CN",
                timeZone: "Asia/Shanghai",
                serviceType: 47,
                odm: 0,
                countryCode: "CN",
                deviceId: dev.deviceId,
                deviceIdType: dev.deviceIdType,
                brand: dev.brand,
                manufacturer: dev.manufacturer,
                phoneType: dev.phoneType,
                androidVersion: dev.androidVersion,
                method: "client.hms.gs.getGameAuthSign",
                appId: cfg.app_id,
                cpId: cfg.cp_id,
                gamePackage: cfg.package_name,
                idType: 2,
                gamePopTime: 0,
                extraBody: "json=" + JSON.stringify({ appId: cfg.app_id }),
                accessToken: at,
            };
            let resp;
            try {
                resp = await fetchDirect(
                    CHANNEL_COMMON.huawei.gameApi,
                    "POST",
                    {
                        "Content-Type": "application/x-www-form-urlencoded",
                        "User-Agent":
                            "com.huawei.hms.game/6.14.0.300 (Linux; Android 12; " +
                            dev.phoneType +
                            ") RestClient/7.0.6.300",
                    },
                    encodeForm(bodyObj),
                );
            } catch (err) {
                if (errLooksTransient(err)) hwTransient = true;
                else hwExplicit = true;
                break;
            }
            let d: JsonObject = {};
            try {
                d = jsonObj(resp.body);
            } catch (_) {
                d = {};
            }
            if (String(d.rtnCode) === "0" && d.playerId && d.gameAuthSign && d.ts) {
                const prevPlayerId = isPlainObject(cred.lastGameAuth)
                    ? String(cred.lastGameAuth.playerId || "")
                    : "";
                if (prevPlayerId && String(d.playerId) !== prevPlayerId) {
                    return null; // identity 变化拒绝会话（M1）
                }
                if (d.openId && cred.openId && String(d.openId) !== String(cred.openId)) {
                    return null;
                }
                authData = d;
                break;
            }
            if (isTransientHttpStatus(resp.statusCode)) {
                hwTransient = true;
                break;
            }
            if (String(d.rtnCode) === "2" && attempt === 0) {
                cred.accessToken = "";
                cred.expiredTime = 0;
            } else {
                hwExplicit = true;
                break;
            }
        }

        if (authData) {
            // 缓存最近一次签发结果：渠道 API 瞬时故障时 10 分钟内可放行，
            // 超过窗口签名时效无据，不放行。
            cred.lastGameAuth = {
                playerId: String(authData.playerId),
                gameAuthSign: String(authData.gameAuthSign),
                ts: String(authData.ts),
                playerLevel: String(
                    authData.playerLevel !== undefined ? authData.playerLevel : "1",
                ),
                openId: String(authData.openId || ""),
                savedAt: Date.now(),
            };
            cred.updatedAt = Date.now();
        } else if (
            (hwTransient || hwExplicit) &&
            isPlainObject(cred.lastGameAuth) &&
            cred.lastGameAuth.playerId &&
            cred.lastGameAuth.gameAuthSign &&
            freshAgeMs(cred.lastGameAuth.savedAt, 10 * 60 * 1000)
        ) {
            // M4：新签名签发明确失败不直接证伪 10 分钟内的旧签名，
            // 降级放行；verify 不冒充 valid。
            authData = cred.lastGameAuth;
            hwDiagName =
                hwExplicit && !hwTransient ? "cached_unverified_explicit" : "cached_unverified";
        }
        saveChannelCred(gs, "huawei", cred);
        saveState(state);
        if (!authData) {
            if (hwTransient && !hwExplicit) markPrepareTransient(gid, "huawei");
            return null;
        }

        const playerLevel = String(authData.playerLevel !== undefined ? authData.playerLevel : "1");
        const extraData = cfg.extra_sdk_info
            ? JSON.stringify({
                  playerLevel,
                  sdk_info: {
                      transtition_version: 1,
                      openId: String(authData.openId || ""),
                      accessToken: String(cred.accessToken || ""),
                  },
              })
            : playerLevel;

        return {
            channel: "huawei",
            sdkVersion: cfg.sdk_version,
            uid: String(authData.playerId),
            session: String(authData.gameAuthSign),
            escapeSlash: false,
            strictUrlEncodeValues: true,
            extraReq: {
                is_unisdk_guest: 0,
                anonymous: "",
                get_access_token: cfg.extra_sdk_info ? "1" : "0",
                extra_data: extraData,
                timestamp: String(authData.ts),
                realname: realnameJson(0, false),
            },
            extraSeed: {
                anonymous: "",
                get_access_token: cfg.extra_sdk_info ? "1" : "0",
                extra_data: extraData,
                timestamp: String(authData.ts),
                realname: realnameJson(0, false),
            },
            diag: hwDiagName,
        };
    }
    Object.assign(ctx, { ensureHuaweiGameToken, prepareHuaweiSession });
}
