import { logWarn } from "../../core/runtime";
import type { JsonObject, ServiceCtx } from "../types";
export function installMpayUsers(ctx: ServiceCtx) {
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
        findSavedQrUser,
        getEffectiveMode,
        getUrlQueryParam,
        isQrBridgeReady,
        shortMpayGameId,
    } = ctx;
    function handleMpayGameUserRequest(rawGameId: unknown, uid: string, subPath: unknown) {
        const sid = shortMpayGameId(rawGameId);
        const game = getGame(sid);
        if (!game || !uid) return doneOnce({});
        const state = loadState();
        if (!state.qrRemember) return doneOnce({});
        const gs = getGameState(state, sid);
        const saved = findSavedQrUser(gs, uid);
        if (!saved || !isPlainObject(saved.qrUser)) return doneOnce({});
        if (getEffectiveMode(sid, gs) !== "official" || isQrBridgeReady(state, sid))
            return doneOnce({});
        const sub = String(subPath || "").toLowerCase();
        log(
            "mpay game_user_persist",
            "game=" +
                sid +
                " ch=" +
                String(saved.channel || "") +
                " uid=" +
                uid +
                (sub ? " sub=" + sub : ""),
        );
        if (sub === "logout") return jsonReply(200, { code: 0 });
        if (sub === "user_center") {
            return jsonReply(200, { code: 0, user: saved.qrUser, entry_list: [], buttons: [] });
        }
        return jsonReply(200, {
            user: saved.qrUser,
            ext_info: isPlainObject(saved.qrExtInfo) ? saved.qrExtInfo : { is_remember: true },
        });
    }

    function handleMpayUsersApiRequest(path: unknown, qs: unknown) {
        const method = String(req.method || "GET").toUpperCase();
        if (method !== "GET" && method !== "POST") return doneOnce({});
        const bodyStr = typeof req.body === "string" ? req.body : "";
        // 路径白名单：仅虚拟用户本体/信息/实名类只读 follow-up；
        // 登录/发码/改密/绑定等动作路径一律透传上游，不伪造、不续期。
        const pathSegs = String(path || "")
            .split("/")
            .filter(Boolean);
        const usersIdx = pathSegs.indexOf("users");
        const tail = usersIdx >= 0 ? pathSegs.slice(usersIdx + 1) : ["__invalid__"];
        const READONLY_TAILS = [
            "info",
            "profile",
            "detail",
            "status",
            "realname",
            "aas",
            "anti_addiction",
            "anti",
            "verify_status",
        ];
        const pathWhitelisted =
            tail.length === 0 ||
            (tail.length === 1 &&
                (tail[0] === BRIDGE_UID || READONLY_TAILS.indexOf(tail[0].toLowerCase()) !== -1)) ||
            (tail.length === 2 &&
                tail[0] === BRIDGE_UID &&
                READONLY_TAILS.indexOf(tail[1].toLowerCase()) !== -1);
        if (!pathWhitelisted) return doneOnce({});
        // 精确绑定：UID 与 token 必须同时以完整路径段/完整字段值出现，
        // 只知 UID（公开常量）不能伪造虚拟用户或续期会话。
        const fieldValues: string[] = [];
        const collect = (obj: unknown) => {
            if (!isPlainObject(obj)) return;
            const rec = obj as Record<string, unknown>;
            for (const k of Object.keys(rec)) {
                const v = rec[k];
                if (typeof v === "string" || typeof v === "number") fieldValues.push(String(v));
                else if (isPlainObject(v)) collect(v);
            }
        };
        collect(parseQuery(qs || ""));
        collect(safeJsonParse(bodyStr, null));
        if (bodyStr.indexOf("=") !== -1) collect(parseQuery(bodyStr));
        for (const k of Object.keys(req.headers || {})) {
            const lk = k.toLowerCase();
            const v = String(req.headers[k] || "");
            if (lk === "authorization") {
                fieldValues.push(v.replace(/^Bearer\s+/i, "").trim());
            } else if (lk === "cookie") {
                const jar = parseCookieString(v);
                for (const ck of Object.keys(jar)) fieldValues.push(String(jar[ck]));
            } else if (lk === "x-token" || lk === "token") {
                fieldValues.push(v.trim());
            }
        }
        const hitsUid =
            pathSegs.indexOf(BRIDGE_UID) !== -1 || fieldValues.indexOf(BRIDGE_UID) !== -1;
        const hitsToken = fieldValues.indexOf(BRIDGE_TOKEN) !== -1;
        if (!hitsUid || !hitsToken) return doneOnce({});
        const state = loadState();
        const reqGameId = shortMpayGameId(
            getUrlQueryParam(req.url, "jf_game_id") || getUrlQueryParam(req.url, "game_id"),
        );
        const sessMap = isPlainObject(state.lastBridgeSessionByGame)
            ? state.lastBridgeSessionByGame
            : {};
        let sess: JsonObject | null = null;
        if (reqGameId && getGame(reqGameId)) {
            sess = isPlainObject(sessMap[reqGameId]) ? sessMap[reqGameId] : null;
            if (sess && sess.gameId !== reqGameId) sess = null;
        } else if (!reqGameId) {
            // 游戏不明时只有一个有效会话才可匹配（token 已精确校验）
            const valid = Object.keys(sessMap)
                .map((g) => sessMap[g])
                .filter(
                    (x) =>
                        isPlainObject(x) &&
                        getGame(x.gameId) &&
                        Number(x.expiresAt || 0) > Date.now() &&
                        Number(x.expiresAt || 0) <= Date.now() + 10 * 60 * 1000,
                );
            sess = valid.length === 1 ? (valid[0] as JsonObject) : null;
        }
        if (
            !sess ||
            !getGame(sess.gameId) ||
            Date.now() > Number(sess.expiresAt || 0) ||
            Number(sess.expiresAt || 0) > Date.now() + 10 * 60 * 1000 ||
            !findChannelCredById(getGameState(state, sess.gameId), sess.mode, sess.accountId)
        ) {
            return doneOnce({});
        }
        // 切模式/切账号即撤销 bridge 会话：会话绑定的 mode 与
        // accountId 必须仍是该游戏当前 effectiveMode（面板模式
        // 或参数覆盖）与该渠道 activeId。不一致说明用户已切走，
        // 删除会话落盘（切回也不复活）并透传上游，不再以旧
        // 账号身份续期/应答。BRIDGE_TOKEN 本身是协议内嵌常量，
        // 随机化会牵动游戏侧协议，故只做撤销校验不换 token。
        const sessGs = getGameState(state, String(sess.gameId));
        if (
            getEffectiveMode(sess.gameId, sessGs) !== sess.mode ||
            getChannelBucket(sessGs, sess.mode).activeId !== String(sess.accountId || "")
        ) {
            if (isPlainObject(state.lastBridgeSessionByGame)) {
                delete state.lastBridgeSessionByGame[String(sess.gameId)];
                if (!saveState(state)) {
                    logWarn("[netease] mpay bridge session revoke save failed");
                }
            }
            return doneOnce({});
        }
        // 滑动续期仅白名单路径（上方已校验）：虚拟会话每次使用续到
        // now+10 分钟；距上次续期不足 1 分钟不重复落盘。保存失败
        // 只记日志，会话仍按旧过期时间有效，不假装已续期。
        if (Number(sess.expiresAt || 0) < Date.now() + 9 * 60 * 1000) {
            sess.expiresAt = Date.now() + 10 * 60 * 1000;
            sess.lastUsedAt = Date.now();
            if (!isPlainObject(state.lastBridgeSessionByGame)) state.lastBridgeSessionByGame = {};
            state.lastBridgeSessionByGame[String(sess.gameId)] = sess;
            if (!saveState(state)) {
                logWarn("[netease] mpay bridge session renewal save failed");
            }
        }
        const bridgeGid = String(sess.gameId);
        log("mpay bridge_followup", method + " " + path + " game=" + bridgeGid);
        const user = buildBridgeUserResp(state, bridgeGid, sess.mode, sess.accountId)
            .user as JsonObject;
        if (pathSegs.some((seg) => /^(realname|aas|anti_addiction|anti)$/i.test(seg))) {
            return jsonReply(200, {
                code: 0,
                status: user.realname_status,
                realname_status: user.realname_status,
                need_aas: user.need_aas,
                verify_status: 0,
                user,
            });
        }
        return jsonReply(200, buildBridgeUserResp(state, bridgeGid, sess.mode, sess.accountId));
    }
    Object.assign(ctx, { handleMpayGameUserRequest, handleMpayUsersApiRequest });
}
