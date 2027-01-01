import type { ChannelCtx, JsonObject, JsonView } from "../types";
// Channel section installed onto the shared factory context.
export function installHonorLogin(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        credUpdatedWithin,
        encodeForm,
        errLooksTransient,
        escapeXml,
        fetchDirect,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        hwCtrId,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        mergeSetCookies,
        notify,
        parseQuery,
        parseXmlTag,
        qrMsgLooksExpired,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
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
    const { ensureHonorDevice, honorAccountPost, honorAggregateLogin, honorExchangeOAuthCode } =
        ctx;
    async function startHonorQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "honor_sdk");
        if (!cfg) return { ok: false, error: "当前游戏未配置荣耀渠道" };
        const gs = getGameState(state, gid);
        const dev = ensureHonorDevice(state, gid);
        const hc = CHANNEL_COMMON.honor;
        const qrForm = encodeForm({
            version: hc.ifaceVer,
            appID: hc.accountAppId,
            loginChannel: "7000700",
            reqClientType: "701",
            confirmFlag: "1",
            lang: "zh_CN",
        });
        let res;
        try {
            res = await honorAccountPost(
                "1",
                0,
                "/DimensionalCode/getqrInfo",
                qrForm,
                "application/x-www-form-urlencoded; charset=UTF-8",
                dev,
                {},
            );
        } catch (_) {
            // 上游 v2.2.0：取码偶发超时重试一次
            res = await honorAccountPost(
                "1",
                0,
                "/DimensionalCode/getqrInfo",
                qrForm,
                "application/x-www-form-urlencoded; charset=UTF-8",
                dev,
                {},
            );
        }
        const info = jsonObj(res.body);
        const content = String(info.content || "");
        const qIdx = content.indexOf("?");
        const qp = parseQuery(qIdx >= 0 ? content.slice(qIdx + 1) : "");
        const qrCode = String(qp.qRCode || info.qrCode || "");
        const qrSiteID = String(qp.qrSiteID || "1");
        if (!content || !info.qrToken || !qrCode) {
            return { ok: false, error: "荣耀二维码获取失败" };
        }
        gs.pendingQr.honor_sdk = {
            sid: randomHex(16),
            qrToken: String(info.qrToken),
            qrCode,
            qrSiteID,
            cookies: res.cookies,
            createdAt: Date.now(),
        };
        if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" }; // M6
        return {
            ok: true,
            kind: "text",
            qrText: content,
            webUrl: safeHostUrl(content, ["honorcloud.com", "huawei.com", "hicloud.com"]),
            webLabel: "网页登录",
            tip: "请使用手机扫码登录，或点下方「网页登录」",
        };
    }

    async function pollHonorQr(state: unknown, gameId: string, confirmGrant: unknown) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "honor_sdk");
        const gs = getGameState(state, gid);
        const p = gs.pendingQr.honor_sdk;
        // 上游 v2.1.6：成功后短时 done 缓存，切回标签页重复 poll 不丢状态
        if (p && p.done && freshAgeMs(p.completedAt, 60000)) {
            return { status: "ok", nick: String(p.nick || "") };
        }
        if (!cfg || !p) return { status: "expired", msg: "请先生成二维码" };
        const sid = qrPendingSid(p);
        const dev = ensureHonorDevice(state, gid);

        if (confirmGrant) {
            if (
                p.stage !== "grant" ||
                !isPlainObject(p.grantCred) ||
                !freshAgeMs(p.grantAt, 300000)
            ) {
                if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
                delete gs.pendingQr.honor_sdk;
                saveState(state);
                return { status: "expired", msg: "授权已过期，请重新扫码" };
            }
            const cred = p.grantCred;
            const oauthDiag: Record<string, unknown> = {};
            const oauthCode = await honorExchangeOAuthCode(cfg, cred, dev, oauthDiag, true);
            if (!oauthCode) {
                if (oauthDiag.transient) {
                    // 瞬时故障不烧 grant：保留 pending，面板可重新确认
                    return { status: "network_error", msg: "荣耀授权暂时失败，请重新确认授权" };
                }
                if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
                delete gs.pendingQr.honor_sdk;
                saveState(state);
                return {
                    status: "error",
                    msg: "荣耀授权失败" + (oauthDiag.detail ? " (" + oauthDiag.detail + ")" : ""),
                };
            }
            const aggDiag: Record<string, unknown> = {};
            const sessionData = await honorAggregateLogin(cfg, oauthCode, dev, aggDiag);
            if (!sessionData) {
                if (aggDiag.transient) {
                    return {
                        status: "network_error",
                        msg: "荣耀游戏中心登录暂时失败，请重新确认授权",
                    };
                }
                // 明确拒绝删 pending（M8），不留死 grant
                if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
                delete gs.pendingQr.honor_sdk;
                saveState(state);
                return { status: "error", msg: "荣耀游戏中心登录失败，请重新扫码" };
            }
            cred.unionToken = sessionData.unionToken as JsonView;
            if (sessionData.displayName) cred.nick = sessionData.displayName as string;
            if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
            saveChannelCred(gs, "honor_sdk", cred);
            gs.pendingQr.honor_sdk = {
                done: true,
                sid: qrPendingSid(p),
                nick: cred.nick,
                completedAt: Date.now(),
            };
            gs.activeMode = "honor_sdk";
            if (!saveState(state)) {
                return { status: "network_error", msg: "荣耀登录保存失败，请重新确认授权" }; // M6
            }
            notify((game ? game.name : gid) + " 荣耀 登录成功", cred.nick, "已切换当前模式为荣耀");
            return { status: "ok", nick: cred.nick };
        }
        // 上游 v2.1.6：grant 待授权状态短时缓存，普通 poll 回 need_grant
        // 而非误报 expired（切回标签页恢复轮询时不丢待授权状态）
        if (p.stage === "grant" && freshAgeMs(p.grantAt, 300000)) {
            return {
                status: "need_grant",
                msg: "该账号尚未授权此游戏",
                tip: "请确认未登错账号或选错渠道（如华为服）",
            };
        }
        if (!p.qrToken) return { status: "expired", msg: "请先生成二维码" };
        const hc = CHANNEL_COMMON.honor;
        let res;
        try {
            res = await honorAccountPost(
                p.qrSiteID || "1",
                0,
                "/DimensionalCode/async",
                encodeForm({ qrToken: p.qrToken }),
                "application/x-www-form-urlencoded; charset=UTF-8",
                dev,
                p.cookies,
            );
        } catch (err) {
            if (errLooksTransient(err)) {
                return {
                    status: "network_error",
                    msg: "荣耀扫码状态查询暂时失败，正在重试，二维码未失效",
                };
            }
            throw err;
        }
        p.cookies = res.cookies;
        if (isTransientHttpStatus(res.statusCode)) {
            gs.pendingQr.honor_sdk = p;
            saveState(state); // 瞬时路径 cookie 轮换落盘（L2）
            return {
                status: "network_error",
                msg: "荣耀扫码状态查询暂时失败，正在重试，二维码未失效",
            };
        }
        let scan: JsonObject = {};
        try {
            scan = jsonObj(res.body);
        } catch (_) {}
        const rc = String(scan.resultCode !== undefined ? scan.resultCode : "0");
        if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
        if (rc === "103000201" || qrMsgLooksExpired(scan.resultDesc || scan.message || scan.msg)) {
            delete gs.pendingQr.honor_sdk;
            saveState(state);
            return { status: "expired", msg: "二维码已过期" };
        }
        if (!(rc === "0" && scan.userID && scan.code)) {
            gs.pendingQr.honor_sdk = p;
            saveState(state); // cookie 轮换落盘（L2）
            if (rc === "103000202") return { status: "scanned", code: rc };
            if (rc === "0" || rc === "") return { status: "pending", code: rc };
            // 未知/异常 resultCode：network_error 保留 pending（M8），
            // 不删二维码也不假装 pending 无限等
            return {
                status: "network_error",
                msg: "荣耀扫码状态查询暂时失败，正在重试，二维码未失效 (code=" + rc + ")",
            };
        }

        // 不预标记 code 已消费（同华为）：poll claim 防并发，成功删
        // pending 即一次性消费；瞬时失败保留二维码重试。清旧预标记。
        if (p.exchangeCodeHash) {
            delete p.exchangeCodeHash;
            gs.pendingQr.honor_sdk = p;
            saveState(state);
        }

        const site = String(scan.siteID || "1");
        const xml =
            '<?xml version="1.0" encoding="UTF-8"?><LoginByQrCodeReq>' +
            "<version>" +
            hc.ifaceVer +
            "</version>" +
            "<accountType>" +
            escapeXml(scan.accountType || "0") +
            "</accountType>" +
            "<userAccount>" +
            escapeXml(scan.userAccount || "") +
            "</userAccount>" +
            "<userID>" +
            escapeXml(scan.userID || "") +
            "</userID>" +
            "<qrCode>" +
            escapeXml(p.qrCode) +
            "</qrCode>" +
            "<qrSiteID>" +
            escapeXml(p.qrSiteID || "1") +
            "</qrSiteID>" +
            "<code>" +
            escapeXml(scan.code || "") +
            "</code>" +
            "<appID>" +
            hc.accountAppId +
            "</appID>" +
            "<reqClientType>7</reqClientType><loginChannel>7000000</loginChannel>" +
            "<osVersion>" +
            escapeXml(dev.androidVersion) +
            "</osVersion><plmn></plmn>" +
            "<uuid>" +
            escapeXml(dev.accountDeviceId) +
            "</uuid>" +
            "<languageCode>zh_CN</languageCode><deviceSecure>0</deviceSecure>" +
            "<mainAcctLogin>1</mainAcctLogin><clientID></clientID>" +
            "<riskToken>" +
            escapeXml(scan.riskToken || "") +
            "</riskToken>" +
            "<deviceInfo><deviceID>" +
            escapeXml(dev.accountDeviceId) +
            "</deviceID>" +
            "<deviceType>6</deviceType><terminalType>Android</terminalType></deviceInfo>" +
            "<loginType>1</loginType></LoginByQrCodeReq>";

        let ex;
        try {
            ex = await honorAccountPost(
                site,
                1,
                "/AccountServer/IDM/loginByQrCode",
                xml,
                "text/html; charset=UTF-8",
                dev,
                p.cookies,
            );
        } catch (err) {
            if (errLooksTransient(err)) {
                gs.pendingQr.honor_sdk = p;
                saveState(state);
                return { status: "network_error", msg: "荣耀换票暂时失败，正在重试，二维码未失效" };
            }
            throw err;
        }
        p.cookies = ex.cookies || p.cookies;
        const st = parseXmlTag(ex.body, "serviceToken");
        if (!st) {
            if (isTransientHttpStatus(ex.statusCode)) {
                gs.pendingQr.honor_sdk = p;
                saveState(state);
                return { status: "network_error", msg: "荣耀换票暂时失败，正在重试，二维码未失效" };
            }
            if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
            delete gs.pendingQr.honor_sdk;
            saveState(state);
            return { status: "error", msg: "荣耀换取 serviceToken 失败，请重新生成二维码" };
        }
        const userId = parseXmlTag(ex.body, "userID") || String(scan.userID);
        const nick = parseXmlTag(ex.body, "nickName") || String(scan.userAccount || userId);

        const cred = {
            serviceToken: st,
            siteId: site,
            userId,
            nick,
            unionToken: null as JsonView | null,
            updatedAt: Date.now(),
        };
        const oauthDiag: Record<string, unknown> = {};
        const oauthCode = await honorExchangeOAuthCode(cfg, cred, dev, oauthDiag);
        if (!oauthCode) {
            if (oauthDiag.error === "1301") {
                // grant 窗口独立计时：createdAt 重置为 grant 时刻，
                // 二维码总 TTL（10 分钟）不再截断 5 分钟 grant 窗口；
                // grant 本身仍由 grantAt 的 5 分钟校验把关。
                const grantNow = Date.now();
                gs.pendingQr.honor_sdk = {
                    stage: "grant",
                    sid: qrPendingSid(p),
                    grantCred: cred,
                    grantAt: grantNow,
                    createdAt: grantNow,
                };
                if (!saveState(state)) {
                    return { status: "network_error", msg: "荣耀授权状态保存失败，正在重试" }; // M6
                }
                return {
                    status: "need_grant",
                    msg: "该账号尚未授权此游戏",
                    tip: "请确认未登错账号或选错渠道（如华为服）",
                };
            }
            if (oauthDiag.transient) {
                gs.pendingQr.honor_sdk = p;
                saveState(state);
                return {
                    status: "network_error",
                    msg: "荣耀获取游戏授权码暂时失败，正在重试，二维码未失效",
                };
            }
            if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
            delete gs.pendingQr.honor_sdk;
            saveState(state);
            return {
                status: "error",
                msg:
                    "荣耀获取游戏授权码失败" +
                    (oauthDiag.detail ? " (" + oauthDiag.detail + ")" : "") +
                    "，请重新生成二维码",
            };
        }
        const aggDiag: Record<string, unknown> = {};
        const sessionData = await honorAggregateLogin(cfg, oauthCode, dev, aggDiag);
        if (!sessionData) {
            if (aggDiag.transient) {
                gs.pendingQr.honor_sdk = p;
                saveState(state);
                return {
                    status: "network_error",
                    msg: "荣耀游戏中心登录暂时失败，正在重试，二维码未失效",
                };
            }
            if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
            delete gs.pendingQr.honor_sdk;
            saveState(state);
            return { status: "error", msg: "荣耀游戏中心登录失败，请重新生成二维码" };
        }

        cred.unionToken = sessionData.unionToken as JsonView;
        if (sessionData.displayName) cred.nick = sessionData.displayName as string;
        if (!qrPollIsCurrent(gid, "honor_sdk", sid)) return qrStaleResult();
        saveChannelCred(gs, "honor_sdk", cred);
        gs.pendingQr.honor_sdk = {
            done: true,
            sid: qrPendingSid(p),
            nick: cred.nick,
            completedAt: Date.now(),
        };
        gs.activeMode = "honor_sdk";
        if (!saveState(state)) {
            return { status: "network_error", msg: "荣耀登录保存失败，正在重试" }; // M6
        }
        notify((game ? game.name : gid) + " 荣耀 登录成功", cred.nick, "已切换当前模式为荣耀");
        return { status: "ok", nick: cred.nick };
    }
    Object.assign(ctx, { pollHonorQr, startHonorQr });
}
