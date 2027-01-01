import type { JsonObject, ServiceCtx } from "../types";
export function installMpayQr(ctx: ServiceCtx) {
    const {
        BRIDGE_CODE_PREFIX,
        BRIDGE_EXCHANGE_KEY,
        BRIDGE_EXCHANGE_TTL_MS,
        BRIDGE_TOKEN,
        BRIDGE_UID,
        HOP_HEADER_RE,
        MODES,
        MPAY_QR_CV,
        base64DecodeUtf8,
        base64EncodeUtf8,
        buildChannelDisplayNames,
        buildChannelModeAliases,
        channelTraits,
        consumeTransientSlot,
        decodeSauthJsonFlexible,
        doneOnce,
        fetchDirect,
        findChannelCredById,
        freshAgeMs,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        hmacSha256Hex,
        isDangerousKey,
        isPlainObject,
        isValidChannelId,
        jsonReply,
        loadState,
        log,
        makeEmptyGameState,
        parseCookieString,
        parseQuery,
        quoteStrict,
        randomHex,
        readTransientSlot,
        req,
        resolveGameId,
        resp,
        safeJsonParse,
        saveState,
        sha256Hex,
        writeTransientSlot,
    } = ctx;
    const {
        getEffectiveMode,
        getUrlQueryParam,
        isQrBridgeReady,
        replaceUrlQueryParam,
        shortMpayGameId,
    } = ctx;
    function handleMpayLoginMethodsResponse(rawGameId: unknown) {
        const sid = shortMpayGameId(rawGameId);
        const game = getGame(sid);
        const state = loadState();
        const bridgeActive = Boolean(game) && isQrBridgeReady(state, sid);
        const statusCode = getResponseStatus(resp);
        const rawBody = typeof resp.body === "string" ? resp.body : "";
        let diag = "http=" + statusCode + " game=" + (sid || "?");
        if (statusCode === 200 && rawBody) {
            try {
                const data = safeJsonParse(rawBody);
                if (isPlainObject(data)) {
                    const entry = {
                        login_url: "",
                        name: bridgeActive ? "渠道服秒登(扫码)" : "扫码登录",
                        icon_url: "",
                        text_color: "",
                        hot: true,
                        type: 17,
                        icon_url_large: "",
                    };
                    if (
                        !Array.isArray(data.entrance) ||
                        data.entrance.length === 0 ||
                        !Array.isArray(data.entrance[0])
                    ) {
                        data.entrance = [[entry]];
                    } else {
                        const group = data.entrance[0].filter(
                            (item) => !(isPlainObject(item) && Number(item.type) === 17),
                        );
                        if (bridgeActive) group.unshift(entry);
                        else group.push(entry);
                        data.entrance[0] = group;
                    }
                    if (!(game && game.disable_select_platform)) {
                        data.select_platform = true;
                        data.qrcode_select_platform = true;
                        if (isPlainObject(data.config)) {
                            for (const k of Object.keys(data.config)) {
                                if (isPlainObject(data.config[k]))
                                    data.config[k].select_platforms = [1, 2, 8];
                            }
                        }
                    }
                    diag += " bridge=" + bridgeActive;
                    log("mpay login_methods", diag);
                    return doneOnce({ body: JSON.stringify(data) });
                }
            } catch (e) {
                diag +=
                    " err=" +
                    String(
                        e && typeof e === "object" && "message" in e && e.message ? e.message : e,
                    );
            }
        }
        log("mpay login_methods", diag);
        return doneOnce({});
    }

    function handleMpayConfigResponse(rawGameId: unknown) {
        const sid = shortMpayGameId(rawGameId);
        const qrRemember = Boolean(loadState().qrRemember);
        const statusCode = getResponseStatus(resp);
        const rawBody = typeof resp.body === "string" ? resp.body : "";
        let diag = "http=" + statusCode + " game=" + (sid || "?");
        if (statusCode === 200 && rawBody) {
            try {
                const data = safeJsonParse(rawBody);
                const cfg =
                    data &&
                    (data as JsonObject).game &&
                    ((data as JsonObject).game as JsonObject).config;
                if (isPlainObject(cfg)) {
                    cfg.qrcode_login_allow_third_party_channel = true;
                    if (qrRemember) cfg.web_token_persist = true;
                    const modules = cfg.modules;
                    if (isPlainObject(modules)) {
                        if (isPlainObject(modules.login)) {
                            modules.login.select_platform = true;
                            modules.login.qrcode_select_platform = true;
                        }
                        const qr = isPlainObject(modules["login.qrcode"])
                            ? modules["login.qrcode"]
                            : isPlainObject(modules.login) && isPlainObject(modules.login.qrcode)
                              ? modules.login.qrcode
                              : null;
                        if (qr) {
                            qr.enabled = true;
                            qr.allow_mobile = 1;
                            qr.allow_third_party_channel = true;
                            qr.allow_scan_mobile_qrcode = true;
                            qr.only_allow_ios_scan = false;
                            if (qrRemember) {
                                qr.web_token_persist = 1;
                                qr.web_token_persist_3party = 1;
                            }
                        }
                    }
                    diag += " patched=ok" + (qrRemember ? " qrRem=1" : "");
                    log("mpay config", diag);
                    return doneOnce({ body: JSON.stringify(data) });
                }
            } catch (e) {
                diag +=
                    " err=" +
                    String(
                        e && typeof e === "object" && "message" in e && e.message ? e.message : e,
                    );
            }
        }
        log("mpay config", diag);
        return doneOnce({});
    }

    function handleMpayCreateLoginRequest() {
        const url = String(req.url || "");
        const rawGameId = getUrlQueryParam(url, "jf_game_id") || getUrlQueryParam(url, "game_id");
        const sid = shortMpayGameId(rawGameId);
        const game = getGame(sid);
        const overrides =
            game && isPlainObject(game.qr_code_params) ? game.qr_code_params : { cv: MPAY_QR_CV };
        let newUrl = url;
        for (const k of Object.keys(overrides)) {
            newUrl = replaceUrlQueryParam(newUrl, k, overrides[k]);
        }
        if (newUrl !== url) {
            return doneOnce({ url: newUrl });
        }
        return doneOnce({});
    }

    function mpayInvalidBodyReply() {
        return doneOnce({
            status: 400,
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-store",
            },
            body: JSON.stringify({ code: 400, error: "invalid_body_encoding" }),
        });
    }
    function handleMpayCreateLoginResponse() {
        if (resp.bodyDecodeOk === false) return mpayInvalidBodyReply();
        const url = String(req.url || "");
        const rawGameId = getUrlQueryParam(url, "jf_game_id") || getUrlQueryParam(url, "game_id");
        const sid = shortMpayGameId(rawGameId);
        const statusCode = getResponseStatus(resp);
        const rawBody = typeof resp.body === "string" ? resp.body : "";
        let diag = "http=" + statusCode + " game=" + (sid || "?") + " cv=" + MPAY_QR_CV;

        const state = loadState();
        if (statusCode === 200 && rawBody) {
            try {
                const obj = safeJsonParse(rawBody);
                if (isPlainObject(obj) && typeof obj.uuid === "string" && obj.uuid) {
                    if (getGame(sid) && isQrBridgeReady(state, sid)) {
                        const gs = getGameState(state, sid);
                        const effMode = getEffectiveMode(sid, gs);
                        if (!isPlainObject(state.pendingBridgeQrByGame))
                            state.pendingBridgeQrByGame = {};
                        state.pendingBridgeQrByGame[sid] = {
                            uuid: obj.uuid,
                            gameId: sid,
                            mode: effMode,
                            accountId: getChannelBucket(gs, effMode).activeId,
                            createdAt: Date.now(),
                        };
                        if (!saveState(state)) {
                            // arm 未落盘就不改写响应假确认自动注入，
                            // 原样透传普通扫码流程。
                            log("mpay create_login", diag + " autoBridge=save_failed");
                            return doneOnce({});
                        }
                        obj.query_interval = 1;
                        obj.scanner_guide_text =
                            "正在自动注入安卓渠道服 (" + effMode + ")，无需扫码...";
                        diag += " autoBridge=armed(" + sid + ":" + effMode + ")";
                        log("mpay create_login", diag);
                        return doneOnce({ body: JSON.stringify(obj) });
                    } else if (
                        isPlainObject(state.pendingBridgeQrByGame) &&
                        state.pendingBridgeQrByGame[sid]
                    ) {
                        delete state.pendingBridgeQrByGame[sid]; // 只清本游戏，不影响其他游戏
                        if (!saveState(state)) {
                            log("mpay create_login", diag + " clear_pending_save_failed");
                        }
                    }
                }
            } catch (_) {}
        }
        log("mpay create_login", diag);
        return doneOnce({});
    }

    function handleMpayQrQueryResponse() {
        if (resp.bodyDecodeOk === false) return mpayInvalidBodyReply();
        const url = String(req.url || "");
        const uuid = getUrlQueryParam(url, "uuid");
        const state = loadState();
        const pb = ctx.findBridgePendingByUuid(state, uuid);
        const pbGameId = isPlainObject(pb) ? String(pb.gameId || "") : "";
        const pbGs = pbGameId && getGame(pbGameId) ? getGameState(state, pbGameId) : null;
        const isArmed =
            Boolean(uuid) &&
            isPlainObject(pb) &&
            pb.uuid === uuid &&
            Boolean(pbGs) &&
            freshAgeMs(pb.createdAt, 120000) &&
            // arm 后切换渠道/账号则不再注入（只能注入 arm 时确认的那个）
            getEffectiveMode(pbGameId, pbGs) === pb.mode &&
            getChannelBucket(pbGs, pb.mode).activeId === String(pb.accountId || "") &&
            Boolean(findChannelCredById(pbGs, pb.mode, pb.accountId));

        const statusCode = getResponseStatus(resp);
        const rawBody = typeof resp.body === "string" ? resp.body : "";
        if (!isArmed || statusCode !== 200 || !rawBody) {
            return doneOnce({});
        }

        try {
            const obj = safeJsonParse(rawBody);
            if (isPlainObject(obj)) {
                const origKeys = Object.keys(obj).join(",");
                delete obj.code;
                delete obj.reason;
                const qrObj = isPlainObject(obj.qrcode) ? obj.qrcode : {};
                qrObj.status = 2;
                qrObj.uuid = uuid;
                qrObj.valid = 1;
                obj.qrcode = qrObj;
                obj.login_info = {
                    login_channel: "netease",
                    code: BRIDGE_CODE_PREFIX + uuid,
                };
                // confirmedAt 不必每次落盘：query 约每秒轮询一次，
                // 旧实现每次都全量 saveState（加密+备份整表写）。
                // 已确认且距上次落盘不足 10 秒时直接回已确认响应
                // 不落盘；超过 10 秒还没 exchange 才刷新一次。跳写
                // 阈值须远小于 exchange 的 60 秒确认窗口：轮询停
                // 在最后一次 query 后，confirmedAt 至多陈旧 10 秒，
                // 给 exchange 留足 50 秒，不会因跳写过期被拒。
                if (!freshAgeMs(pb.confirmedAt, 10000)) {
                    state.pendingBridgeQrByGame[pbGameId] = Object.assign({}, pb, {
                        confirmedAt: Date.now(),
                    });
                    if (!saveState(state)) {
                        // 确认快照未落盘就不把 query 改写成已确认，
                        // 否则 exchange 阶段无据注入/假确认。
                        log("mpay qr_query", "autoBridge=confirm_save_failed game=" + pbGameId);
                        return doneOnce({});
                    }
                }
                log(
                    "mpay qr_query",
                    "autoBridge=confirmed game=" + pbGameId + " origKeys=" + origKeys,
                );
                return doneOnce({ body: JSON.stringify(obj) });
            }
        } catch (e) {
            log(
                "mpay qr_query err",
                String(e && typeof e === "object" && "message" in e && e.message ? e.message : e),
            );
        }
        return doneOnce({});
    }
    Object.assign(ctx, {
        handleMpayConfigResponse,
        handleMpayCreateLoginRequest,
        handleMpayCreateLoginResponse,
        handleMpayLoginMethodsResponse,
        handleMpayQrQueryResponse,
        mpayInvalidBodyReply,
    });
}
