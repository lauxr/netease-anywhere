import type { ChannelCtx, JsonObject } from "../types";
// Channel section installed onto the shared factory context.
export function installHuaweiLogin(ctx: ChannelCtx) {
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
    const { ensureHuaweiDevice, hwPost } = ctx;
    async function startHuaweiQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "huawei");
        if (!cfg) return { ok: false, error: "当前游戏未配置华为渠道" };
        const gs = getGameState(state, gid);
        ensureHuaweiDevice(state, gid);
        const url =
            CHANNEL_COMMON.huawei.qrHost +
            "/DimensionalCode/getqrInfo?Version=" +
            CHANNEL_COMMON.huawei.ver +
            "&cVersion=HwID_5.3.0.312&blackScreen=0&appBrand=HUAWEI";
        const body =
            "version=53000&appID=com.huawei.hwid&loginChannel=7000700&reqClientType=701&confirmFlag=1&lang=zh_CN";
        let res;
        try {
            res = await hwPost(url, body, "application/x-www-form-urlencoded; charset=UTF-8", {});
        } catch (_) {
            // 上游 v2.2.0：取码偶发超时重试一次
            res = await hwPost(url, body, "application/x-www-form-urlencoded; charset=UTF-8", {});
        }
        const data = jsonObj(res.body);
        if (!data.qrToken || !data.content) {
            return { ok: false, error: "华为二维码获取失败 http=" + res.statusCode };
        }
        gs.pendingQr.huawei = {
            sid: randomHex(16),
            qrToken: String(data.qrToken),
            qrCode: String(data.qrCode || ""),
            cookies: res.cookies,
            createdAt: Date.now(),
        };
        if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" }; // M6
        return {
            ok: true,
            kind: "text",
            qrText: String(data.content),
            webUrl: safeHostUrl(data.content, ["huawei.com", "hicloud.com"]),
            webLabel: "网页登录",
            tip: "请使用手机扫码登录，或点下方「网页登录」",
        };
    }

    async function pollHuaweiQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "huawei"); // L5 poll 查 cfg
        const gs = getGameState(state, gid);
        const p = gs.pendingQr.huawei;
        // 上游 v2.1.6：成功后短时 done 缓存，切回标签页重复 poll 不丢状态
        if (p && p.done && freshAgeMs(p.completedAt, 60000)) {
            return { status: "ok", nick: String(p.nick || "") };
        }
        if (!cfg || !p || !p.qrToken) return { status: "expired", msg: "请先生成二维码" };
        const sid = qrPendingSid(p);
        if (qrExpiredByAge(p)) {
            if (!qrPollIsCurrent(gid, "huawei", sid)) return qrStaleResult();
            delete gs.pendingQr.huawei;
            saveState(state);
            return { status: "expired", msg: "二维码已过期，请重新生成" };
        }
        const url =
            CHANNEL_COMMON.huawei.qrHost +
            "/DimensionalCode/async?Version=" +
            CHANNEL_COMMON.huawei.ver +
            "&cVersion=HwID_5.3.0.312&blackScreen=0&appBrand=HUAWEI";
        let res;
        try {
            res = await hwPost(
                url,
                "qrToken=" + quoteStrict(p.qrToken),
                "application/x-www-form-urlencoded; charset=UTF-8",
                p.cookies,
            );
        } catch (err) {
            if (errLooksTransient(err)) {
                return {
                    status: "network_error",
                    msg: "华为扫码状态查询暂时失败，正在重试，二维码未失效",
                };
            }
            throw err;
        }
        p.cookies = res.cookies;
        if (isTransientHttpStatus(res.statusCode)) {
            gs.pendingQr.huawei = p;
            saveState(state); // 瞬时路径 cookie 轮换落盘（L2）
            return {
                status: "network_error",
                msg: "华为扫码状态查询暂时失败，正在重试，二维码未失效",
            };
        }
        let scan: JsonObject = {};
        try {
            scan = jsonObj(res.body);
        } catch (_) {}
        if (!scan.userID) {
            const hwRc = String(scan.resultCode !== undefined ? scan.resultCode : "");
            const hwMsg = String(scan.resultDesc || scan.message || scan.msg || "");
            if (hwRc === "103000201" || qrMsgLooksExpired(hwMsg)) {
                if (!qrPollIsCurrent(gid, "huawei", sid)) return qrStaleResult();
                delete gs.pendingQr.huawei;
                saveState(state);
                return { status: "expired", msg: "二维码已过期，请重新生成" };
            }
            if (!qrPollIsCurrent(gid, "huawei", sid)) return qrStaleResult();
            gs.pendingQr.huawei = p;
            saveState(state);
            return { status: hwRc === "103000202" ? "scanned" : "pending", code: scan.resultCode };
        }
        if (!qrPollIsCurrent(gid, "huawei", sid)) return qrStaleResult();
        // 不预标记 code 已消费：面板 poll claim 已保证同一二维码不并发
        // 换票，成功后删 pending 即一次性消费；瞬时失败保留二维码重试，
        // 不把二维码烧掉再误报「已使用」。清掉旧版本遗留的预标记。
        if (p.exchangeCodeHash) {
            delete p.exchangeCodeHash;
            gs.pendingQr.huawei = p;
            saveState(state);
        }

        const dev = ensureHuaweiDevice(state, gid);
        const xml =
            '<?xml version="1.0" encoding="UTF-8"?><LoginByQrCodeReq>' +
            "<version>" +
            CHANNEL_COMMON.huawei.ver +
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
            escapeXml(p.qrCode || "") +
            "</qrCode>" +
            "<qrSiteID>" +
            escapeXml(scan.siteID || "1") +
            "</qrSiteID>" +
            "<code>" +
            escapeXml(scan.code || "") +
            "</code>" +
            "<appID>com.huawei.hwid</appID>" +
            "<reqClientType>7</reqClientType><loginChannel>7000000</loginChannel>" +
            "<osVersion>12</osVersion><plmn></plmn>" +
            "<uuid>" +
            escapeXml(dev.device_uuid) +
            "</uuid>" +
            "<languageCode>zh_CN</languageCode><deviceSecure>0</deviceSecure>" +
            "<mainAcctLogin>1</mainAcctLogin><clientID></clientID><riskToken></riskToken>" +
            "<deviceInfo><deviceID>" +
            escapeXml(dev.device_uuid) +
            "</deviceID>" +
            "<deviceType>6</deviceType><terminalType>Android</terminalType></deviceInfo>" +
            "<loginType>1</loginType></LoginByQrCodeReq>";

        const exUrl =
            CHANNEL_COMMON.huawei.asHost +
            "/AccountServer/IDM/loginByQrCode?Version=" +
            CHANNEL_COMMON.huawei.ver +
            "&cVersion=HwID_5.3.0.312&blackScreen=0&appBrand=HUAWEI";
        let ex;
        try {
            ex = await hwPost(exUrl, xml, "text/html; charset=UTF-8", p.cookies);
        } catch (err) {
            if (errLooksTransient(err)) {
                gs.pendingQr.huawei = p;
                saveState(state);
                return { status: "network_error", msg: "华为换票暂时失败，正在重试，二维码未失效" };
            }
            throw err;
        }
        p.cookies = ex.cookies || p.cookies;
        const st = parseXmlTag(ex.body, "serviceToken");
        if (!st) {
            if (isTransientHttpStatus(ex.statusCode)) {
                gs.pendingQr.huawei = p;
                saveState(state);
                return { status: "network_error", msg: "华为换票暂时失败，正在重试，二维码未失效" };
            }
            // 上游明确拒绝：code 已不可用，删 pending 并如实提示重扫
            if (!qrPollIsCurrent(gid, "huawei", sid)) return qrStaleResult();
            delete gs.pendingQr.huawei;
            saveState(state);
            return { status: "error", msg: "华为换取 serviceToken 失败，请重新生成二维码" };
        }
        const nick = parseXmlTag(ex.body, "nickName") || String(scan.userAccount || scan.userID);
        if (!qrPollIsCurrent(gid, "huawei", sid)) return qrStaleResult();
        saveChannelCred(gs, "huawei", {
            serviceToken: st,
            userId: String(scan.userID),
            nick,
            accessToken: "",
            expiredTime: 0,
            updatedAt: Date.now(),
        });
        gs.pendingQr.huawei = { done: true, sid: qrPendingSid(p), nick, completedAt: Date.now() };
        gs.activeMode = "huawei";
        if (!saveState(state)) {
            return { status: "network_error", msg: "华为登录保存失败，正在重试" }; // M6
        }
        notify((game ? game.name : gid) + " 华为 登录成功", nick, "已切换当前模式为华为");
        return { status: "ok", nick };
    }
    Object.assign(ctx, { pollHuaweiQr, startHuaweiQr });
}
