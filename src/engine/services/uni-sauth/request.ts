import type { PersistedState } from "../../core/types";
import type { JsonObject, ServiceCtx } from "../types";
export function installUniSauthRequest(ctx: ServiceCtx) {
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
    const { updateContentLength } = ctx;
    async function handleUniSauthRequest(match: Record<string, unknown>) {
        const pathGameId = match[2] || "";
        const planKey = SAUTH_PLAN_PREFIX + pathGameId;
        const headers = Object.assign({}, req.headers || {});
        const passthrough = (reason: unknown) => {
            // 不清 plan 槽：并发请求的 plan 按 uid 各自匹配，过期自修剪，
            // 本次放行不能误删别人尚未消费的 plan。
            log("uni_sauth passthrough", reason);
            return doneOnce({});
        };

        // 先读 mode 再校验：渠道模式下任何校验失败都 fail-closed，
        // 绝不透传原 iOS 载荷登错账号；仅 ios/official 模式透传。
        const gameProfile = getGame(pathGameId);
        const earlyState = gameProfile ? loadState() : null;
        const earlyMode = earlyState
            ? getEffectiveMode(pathGameId, getGameState(earlyState, pathGameId))
            : "ios";
        const channelMode = Boolean(gameProfile) && earlyMode !== "ios" && earlyMode !== "official";
        const failClosed = (reason: string) => {
            log("uni_sauth fail_closed", reason + " mode=" + earlyMode);
            return jsonReply(400, {
                code: 400,
                error: "sauth_validation_failed",
                channel: earlyMode,
                message: "渠道登录请求校验失败，已阻止登录以免登错账号，请重试",
            });
        };
        const host = urlHostOf(req.url);
        if (
            gameProfile &&
            host !== "mgbsdk.matrix.netease.com" &&
            host !== "mgb-" + pathGameId + ".unisdk.netease.com"
        ) {
            return channelMode ? failClosed("host_mismatch") : passthrough("host_mismatch");
        }
        if (earlyState && earlyState.__stateCorrupt && channelMode) {
            return jsonReply(500, {
                code: 500,
                error: "state_corrupt",
                message: "本地凭证数据损坏，已阻止渠道登录",
            });
        }
        const method = String(req.method || "").toUpperCase();
        if (method !== "POST" || typeof req.body !== "string" || !req.body) {
            return channelMode ? failClosed("not_post") : passthrough("not_post");
        }
        let payload;
        try {
            payload = safeJsonParse(req.body);
        } catch (_) {
            return channelMode ? failClosed("not_json") : passthrough("not_json");
        }
        if (!isPlainObject(payload) || !gameProfile || payload.gameid !== pathGameId) {
            return channelMode
                ? failClosed("gameid_mismatch")
                : passthrough("gameid_unconfigured(" + pathGameId + ")");
        }

        const signKeyName = findHeaderKey(headers, "X-Client-Sign");
        const timeKeyName = findHeaderKey(headers, "X-Gas-Timestamp");
        const nonceKeyName = findHeaderKey(headers, "X-Gas-Nonce");
        const origSign = signKeyName ? String(headers[signKeyName]) : "";
        const ts = timeKeyName ? String(headers[timeKeyName]) : "";
        const nonce = nonceKeyName ? String(headers[nonceKeyName]) : "";
        const gasSuffix = ts && nonce ? "\n" + ts + "\n" + nonce : "";
        const signPrefix = method + match[1] + (match[3] || "");

        if (
            !signKeyName ||
            !HEX_SHA256_RE.test(origSign) ||
            hmacSha256Hex(gameProfile.sign_key, signPrefix + req.body + gasSuffix) !==
                origSign.toLowerCase()
        ) {
            return channelMode ? failClosed("sign_check_failed") : passthrough("sign_check_failed");
        }

        const state = earlyState as PersistedState;
        const gs = getGameState(state, pathGameId);
        const mode = getEffectiveMode(pathGameId, gs);
        const recentQrCh =
            isPlainObject(state.lastQrChannel) &&
            state.lastQrChannel.gameId === pathGameId &&
            freshAgeMs(state.lastQrChannel.createdAt, 30000)
                ? String(state.lastQrChannel.channel || "")
                : "";
        const recentQrSauth =
            isPlainObject(state.lastQrSauth) &&
            isPlainObject(state.lastQrSauth.sauth) &&
            state.lastQrSauth.gameId === pathGameId &&
            freshAgeMs(state.lastQrSauth.createdAt, 30000)
                ? state.lastQrSauth
                : null;
        const savedQrCand = state.qrRemember ? findSavedQrUser(gs, payload.sdkuid || "") : null;
        const savedQrSauth =
            savedQrCand &&
            (!payload.login_channel ||
                payload.login_channel === "netease" ||
                payload.login_channel === savedQrCand.channel)
                ? savedQrCand
                : null;
        const activeQrSauth = recentQrSauth || savedQrSauth;
        const recentNeteaseQr = recentQrCh === "netease";
        const useSimBridge = Boolean(gameProfile.use_simulator_bridge);
        const staleSimulator = useSimBridge && payload.login_channel === "netease_simulator";
        let staleChannelFixed = false;
        if (
            (mode === "official" || mode === "ios") &&
            ((recentNeteaseQr && payload.login_channel !== "netease") || staleSimulator)
        ) {
            // Clear stale in-memory 3rd-party / simulator login_channel left over from an earlier session
            payload = Object.assign({}, payload, {
                login_channel: "netease",
                app_channel: "app_store",
                source_app_channel: "app_store",
            });
            staleChannelFixed = true;
            log("uni_sauth fix_stale_channel", "restored netease (" + pathGameId + ")");
        }
        const isScannedThirdParty =
            mode === "official" &&
            (Boolean(activeQrSauth) ||
                (payload.platform === "ios" &&
                    Boolean(payload.login_channel) &&
                    payload.login_channel !== "netease"));

        // Mode: 网易官服iOS (keep native iOS, do not rewrite to Android)
        if (mode === "ios") {
            if (recentQrSauth) {
                state.lastQrSauth = null;
                if (!saveState(state)) {
                    return jsonReply(500, {
                        code: 500,
                        error: "state_save_failed",
                        message: "登录状态保存失败，请重试",
                    });
                }
            }
            const needIosReset = Boolean(gameProfile.inject_platform_prop || useSimBridge);
            if (needIosReset) {
                if (
                    !writeSauthPlan(planKey, {
                        reqId: randomHex(16),
                        ts: Date.now(),
                        kind: "ios_reset",
                        gameId: pathGameId,
                        uid: String(payload.sdkuid || ""),
                        useSimulatorBridge: useSimBridge,
                    })
                ) {
                    return jsonReply(500, {
                        code: 500,
                        error: "sauth_plan_save_failed",
                        message: "登录状态保存失败，请重试",
                    });
                }
            }
            if (staleChannelFixed) {
                const fixedBody = JSON.stringify(payload);
                headers[signKeyName] = hmacSha256Hex(
                    gameProfile.sign_key,
                    signPrefix + fixedBody + gasSuffix,
                );
                updateContentLength(headers, fixedBody);
                return doneOnce({ headers, body: fixedBody });
            }
            if (needIosReset) {
                log("uni_sauth ios_reset_plan", pathGameId);
                return doneOnce({});
            }
            return passthrough(
                "ios_native(" +
                    pathGameId +
                    ":" +
                    payload.platform +
                    "/" +
                    payload.login_channel +
                    ")",
            );
        }

        // Mode: Official Android (pure platform ios -> ad for netease)
        if (mode === "official" && !isScannedThirdParty) {
            if (payload.platform !== "ios" || payload.login_channel !== "netease") {
                return passthrough(
                    "official_skip(" +
                        pathGameId +
                        ":" +
                        payload.platform +
                        "/" +
                        payload.login_channel +
                        ")",
                );
            }
            const rewritten = useSimBridge
                ? Object.assign({}, payload, {
                      platform: "ad",
                      app_channel: "netease",
                      source_app_channel: "netease",
                      source_platform: "ad",
                      sdk_version: "5.21.0",
                  })
                : Object.assign({}, payload, { platform: "ad" });
            if (useSimBridge) {
                delete rewritten.channel_gameid;
                if (typeof rewritten.sdk_ext_info === "string" && rewritten.sdk_ext_info) {
                    try {
                        const ext = safeJsonParse(rewritten.sdk_ext_info);
                        if (isPlainObject(ext)) {
                            ext.app_channel = "netease";
                            ext.cp = "a";
                            ext.cv = "5.21.0";
                            rewritten.sdk_ext_info = JSON.stringify(ext);
                        }
                    } catch (_) {}
                }
            }
            const rewrittenBody = JSON.stringify(rewritten);
            const newSign = hmacSha256Hex(
                gameProfile.sign_key,
                signPrefix + rewrittenBody + gasSuffix,
            );
            headers[signKeyName] = newSign;
            updateContentLength(headers, rewrittenBody);

            const seed = Object.assign({}, rewritten);
            delete seed.hostid;
            delete seed.sdklog;
            if (
                !writeSauthPlan(planKey, {
                    reqId: randomHex(16),
                    ts: Date.now(),
                    kind: "official",
                    gameId: pathGameId,
                    uid: String(payload.sdkuid || ""),
                    sessionToken: String(rewritten.sessionid || ""),
                    seedObj: seed,
                    seedJson: JSON.stringify(seed),
                    injectPlatformProp: Boolean(gameProfile.inject_platform_prop),
                    useSimulatorBridge: useSimBridge,
                })
            ) {
                return jsonReply(500, {
                    code: 500,
                    error: "sauth_plan_save_failed",
                    message: "登录状态保存失败，请重试",
                });
            }
            return doneOnce({ headers, body: rewrittenBody });
        }

        // Channel Modes (either panel-managed channel, OR normal QR scan of a 3rd-party Android channel in official mode)
        let session: JsonObject | null = null;
        let didPreRefresh = false;
        let preRefreshRejected = false;
        if (mode === "official" && isScannedThirdParty) {
            const sq = activeQrSauth
                ? (Object.assign({}, activeQrSauth.sauth) as JsonObject)
                : null;
            const ch = String(
                (activeQrSauth && activeQrSauth.channel) ||
                    (sq && sq.login_channel) ||
                    payload.login_channel ||
                    "",
            );
            if (recentQrSauth) {
                state.lastQrSauth = null;
                if (!saveState(state)) {
                    return jsonReply(500, {
                        code: 500,
                        error: "state_save_failed",
                        message: "登录状态保存失败，请重试",
                    });
                }
            } else if (savedQrSauth && sq && savedQrSauth.refreshToken) {
                const nowSec = Math.floor(Date.now() / 1000);
                const tokExp = parseJwtExp(sq.access_token);
                const refExp = parseJwtExp(savedQrSauth.refreshToken);
                if ((!refExp || nowSec < refExp - 60) && (!tokExp || nowSec >= tokExp - 43200)) {
                    try {
                        const refRes = await refreshNeteaseQrAccessToken(
                            gameProfile,
                            req.url,
                            pathGameId,
                            savedQrSauth.refreshToken,
                        );
                        if (refRes.ok && refRes.token) {
                            sq.access_token = refRes.token;
                            savedQrSauth.sauth = Object.assign({}, savedQrSauth.sauth, {
                                access_token: refRes.token,
                            });
                            savedQrSauth.refreshedAt = Date.now();
                            savedQrSauth.updatedAt = Date.now();
                            if (isPlainObject(gs.savedQrUsers)) {
                                gs.savedQrUsers[String(savedQrSauth.uid)] = savedQrSauth;
                            }
                            didPreRefresh = true;
                            saveState(state);
                        } else if (refRes.rejected) {
                            preRefreshRejected = true;
                        }
                    } catch (err) {
                        log("mpay oauth2_refresh_err", formatErr(err));
                    }
                }
            }
            const extraReq: Record<string, unknown> = {};
            const extraSeed: Record<string, unknown> = {};
            const skipSauthKeys = {
                gameid: 1,
                platform: 1,
                login_channel: 1,
                app_channel: 1,
                source_app_channel: 1,
                source_platform: 1,
                sdkuid: 1,
                sessionid: 1,
                sdk_version: 1,
                udid: 1,
                sdk_udid: 1,
                deviceid: 1,
                ip: 1,
                hostid: 1,
                sdklog: 1,
                client_login_sn: 1,
                aim_info: 1,
                sdk_ext_info: 1,
                channel_gameid: 1,
                username: 1,
            };
            if (sq) {
                for (const ek of Object.keys(sq)) {
                    if ((skipSauthKeys as Record<string, unknown>)[ek]) continue;
                    if (sq[ek] !== undefined && sq[ek] !== null) {
                        extraReq[ek] = sq[ek];
                        if (ek !== "is_unisdk_guest") extraSeed[ek] = sq[ek];
                    }
                }
            }
            const chCfg = getChannelCfg(pathGameId, ch);
            const uid = String((sq && sq.sdkuid) || payload.sdkuid || "");
            let sess = String((sq && sq.sessionid) || payload.sessionid || "");
            const ver = String(
                (sq && sq.sdk_version) || (chCfg && chCfg.sdk_version) || payload.sdk_version || "",
            );
            let diag = sq ? "qr_sauth_json" : "qr_scan_passthrough_ad";
            // 启发式解包（极保守）：无 SAUTH_JSON 时，仅当渠道是本游戏已
            // 配置的第三方渠道、sessionid 是规范 base64（往返编码一致）
            // 且解出内容带明确 token 结构标记时才改写；普通合法 session
            // （哪怕恰好长得像 base64）原样保留，绝不解坏。
            if (
                !sq &&
                sess &&
                sess.length >= 16 &&
                getChannelCfg(pathGameId, ch) &&
                sess.length % 4 === 0 &&
                BASE64_RE.test(sess)
            ) {
                try {
                    const dec = base64DecodeUtf8(sess);
                    const explicit =
                        /^\{.*"(?:access_token|sessionid|session|token|openid)"\s*:/.test(dec) ||
                        /^(?:access_token|sessionid|session|token|openid)=/.test(dec);
                    if (explicit && base64EncodeUtf8(dec) === sess) {
                        sess = dec;
                        diag = "qr_scan_b64_unwrapped";
                    }
                } catch (_) {}
            }
            const loginCh = String((sq && sq.login_channel) || ch);
            const appCh = String((sq && sq.app_channel) || loginCh);
            session = {
                channel: loginCh,
                loginChannel: loginCh,
                appChannel: appCh,
                sdkVersion: ver,
                uid,
                session: sess,
                escapeSlash:
                    ((channelTraits(loginCh) && channelTraits(loginCh)!.sauthOptions) || {})
                        .escapeSlash !== false,
                strictUrlEncodeValues: Boolean(
                    ((channelTraits(loginCh) && channelTraits(loginCh)!.sauthOptions) || {})
                        .strictUrlEncodeValues,
                ),
                extraReq,
                extraSeed,
                diag:
                    diag +
                    "(origSLen=" +
                    String(payload.sessionid || "").length +
                    ",useSLen=" +
                    sess.length +
                    ",ver=" +
                    ver +
                    ",appCh=" +
                    appCh +
                    ")",
            };
        } else {
            try {
                session = await prepareChannelSession(state, pathGameId, mode, false);
                if (session && session.busy) {
                    return jsonReply(409, {
                        code: 409,
                        error: "channel_prepare_busy",
                        channel: mode,
                        message: "渠道登录正在进行中，请稍候重试",
                    });
                }
                if (session && session.saveFailed) {
                    return jsonReply(502, {
                        code: 502,
                        error: "channel_save_failed",
                        channel: mode,
                        message: "渠道凭证保存失败，已阻止登录，请重试",
                    });
                }
            } catch (err) {
                notify(gameProfile.name + " 渠道取票异常", mode, formatErr(err));
                // 明确报错，绝不静默 passthrough 原 iOS 载荷登错账号
                return jsonReply(502, {
                    code: 502,
                    error: "channel_prepare_failed",
                    channel: mode,
                    message: "渠道取票失败，已阻止登录以免登错账号，请重试或重新登录渠道账号",
                });
            }
        }

        if (!session) {
            notify(
                gameProfile.name + " 未登录渠道账号",
                mode,
                "请先在 Safari 打开 " + PANEL_BASE + " 登录",
            );
            return jsonReply(403, {
                code: 403,
                error: "channel_not_logged_in",
                channel: mode,
                message: "渠道账号未登录或凭证已过期，已阻止登录以免登错账号，请先在面板登录",
            });
        }

        const loginCh = session.loginChannel || session.channel;
        const appCh = session.appChannel || session.channel;
        const rewritten = Object.assign(
            {},
            payload,
            {
                gameid: pathGameId,
                platform: "ad",
                login_channel: loginCh,
                app_channel: appCh,
                source_app_channel: appCh,
                source_platform: "ad",
                sdkuid: session.uid,
                sessionid: session.session,
                sdk_version: session.sdkVersion,
            },
            session.extraReq || {},
        );
        delete rewritten.channel_gameid;

        if (typeof rewritten.sdk_ext_info === "string" && rewritten.sdk_ext_info) {
            try {
                const ext = safeJsonParse(rewritten.sdk_ext_info);
                if (isPlainObject(ext)) {
                    ext.app_channel = appCh;
                    ext.cp = "a";
                    rewritten.sdk_ext_info = JSON.stringify(ext);
                }
            } catch (_) {
                delete rewritten.sdk_ext_info;
            }
        }

        const rawJson = JSON.stringify(rewritten);
        const rewrittenBody = session.escapeSlash ? rawJson.replace(/\//g, "\\/") : rawJson;
        headers[signKeyName] = hmacSha256Hex(
            gameProfile.sign_key,
            signPrefix + rewrittenBody + gasSuffix,
        );
        updateContentLength(headers, rewrittenBody);

        const seedObj = Object.assign(
            {},
            rewritten,
            {
                sdk_udid: String(rewritten.udid || ""),
            },
            session.extraSeed || {},
        );
        delete seedObj.hostid;
        delete seedObj.sdklog;

        const usedSavedQrUid = !recentQrSauth && savedQrSauth ? String(savedQrSauth.uid || "") : "";
        const channelPlan = {
            reqId: randomHex(16),
            ts: Date.now(),
            kind: "channel",
            gameId: pathGameId,
            gameName: gameProfile.name,
            channel: session.channel,
            loginCh,
            appCh,
            uid: session.uid,
            sessionToken: session.session,
            strictUrlEncodeValues: Boolean(session.strictUrlEncodeValues),
            injectPlatformProp: Boolean(gameProfile.inject_platform_prop),
            useSimulatorBridge: useSimBridge,
            diag: session.diag,
            savedQrUid: usedSavedQrUid,
            qrRefreshUid:
                state.qrRemember && activeQrSauth && activeQrSauth.uid
                    ? String(activeQrSauth.uid)
                    : "",
            savedQrReplay: usedSavedQrUid
                ? {
                      url: req.url,
                      signPrefix,
                      signKeyName,
                      hasGas: Boolean(gasSuffix),
                      escapeSlash: Boolean(session.escapeSlash),
                      didPreRefresh,
                      preRefreshRejected,
                      commonSdk: getHeader(headers, "X-Common-SDK") || "",
                      userAgent: getHeader(headers, "User-Agent") || "",
                      rewritten,
                  }
                : null,
            seedObj,
        };
        // plan 槽容量有限：带 replay 写不下时降级无 replay（401 恢复
        // 不可用），不因缓存续期附加数据堵死本次登录。
        if (
            !writeSauthPlan(planKey, channelPlan) &&
            !(
                channelPlan.savedQrReplay &&
                writeSauthPlan(planKey, Object.assign({}, channelPlan, { savedQrReplay: null }))
            )
        ) {
            return jsonReply(500, {
                code: 500,
                error: "sauth_plan_save_failed",
                message: "渠道登录状态保存失败，已阻止登录，请重试",
            });
        }

        return doneOnce({ headers, body: rewrittenBody });
    }
    Object.assign(ctx, { handleUniSauthRequest });
}
