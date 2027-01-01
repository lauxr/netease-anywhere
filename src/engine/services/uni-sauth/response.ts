import type { JsonObject, ServiceCtx } from "../types";
export function installUniSauthResponse(ctx: ServiceCtx) {
    const {
        BASE64_RE,
        HEX_SHA256_RE,
        PANEL_BASE,
        SAUTH_PLAN_PREFIX,
        base64DecodeUtf8,
        base64EncodeUtf8,
        channelTraits,
        doneOnce,
        encodeUrlQueryAllowed,
        findHeaderKey,
        findSavedQrUser,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getEffectiveMode,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        hmacSha256Hex,
        isPlainObject,
        jsonReply,
        loadState,
        log,
        notify,
        parseJwtExp,
        peekSauthPlan,
        prepareChannelSession,
        quoteStrict,
        randomHex,
        readSauthPlans,
        refreshNeteaseQrAccessToken,
        removeSauthPlan,
        replaySavedQrUniSauth,
        req,
        resp,
        safeJsonParse,
        saveState,
        syncSavedQrOauth2,
        urlHostOf,
        utf8ToBytes,
        writeSauthPlan,
    } = ctx;
    const { buildSimulatorSauthStr } = ctx;
    async function handleUniSauthResponse(match: Record<string, unknown>) {
        if (resp.bodyDecodeOk === false) {
            // 响应体解不开：合成错误阻止登录，不透传无注入的渠道响应
            return doneOnce({
                status: 400,
                headers: {
                    "Content-Type": "application/json; charset=utf-8",
                    "Cache-Control": "no-store",
                },
                body: JSON.stringify({ code: 400, error: "invalid_body_encoding" }),
            });
        }
        const pathGameId = match[2] || "";
        const planKey = SAUTH_PLAN_PREFIX + pathGameId;
        const origStatusCode = getResponseStatus(resp);
        let statusCode = origStatusCode;
        const rawBody = typeof resp.body === "string" ? resp.body : "";
        let finalBody = rawBody;
        let replayed = false;

        // 先看响应里的 sdkuid，再按 uid 精确取对应请求的 plan；取不到
        // （串话/过期/已被消费）就不注入，也不消费别人的 plan。
        let loginUid = "";
        try {
            const respObj0 = safeJsonParse(rawBody);
            if (isPlainObject(respObj0) && respObj0.unisdk_login_json) {
                const loginObj0 = safeJsonParse(base64DecodeUtf8(respObj0.unisdk_login_json));
                if (isPlainObject(loginObj0)) loginUid = String(loginObj0.sdkuid || "");
            }
        } catch (_) {}
        let plan = peekSauthPlan(planKey, loginUid);
        if (!plan && !loginUid) {
            // 401 响应无 unisdk_login_json：按 savedQrUid 扫描 channel
            // plan（唯一一条才认），供扫码缓存续期恢复；不放宽其它匹配。
            try {
                const respObj401 = safeJsonParse(rawBody, null);
                if (
                    isPlainObject(respObj401) &&
                    (respObj401.code === 401 || respObj401.code === "401")
                ) {
                    const cands = readSauthPlans(planKey).filter(
                        (pl) => pl.kind === "channel" && pl.savedQrUid && pl.gameId === pathGameId,
                    );
                    if (cands.length === 1) plan = cands[0];
                }
            } catch (_) {}
        }
        if (!plan || plan.gameId !== pathGameId) return doneOnce({});

        if (plan.kind === "ios_reset") {
            try {
                const respObj = safeJsonParse(rawBody);
                if (
                    statusCode === 200 &&
                    isPlainObject(respObj) &&
                    (respObj.code === 200 || respObj.code === "200")
                ) {
                    const loginObj = safeJsonParse(base64DecodeUtf8(respObj.unisdk_login_json));
                    if (isPlainObject(loginObj)) {
                        let props = loginObj.props;
                        let asStr = false;
                        if (props === undefined || props === null) props = {};
                        else if (typeof props === "string") {
                            asStr = true;
                            props = safeJsonParse(props);
                        }
                        if (isPlainObject(props)) {
                            const resetProps: Record<string, unknown> = { PLATFORM: "ios" };
                            if (plan.useSimulatorBridge) {
                                resetProps.LOGIN_CHANNEL = "netease";
                                resetProps.APP_CHANNEL = "app_store";
                                resetProps.PAY_CHANNEL = "app_store";
                                resetProps.SOURCE_APP_CHANNEL = "app_store";
                                resetProps.SOURCE_PLATFORM = "ios";
                                if (typeof loginObj.sdkuid === "string" && loginObj.sdkuid) {
                                    resetProps.UID = loginObj.sdkuid;
                                    resetProps.UIN = loginObj.sdkuid;
                                }
                                if (typeof loginObj.username === "string" && loginObj.username) {
                                    resetProps.FULL_UID = loginObj.username;
                                    resetProps.FULL_UIN = loginObj.username;
                                }
                            }
                            for (const k of Object.keys(props)) {
                                if (Object.hasOwn(resetProps, k.toUpperCase())) delete props[k];
                            }
                            Object.assign(props, resetProps);
                            loginObj.props = asStr ? JSON.stringify(props) : props;
                            respObj.unisdk_login_json = base64EncodeUtf8(JSON.stringify(loginObj));
                            finalBody = JSON.stringify(respObj);
                        }
                    }
                }
            } catch (_) {}
            log("uni_sauth ios_reset [" + pathGameId + "]", "http=" + statusCode);
            if (finalBody !== rawBody) removeSauthPlan(planKey, plan.reqId); // 成功才消费
            return finalBody !== rawBody ? doneOnce({ body: finalBody }) : doneOnce({});
        }

        if (plan.kind === "official") {
            try {
                const respObj = safeJsonParse(rawBody);
                if (
                    statusCode === 200 &&
                    isPlainObject(respObj) &&
                    (respObj.code === 200 || respObj.code === "200")
                ) {
                    const loginObj = safeJsonParse(base64DecodeUtf8(respObj.unisdk_login_json));
                    if (isPlainObject(loginObj) && loginObj.sdkuid === plan.uid) {
                        let props = loginObj.props;
                        let asStr = false;
                        if (props === undefined || props === null) props = {};
                        else if (typeof props === "string") {
                            asStr = true;
                            props = safeJsonParse(props);
                        }
                        if (isPlainObject(props)) {
                            const backfill: Record<string, unknown> = { SAUTH_JSON: plan.seedJson };
                            if (plan.injectPlatformProp || plan.useSimulatorBridge) {
                                backfill.PLATFORM = "ad";
                            }
                            if (plan.useSimulatorBridge) {
                                const seedObj = isPlainObject(plan.seedObj)
                                    ? plan.seedObj
                                    : safeJsonParse(plan.seedJson || "{}");
                                const uname =
                                    typeof loginObj.username === "string" && loginObj.username
                                        ? loginObj.username
                                        : "";
                                const finalUid = String(loginObj.sdkuid || plan.uid || "");
                                if (uname) {
                                    backfill.FULL_UID = uname;
                                    backfill.FULL_UIN = uname;
                                }
                                backfill.SAUTH_STR = buildSimulatorSauthStr(
                                    seedObj,
                                    "netease",
                                    "netease",
                                    uname,
                                    false,
                                    finalUid,
                                );
                                backfill.LOGIN_CHANNEL = "netease_simulator";
                                backfill.APP_CHANNEL = "netease";
                                backfill.PAY_CHANNEL = "netease";
                                backfill.SOURCE_APP_CHANNEL = "netease";
                                backfill.SOURCE_PLATFORM = "ad";
                                backfill.UID = finalUid;
                                backfill.UIN = finalUid;
                                backfill.SESSION = String(plan.sessionToken || "");
                            }
                            for (const k of Object.keys(props)) {
                                if (Object.hasOwn(backfill, k.toUpperCase())) delete props[k];
                            }
                            Object.assign(props, backfill);
                            loginObj.props = asStr ? JSON.stringify(props) : props;
                            respObj.unisdk_login_json = base64EncodeUtf8(JSON.stringify(loginObj));
                            finalBody = JSON.stringify(respObj);
                        }
                    }
                }
            } catch (_) {}
            log("uni_sauth official [" + pathGameId + "]", "http=" + statusCode);
            if (finalBody !== rawBody) removeSauthPlan(planKey, plan.reqId);
            return finalBody !== rawBody ? doneOnce({ body: finalBody }) : doneOnce({});
        }

        let resInfo = "http=" + statusCode;
        try {
            let respObj = safeJsonParse(rawBody);
            resInfo += ",code=" + String(respObj && isPlainObject(respObj) ? respObj.code : "");
            if (
                plan.savedQrUid &&
                isPlainObject(respObj) &&
                (respObj.code === 401 || respObj.code === "401")
            ) {
                const st = loadState();
                const g = getGameState(st, pathGameId);
                const rec = findSavedQrUser(g, plan.savedQrUid)!;
                const rp = isPlainObject(plan.savedQrReplay) ? plan.savedQrReplay : null;
                const gameProfile = getGame(pathGameId);
                const nowSec = Math.floor(Date.now() / 1000);
                const refExp = rec && rec.refreshToken ? parseJwtExp(rec.refreshToken) : 0;
                const refValid = Boolean(
                    rec && rec.refreshToken && (!refExp || nowSec < refExp - 60),
                );
                let shouldDelete = false;
                if (rp && gameProfile && refValid && !rp.didPreRefresh && !rp.preRefreshRejected) {
                    try {
                        const refRes = await refreshNeteaseQrAccessToken(
                            gameProfile,
                            rp.url,
                            pathGameId,
                            rec.refreshToken,
                        );
                        if (refRes.ok && refRes.token) {
                            rec.sauth = Object.assign(
                                {},
                                isPlainObject(rec.sauth) ? rec.sauth : {},
                                { access_token: refRes.token },
                            );
                            rec.refreshedAt = Date.now();
                            rec.updatedAt = Date.now();
                            if (
                                isPlainObject(g.savedQrSauth) &&
                                String(g.savedQrSauth.uid || "") === plan.savedQrUid
                            )
                                g.savedQrSauth = rec;
                            if (isPlainObject(g.savedQrUsers))
                                g.savedQrUsers[String(plan.savedQrUid)] = rec;
                            saveState(st);
                            const replay = await replaySavedQrUniSauth(
                                gameProfile,
                                rp,
                                refRes.token,
                            );
                            if (replay && typeof replay.body === "string") {
                                let replayObj: JsonObject | null = null;
                                try {
                                    replayObj = safeJsonParse(
                                        replay.body,
                                        null,
                                    ) as JsonObject | null;
                                } catch (_) {}
                                if (
                                    Number(replay.statusCode) === 200 &&
                                    isPlainObject(replayObj) &&
                                    (replayObj.code === 200 || replayObj.code === "200")
                                ) {
                                    respObj = replayObj;
                                    statusCode = 200;
                                    finalBody = replay.body;
                                    replayed = true;
                                    resInfo = "http=200,code=200,replayed=1";
                                    if (isPlainObject(plan.seedObj))
                                        plan.seedObj.access_token = refRes.token;
                                    log(
                                        "mpay saved_qr_401_recovered",
                                        "game=" + pathGameId + " uid=" + plan.savedQrUid,
                                    );
                                } else if (
                                    isPlainObject(replayObj) &&
                                    (replayObj.code === 401 || replayObj.code === "401")
                                ) {
                                    shouldDelete = true;
                                }
                            }
                        } else if (refRes.rejected) {
                            shouldDelete = true;
                        }
                    } catch (err) {
                        log("mpay saved_qr_401_retry_err", formatErr(err));
                    }
                } else if (!refValid || !rp || rp.didPreRefresh || rp.preRefreshRejected) {
                    shouldDelete = true;
                }
                if (shouldDelete) {
                    if (isPlainObject(g.savedQrUsers))
                        delete g.savedQrUsers[String(plan.savedQrUid)];
                    if (
                        isPlainObject(g.savedQrSauth) &&
                        String(g.savedQrSauth.uid || "") === plan.savedQrUid
                    )
                        g.savedQrSauth = null;
                    saveState(st);
                    log("mpay saved_qr_expired", "game=" + pathGameId + " uid=" + plan.savedQrUid);
                }
            }
            if (isPlainObject(respObj) && respObj.code !== 200 && respObj.code !== "200") {
                const errMsg =
                    respObj.status || respObj.msg || respObj.message || respObj.reason || "";
                if (errMsg) resInfo += ",msg=" + String(errMsg);
            }
            if (
                statusCode === 200 &&
                isPlainObject(respObj) &&
                (respObj.code === 200 || respObj.code === "200")
            ) {
                const loginObj = safeJsonParse(base64DecodeUtf8(respObj.unisdk_login_json));
                if (
                    isPlainObject(loginObj) &&
                    isPlainObject(plan.seedObj) &&
                    plan.uid &&
                    String(loginObj.sdkuid || "") === String(plan.uid) &&
                    String(plan.seedObj.sdkuid || "") === String(plan.uid)
                ) {
                    if (plan.qrRefreshUid && isPlainObject(loginObj.oauth2)) {
                        const st2 = loadState();
                        const g2 = getGameState(st2, pathGameId);
                        if (syncSavedQrOauth2(g2, pathGameId, plan.qrRefreshUid, loginObj)) {
                            saveState(st2);
                        }
                    }
                    const seedJson = JSON.stringify(plan.seedObj);
                    const finalUid = String(loginObj.sdkuid || plan.uid);
                    const strMap = Object.assign({}, plan.seedObj);
                    if (typeof loginObj.username === "string") strMap.username = loginObj.username;
                    const sauthStr = plan.useSimulatorBridge
                        ? buildSimulatorSauthStr(
                              plan.seedObj,
                              plan.loginCh,
                              plan.appCh,
                              typeof loginObj.username === "string" ? loginObj.username : "",
                              Boolean(plan.strictUrlEncodeValues),
                              finalUid,
                          )
                        : plan.strictUrlEncodeValues
                          ? Object.keys(strMap)
                                .map((k) => k + "=" + quoteStrict(strMap[k]))
                                .join("&")
                          : encodeUrlQueryAllowed(
                                Object.keys(strMap)
                                    .map((k) => k + "=" + String(strMap[k]))
                                    .join("&"),
                            );

                    let props = loginObj.props;
                    let asStr = false;
                    if (props === undefined || props === null) props = {};
                    else if (typeof props === "string") {
                        asStr = true;
                        props = safeJsonParse(props);
                    }

                    if (isPlainObject(props)) {
                        const backfill: Record<string, unknown> = {
                            SAUTH_JSON: seedJson,
                            SAUTH_STR: sauthStr,
                            LOGIN_CHANNEL: plan.useSimulatorBridge
                                ? "netease_simulator"
                                : plan.loginCh,
                            APP_CHANNEL: plan.appCh,
                            SOURCE_APP_CHANNEL: plan.appCh,
                            SOURCE_PLATFORM: "ad",
                            UID: finalUid,
                            UIN: finalUid,
                            CHANNEL_UID: finalUid,
                            SDK_CHANNEL_ID: plan.loginCh,
                            SESSION: plan.sessionToken,
                            EXT_ACCESS_TOKEN: "",
                            EXT_ACCOUNT_ID: "",
                        };
                        if (plan.useSimulatorBridge) backfill.PAY_CHANNEL = plan.appCh;
                        if (typeof loginObj.username === "string" && loginObj.username) {
                            backfill.FULL_UIN = loginObj.username;
                            if (plan.useSimulatorBridge) backfill.FULL_UID = loginObj.username;
                        }
                        if (plan.injectPlatformProp || plan.useSimulatorBridge) {
                            backfill.PLATFORM = "ad";
                        }
                        for (const k of Object.keys(props)) {
                            if (Object.hasOwn(backfill, k.toUpperCase())) delete props[k];
                        }
                        Object.assign(props, backfill);
                        loginObj.props = asStr ? JSON.stringify(props) : props;
                        respObj.unisdk_login_json = base64EncodeUtf8(JSON.stringify(loginObj));
                        finalBody = JSON.stringify(respObj);
                        const dom =
                            typeof loginObj.username === "string" &&
                            loginObj.username.indexOf("@") !== -1
                                ? loginObj.username.slice(loginObj.username.indexOf("@"))
                                : "none";
                        resInfo += ",dom=" + dom;
                    }
                }
            }
        } catch (err) {
            resInfo += ",err=" + formatErr(err);
        }

        notify((plan.gameName || pathGameId) + " " + plan.channel, "ref=" + plan.diag, resInfo);
        if (finalBody !== rawBody) removeSauthPlan(planKey, plan.reqId); // 失败保留 plan 至 TTL
        if (replayed) {
            return origStatusCode !== 200
                ? doneOnce({ status: 200, body: finalBody })
                : doneOnce({ body: finalBody });
        }
        return finalBody !== rawBody ? doneOnce({ body: finalBody }) : doneOnce({});
    }
    Object.assign(ctx, { handleUniSauthResponse });
}
