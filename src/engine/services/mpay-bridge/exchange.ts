import type { JsonObject, ServiceCtx } from "../types";
export function installMpayExchange(ctx: ServiceCtx) {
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
        buildBridgeUserResp,
        getEffectiveMode,
        getUrlQueryParam,
        mpayInvalidBodyReply,
        shortMpayGameId,
    } = ctx;
    function bridgePendings(state: unknown) {
        const stateView = (state || {}) as Record<string, unknown>;
        const map = isPlainObject(stateView.pendingBridgeQrByGame)
            ? (stateView.pendingBridgeQrByGame as Record<string, unknown>)
            : {};
        return Object.keys(map)
            .map((g) => map[g])
            .filter(isPlainObject) as JsonObject[];
    }
    function findBridgePendingByUuid(state: unknown, uuid: unknown) {
        if (!uuid) return null;
        return bridgePendings(state).find((p) => p.uuid === uuid) || null;
    }
    function bridgeExchangeKey(uuid: unknown) {
        return BRIDGE_EXCHANGE_KEY + "_" + sha256Hex(String(uuid)).slice(0, 16);
    }

    // code 必须精确等于 BRIDGE_CODE_PREFIX + 当前 arm 的 uuid（完整字符串，
    // 后随字符不得是标识符字符，避免前缀拼接伪造）；仅出现前缀不算。
    function hasExactBridgeCode(url: string, bodyStr: unknown, uuid: unknown) {
        if (!uuid) return false;
        const needle = BRIDGE_CODE_PREFIX + uuid;
        for (const hay of [String(url || ""), String(bodyStr || "")]) {
            let idx = hay.indexOf(needle);
            while (idx !== -1) {
                const after = hay.charAt(idx + needle.length);
                if (!/[A-Za-z0-9_-]/.test(after)) return true;
                idx = hay.indexOf(needle, idx + 1);
            }
        }
        return false;
    }

    function handleMpayExchangeTokenRequest() {
        // 仅当 code 精确等于当前 arm 的 uuid 时记录，响应阶段再校验确认快照；
        // 子串命中不再算数（防 plain code 重放/伪造）。
        const url = String(req.url || "");
        const bodyStr = typeof req.body === "string" ? req.body : "";
        const state = loadState();
        const pb = bridgePendings(state).find(
            (p) => p.uuid && hasExactBridgeCode(url, bodyStr, p.uuid),
        );
        if (pb && freshAgeMs(pb.createdAt, 120000)) {
            writeTransientSlot(bridgeExchangeKey(pb!.uuid), {
                ts: Date.now(),
                uuid: pb!.uuid,
                gameId: pb.gameId,
                mode: pb!.mode,
                accountId: pb!.accountId || "",
            });
        }
        return doneOnce({});
    }

    function handleMpayExchangeTokenResponse() {
        if (resp.bodyDecodeOk === false) return mpayInvalidBodyReply();
        const url = String(req.url || "");
        const bodyStr = typeof req.body === "string" ? req.body : "";
        const bodyQ = bodyStr ? parseQuery(bodyStr) : {};
        const reqGameId = shortMpayGameId(
            getUrlQueryParam(url, "jf_game_id") ||
                getUrlQueryParam(url, "game_id") ||
                bodyQ.jf_game_id ||
                bodyQ.game_id ||
                "",
        );
        const statusCode = getResponseStatus(resp);
        const rawBody = typeof resp.body === "string" ? resp.body : "";
        const respHdrs = (resp && resp.headers) || {};

        const state = loadState();
        let slot: JsonObject | null = null;
        let pb =
            bridgePendings(state).find((p) => p.uuid && hasExactBridgeCode(url, bodyStr, p.uuid)) ||
            null;
        if (!pb) {
            for (const cand of bridgePendings(state)) {
                // 先 peek 后 consume：只消费命中的槽。逐个 consume
                // 会把其它游戏在途 exchange 的槽一并删掉，令其
                // 响应阶段无据注入；未命中/过期槽留待 TTL 与 aux
                // 索引回收，不顺手删。
                const rawExchSlot = readTransientSlot(bridgeExchangeKey(cand.uuid));
                if (!rawExchSlot) continue;
                try {
                    const ex = safeJsonParse(rawExchSlot);
                    if (
                        isPlainObject(ex) &&
                        ex.uuid === cand.uuid &&
                        freshAgeMs(ex.ts, BRIDGE_EXCHANGE_TTL_MS)
                    ) {
                        consumeTransientSlot(bridgeExchangeKey(cand.uuid));
                        slot = ex;
                        pb = cand;
                        break;
                    }
                } catch (_) {}
            }
        } else {
            consumeTransientSlot(bridgeExchangeKey(pb!.uuid));
        }
        const pbGameId = pb ? String(pb.gameId || "") : "";
        // 注入条件：code 精确绑定 arm 的 uuid + 已扫码确认（60 秒内）+ 游戏一致 +
        // 确认快照的渠道账号凭据仍存在。arm 后切换渠道只会注入确认的那个，不注入新选择。
        const pbGs = pbGameId && getGame(pbGameId) ? getGameState(state, pbGameId) : null;
        const bridgeOk =
            Boolean(pb) &&
            Boolean(pbGs) &&
            // 请求阶段 slot 仅在 code 精确匹配时写入，可替代响应阶段缺失的请求体
            (hasExactBridgeCode(url, bodyStr, pb!.uuid) || (slot && slot.uuid === pb!.uuid)) &&
            Number(pb!.confirmedAt || 0) > 0 &&
            freshAgeMs(pb!.confirmedAt, 60000) &&
            (!reqGameId || reqGameId === pbGameId) &&
            isValidChannelId(pb!.mode) &&
            Boolean(findChannelCredById(pbGs, pb!.mode, pb!.accountId));
        const bridgeGameId = pbGameId;

        if (bridgeOk) {
            const gs = pbGs;
            delete state.pendingBridgeQrByGame[bridgeGameId]; // 一次性消费，防重放
            if (!isPlainObject(state.lastBridgeSessionByGame)) state.lastBridgeSessionByGame = {};
            state.lastBridgeSessionByGame[bridgeGameId] = {
                gameId: bridgeGameId,
                mode: pb!.mode,
                accountId: pb!.accountId || "",
                expiresAt: Date.now() + 10 * 60 * 1000,
            };
            if (!saveState(state)) {
                return doneOnce({
                    status: 500,
                    headers: {
                        "Content-Type": "application/json; charset=utf-8",
                        "Cache-Control": "no-store",
                    },
                    body: JSON.stringify({ code: 500, error: "bridge_session_save_failed" }),
                });
            }
            const resp = buildBridgeUserResp(state, bridgeGameId, pb!.mode, pb!.accountId);
            const outBody = JSON.stringify(resp);
            const outHeaders = Object.assign({}, respHdrs);
            for (const k of Object.keys(outHeaders)) {
                const lk = k.toLowerCase();
                if (HOP_HEADER_RE.test(k) || lk === "x-uni-encryption") delete outHeaders[k];
            }
            outHeaders["Content-Type"] = "application/json; charset=utf-8";
            outHeaders["Cache-Control"] = "no-store";
            const origEnc = getHeader(respHdrs, "x-uni-encryption") || "none";
            log(
                "mpay exchange_token",
                "autoBridge=virtual_user_resp game=" +
                    bridgeGameId +
                    " mode=" +
                    pb!.mode +
                    " via=confirmed" +
                    " origHttp=" +
                    statusCode +
                    " origEnc=" +
                    origEnc,
            );
            return doneOnce({
                status: 200,
                headers: outHeaders,
                body: outBody,
            });
        }

        let diag = "passthrough http=" + statusCode + (reqGameId ? " game=" + reqGameId : "");
        let modifiedBody: string | null = null;
        if (statusCode === 200 && rawBody) {
            try {
                const obj = safeJsonParse(rawBody) as JsonObject;
                const u = isPlainObject(obj && obj.user) ? (obj.user as JsonObject) : null;
                const ch = u ? String(u.login_channel || "") : "";
                const reqGs =
                    reqGameId && getGame(reqGameId) ? getGameState(state, reqGameId) : null;
                const allowQrCapture =
                    Boolean(state.qrRemember) ||
                    (Boolean(reqGs) && getEffectiveMode(reqGameId, reqGs) !== "ios");
                let qrDisplayLabel = "";
                if (ch && reqGameId && getGame(reqGameId)) {
                    // 只记录能确定游戏的扫码捕获；游戏不明不写空 gameId，
                    // 免得被任意游戏的 uni_sauth 误匹配串话。
                    diag += " ch=" + ch;
                    state.lastQrChannel = { gameId: reqGameId, channel: ch, createdAt: Date.now() };
                    if (ch === "netease") state.lastQrSauth = null;
                    saveState(state);
                }
                if (ch && ch !== "netease" && allowQrCapture) {
                    const pcExt = isPlainObject(u!.pc_ext_info) ? u!.pc_ext_info : {};
                    const topExt = isPlainObject(obj.ext_info) ? obj.ext_info : {};
                    let rawExtra: unknown =
                        pcExt.extra_unisdk_data || topExt.extra_unisdk_data || "";
                    if (typeof rawExtra === "string" && rawExtra) {
                        try {
                            rawExtra = safeJsonParse(rawExtra);
                        } catch (_) {}
                    }
                    let sauthObj: JsonObject | null = null;
                    let fmt = "none";
                    if (
                        isPlainObject(rawExtra) &&
                        rawExtra.SAUTH_JSON !== undefined &&
                        rawExtra.SAUTH_JSON !== null
                    ) {
                        const dec = decodeSauthJsonFlexible(rawExtra.SAUTH_JSON);
                        sauthObj = dec.obj;
                        fmt = dec.fmt;
                    }
                    if (sauthObj) {
                        const effGid =
                            (reqGameId && getGame(reqGameId) ? reqGameId : "") ||
                            shortMpayGameId(
                                sauthObj.gameid ||
                                    topExt.src_jf_game_id ||
                                    topExt.from_game_id ||
                                    topExt.src_game_id ||
                                    "",
                            );
                        if (effGid && getGame(effGid)) {
                            const targetGs = getGameState(state, effGid);
                            const savedUid = String(sauthObj.sdkuid || u!.id || "");
                            const chNameMap = buildChannelDisplayNames({
                                harmony: "鸿蒙",
                                xiaomi_app: "小米",
                                "233leyuan": "233乐园",
                                "360_assistant": "360",
                                flyme: "魅族",
                                lenovo_open: "联想",
                                baidu: "百度",
                                coolpad_sdk: "酷派",
                                gionee: "金立",
                                nubia: "努比亚",
                                nubia_2: "努比亚",
                                blackshark_sdk: "黑鲨",
                                douyin: "抖音",
                                toutiao_sdk: "头条",
                                sogou: "搜狗",
                                guopan: "果盘",
                                appchina: "应用汇",
                                dangle: "当乐",
                                "52tt": "TT语音",
                            });
                            const uidTail =
                                savedUid.length >= 4 ? "(" + savedUid.slice(-4) + ")" : "";
                            qrDisplayLabel = (chNameMap[ch] || ch) + "扫码" + uidTail;
                            const qrExt = isPlainObject(obj.ext_info)
                                ? Object.assign({}, obj.ext_info, { is_remember: true })
                                : { is_remember: true };
                            const qrUser = Object.assign(
                                {
                                    login_type: 17,
                                    account: ch + "_" + savedUid,
                                    client_username: qrDisplayLabel,
                                    display_username: qrDisplayLabel,
                                    nickname: qrDisplayLabel,
                                    avatar: "",
                                    bind_user_id: "",
                                    need_aas: 0,
                                    need_mask: 0,
                                    realname_status: 2,
                                    realname_verify_status: 2,
                                    verify_status: 0,
                                    mobile_bind_status: 0,
                                    related_login_status: 0,
                                    detect_is_new_user: false,
                                    is_new: false,
                                },
                                u,
                            );
                            if (!qrUser.login_type) qrUser.login_type = 17;
                            const rec: JsonObject = {
                                gameId: effGid,
                                channel: ch,
                                uid: savedUid,
                                sauth: sauthObj,
                                qrUser,
                                qrExtInfo: qrExt,
                                createdAt: Date.now(),
                                updatedAt: Date.now(),
                            };
                            // 保留此前已同步的长效凭证（同 uid 重扫不丢 refreshToken）
                            const prevRec = savedUid
                                ? ctx.findSavedQrUser(targetGs, savedUid)
                                : null;
                            if (prevRec && prevRec.refreshToken) {
                                rec.refreshToken = prevRec.refreshToken;
                                rec.refreshUpdatedAt = prevRec.refreshUpdatedAt;
                            }
                            state.lastQrSauth = rec;
                            if (state.qrRemember && savedUid && !isDangerousKey(savedUid)) {
                                if (!isPlainObject(targetGs.savedQrUsers))
                                    targetGs.savedQrUsers = {};
                                const savedUsers = targetGs.savedQrUsers as Record<
                                    string,
                                    JsonObject
                                >;
                                savedUsers[savedUid] = rec;
                                const uids = Object.keys(savedUsers);
                                if (uids.length > 10) {
                                    uids.sort(
                                        (a, b) =>
                                            Number(
                                                (savedUsers[a] && savedUsers[a].createdAt) || 0,
                                            ) -
                                            Number((savedUsers[b] && savedUsers[b].createdAt) || 0),
                                    );
                                    while (uids.length > 10)
                                        delete savedUsers[String(uids.shift())];
                                }
                                targetGs.savedQrSauth = rec;
                            }
                        } else {
                            state.lastQrSauth = {
                                gameId: reqGameId,
                                channel: ch,
                                sauth: sauthObj,
                                createdAt: Date.now(),
                            };
                        }
                        saveState(state);
                        diag +=
                            " capturedSauth(" +
                            fmt +
                            ",ver=" +
                            String(sauthObj.sdk_version || "") +
                            ",sLen=" +
                            String(sauthObj.sessionid || "").length +
                            ")";
                    } else {
                        const extraKeys = isPlainObject(rawExtra)
                            ? Object.keys(rawExtra).join(",")
                            : typeof rawExtra;
                        diag += " noSauth(fmt=" + fmt + ",extKeys=" + extraKeys + ")";
                    }
                }
                if (u && state.qrRemember) {
                    if (!isPlainObject(obj.ext_info)) obj.ext_info = {};
                    (obj.ext_info as JsonObject).is_remember = true;
                    if (isPlainObject(u.pc_ext_info)) {
                        u.pc_ext_info.is_remember = true;
                    }
                    if (ch && ch !== "netease") {
                        if (!u.login_type) u.login_type = 17;
                        if (qrDisplayLabel) {
                            if (!u.display_username) u.display_username = qrDisplayLabel;
                            if (!u.client_username) u.client_username = qrDisplayLabel;
                            if (!u.nickname) u.nickname = qrDisplayLabel;
                        }
                    }
                    modifiedBody = JSON.stringify(obj);
                    diag += " qrRem=1";
                }
            } catch (e) {
                diag +=
                    " parseErr=" +
                    String(
                        e && typeof e === "object" && "message" in e && e.message ? e.message : e,
                    );
            }
        }
        log("mpay exchange_token", diag);
        if (modifiedBody !== null) return doneOnce({ body: modifiedBody });
        return doneOnce({});
    }
    Object.assign(ctx, {
        bridgeExchangeKey,
        bridgePendings,
        findBridgePendingByUuid,
        handleMpayExchangeTokenRequest,
        handleMpayExchangeTokenResponse,
        hasExactBridgeCode,
    });
}
