import type { ChannelCtx, JsonView } from "../types";
import { asJson } from "../types";
// Channel section installed onto the shared factory context.
export function installVivoLogin(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        PANEL_BASE,
        PANEL_PATH,
        PENDING_LOGIN_TTL_MS,
        VIVO_CB_RE,
        aes128CbcDecrypt,
        aes128CbcEncrypt,
        base64EncodeBytes,
        bytesToHexLower,
        bytesToUtf8,
        credUpdatedWithin,
        doneOnce,
        encodeForm,
        errLooksTransient,
        escapeXml,
        fetchDirect,
        findChannelCredById,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hexToBytes,
        htmlRedirectInResponse,
        htmlResponseReply,
        isHostOrSubdomain,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        loadState,
        log,
        markPrepareTransient,
        md5Hex,
        mergeSetCookies,
        notify,
        parseCookieString,
        parseDerRsaSpki,
        parseQuery,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaPkcs1v15Encrypt,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        timingSafeEqual,
        urlHostOf,
        utf8ToBytes,
    } = ctx;
    const { vivoFetchSubAccounts, vivoFetchSubAccountsWithRetry, vivoUseSubAccountWithRetry } = ctx;
    const VIVO_QR = {
        baseUrl: "https://passport.vivo.com.cn",
        authUrl:
            "https://passport.vivo.com.cn/v3/web/login/authorize?client_id=67&redirect_uri=" +
            encodeURIComponent("https://joint.vivo.com.cn/game-subaccount-login?from=login"),
        rsaSpki:
            "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAgF21fulwAZs3l6ru8M2f" +
            "LPDO9Y4+0zOF0Dblz7nOmrGYGDIpcPwegNYLvpQrcFq2YjfCzVF+n1xd+k8hiYxd" +
            "wggp9oiB9UCN4MLr+qOZXtWKxBJDQAOn3w+tu0SwGwKsONI+CDGtF5l5yfjAunTY" +
            "wLduc3aqZjPmo2UXbGdGqrGbxPS5lY3/kZykce+i+txO7vYfJevHYyg5eaOGfpjN" +
            "8/666L60mv+Xpqd272c3VcbjbYW5ZJCljhZnHR+cPeAyn6P5encb0afQhoyz0LnA" +
            "RiRP51C9Nv4avG/RbGgD2o4asbaEXJ6zPgDxRE4e34EkhGM46XcmmJeQSA54LSJ4" +
            "3QIDAQAB",
        aesIvStr: "16-Bytes--String",
    };

    let _vivoQrRsaPub: unknown = null;
    function getVivoQrRsaPub() {
        if (!_vivoQrRsaPub) _vivoQrRsaPub = parseDerRsaSpki(VIVO_QR.rsaSpki);
        return _vivoQrRsaPub;
    }

    function vivoEncodeParams(obj: Record<string, unknown>) {
        const parts: string[] = [];
        for (const k of Object.keys(obj || {})) {
            const v = obj[k];
            parts.push(
                k + "=" + encodeURIComponent(v === null || v === undefined ? "" : String(v)),
            );
        }
        return parts.join("&");
    }

    async function vivoPassportSafePost(pathStr: unknown, paramsObj: unknown, cookies: unknown) {
        const ts = Date.now();
        const full = Object.assign({}, paramsObj || {}, {
            countryCode: "CN",
            deviceType: "pc",
            timeStamp: ts,
            nounce: md5Hex(String(ts) + secureRandomInt(1000)),
            locale: "zh_CN",
            authcookie: 1,
            e: 3,
            msminv: "26060500",
        });
        const aesKeyStr = randomHex(16);
        const aesKey = new Uint8Array(utf8ToBytes(aesKeyStr));
        const aesIv = new Uint8Array(utf8ToBytes(VIVO_QR.aesIvStr));
        const encData = bytesToHexLower(
            aes128CbcEncrypt(new Uint8Array(utf8ToBytes(vivoEncodeParams(full))), aesKey, aesIv),
        );
        const encKey = base64EncodeBytes(rsaPkcs1v15Encrypt(aesKey, getVivoQrRsaPub()));
        const body = vivoEncodeParams({ encData, encKey, encVer: "1_1_2" });
        const headers: Record<string, string> = {
            "Content-Type": "application/x-www-form-urlencoded",
            Origin: VIVO_QR.baseUrl,
            Referer: VIVO_QR.baseUrl + "/",
            "X-Requested-With": "XMLHttpRequest",
            "User-Agent": String(CHANNEL_COMMON.vivo.ua),
        };
        const ck = serializeCookies(cookies);
        if (ck) headers.Cookie = ck;
        const resp = await fetchDirect(VIVO_QR.baseUrl + pathStr, "POST", headers, body);
        const newCookies = mergeSetCookies(cookies, resp.headers);
        const raw = String(resp.body || "").trim();
        let data: JsonView = {};
        if (raw.indexOf("enc:") === 0) {
            const dec = aes128CbcDecrypt(hexToBytes(raw.slice(4)), aesKey, aesIv);
            data = jsonObj(bytesToUtf8(dec));
        } else if (raw.charAt(0) === "{") {
            data = jsonObj(raw);
        }
        return { data, cookies: newCookies, statusCode: resp.statusCode };
    }

    async function startVivoQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "nearme_vivo");
        if (!cfg) return { ok: false, error: "当前游戏未配置 VIVO 渠道" };
        const res = await vivoPassportSafePost(
            "/pass/QRCode/login/generateQRCode",
            { QRCodeScene: "pcLogin" },
            {},
        );
        const d = res && res.data;
        const webFallback = PANEL_PATH + "/start/nearme_vivo?game=" + encodeURIComponent(gid);
        if (!d || Number(d.code) !== 0 || !d.data || !asJson(d.data).scanCodeNum) {
            const msg = d && d.msg ? String(d.msg) : "code=" + (d && d.code);
            return {
                ok: false,
                error: "VIVO 二维码获取失败：" + msg,
                webUrl: webFallback,
                webLabel: "网页登录",
            };
        }
        const gs = getGameState(state, gid);
        gs.pendingQr.nearme_vivo = {
            sid: randomHex(16),
            scanCodeNum: String(asJson(d.data).scanCodeNum),
            stage: "scan",
            cookies: res.cookies || {},
            nickName: "",
            openId: "",
            createdAt: Date.now(),
        };
        if (!saveState(state)) {
            return {
                ok: false,
                error: "登录状态保存失败，请重试",
                webUrl: webFallback,
                webLabel: "网页登录",
            }; // M6
        }
        return {
            ok: true,
            kind: "text",
            qrText: String(asJson(d.data).scanCodeNum),
            webUrl: webFallback,
            webLabel: "网页登录",
            tip: "请打开“设置”>“vivo账号”扫码登录",
        };
    }

    async function pollVivoQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "nearme_vivo");
        const gs = getGameState(state, gid);
        const p = gs.pendingQr.nearme_vivo;
        if (!cfg || !p || !p.scanCodeNum) return { status: "expired", msg: "请先生成二维码" };
        const sid = qrPendingSid(p);
        const savePending = () => {
            gs.pendingQr.nearme_vivo = p;
            return saveState(state);
        };

        if (p.stage !== "confirm" && p.stage !== "subaccounts") {
            let res;
            try {
                res = await vivoPassportSafePost(
                    "/pass/QRCode/login/checkQRCodeState",
                    { scanCodeNum: p.scanCodeNum },
                    p.cookies || {},
                );
            } catch (err) {
                if (errLooksTransient(err)) {
                    return {
                        status: "network_error",
                        msg: "VIVO 扫码状态查询暂时失败，正在重试，二维码未失效",
                    };
                }
                throw err;
            }
            const d = res && res.data;
            p.cookies = res.cookies || p.cookies || {};
            const code = d && d.code !== undefined ? Number(d.code) : -1;
            if (!qrPollIsCurrent(gid, "nearme_vivo", sid)) return qrStaleResult();
            if (code === 15015) {
                savePending(); // cookie 轮换落盘（L2）
                return { status: "pending" };
            }
            if (code === 15016) {
                delete gs.pendingQr.nearme_vivo;
                saveState(state);
                return { status: "expired", msg: "二维码已过期，请重新生成" };
            }
            if (code === 0) {
                p.stage = "confirm";
                if (d.data && asJson(d.data).nickName) p.nickName = String(asJson(d.data).nickName);
                if (d.data && asJson(d.data).openid) p.openId = String(asJson(d.data).openid);
                if (!savePending()) {
                    return { status: "network_error", msg: "VIVO 登录状态保存失败，正在重试" };
                }
                return { status: "scanned" };
            }
            // H7：瞬时/未知 code 不删 pending，network_error 保留重试；
            // 只有明确过期/取消才删（上方 15016）。
            savePending();
            return {
                status: "network_error",
                msg:
                    "VIVO 扫码状态查询暂时失败，正在重试，二维码未失效" +
                    (isTransientHttpStatus(res.statusCode)
                        ? " (HTTP " + res.statusCode + ")"
                        : " (code=" + code + ")"),
            };
        }

        let cookies = p.cookies || {};
        let authOpenId = p.openId || "";
        if (p.stage === "confirm") {
            let cRes;
            try {
                cRes = await vivoPassportSafePost(
                    "/pass/QRCode/login/checkUserConfirm",
                    {
                        scanCodeNum: p.scanCodeNum,
                        rememberMe: true,
                        clientId: "67",
                    },
                    cookies,
                );
            } catch (err) {
                if (errLooksTransient(err)) {
                    return {
                        status: "network_error",
                        msg: "VIVO 扫码确认暂时失败，正在重试，二维码未失效",
                    };
                }
                throw err;
            }
            const cd = cRes && cRes.data;
            cookies = cRes.cookies || cookies;
            p.cookies = cookies;
            const cCode = cd && cd.code !== undefined ? Number(cd.code) : -1;
            if (!qrPollIsCurrent(gid, "nearme_vivo", sid)) return qrStaleResult();
            if (cCode === 15021) {
                savePending();
                return { status: "scanned" };
            }
            if (cCode === 15016 || cCode === 15022) {
                delete gs.pendingQr.nearme_vivo;
                saveState(state);
                return {
                    status: "expired",
                    msg:
                        cCode === 15022
                            ? "已在手机端取消登录，请重新生成二维码"
                            : "二维码已过期，请重新生成",
                };
            }
            if (cCode !== 0) {
                // 瞬时/未知 code 保留 pending（H7），不烧二维码
                savePending();
                return {
                    status: "network_error",
                    msg: "VIVO 扫码确认暂时失败，正在重试，二维码未失效 (code=" + cCode + ")",
                };
            }
            if (cd && cd.data && (cd.data as Record<string, unknown>).openid)
                authOpenId = String((cd.data as Record<string, unknown>).openid);
            // H7 stage 化：确认成功立即转 subaccounts 阶段并落盘
            // （含轮换 cookie 与重试窗口重置），此后拉小号/授权失败
            // 只重试本阶段，不再重走 checkUserConfirm 烧登录。
            p.stage = "subaccounts";
            p.openId = authOpenId;
            p.cookies = cookies;
            p.confirmedAt = Date.now();
            p.createdAt = Date.now();
            if (!savePending()) {
                return { status: "network_error", msg: "VIVO 登录状态保存失败，正在重试" };
            }
        }

        // stage === "subaccounts"：可独立重试
        /** @type {any} */
        let info;
        try {
            info = await vivoFetchSubAccounts(cfg, cookies);
        } catch (err) {
            info = { ok: false, cookies, code: "ERR", msg: formatErr(err), http: 0 };
        }
        if (info.cookies) cookies = info.cookies;

        if (
            !info.ok ||
            !Array.isArray(info.data && (info.data as Record<string, unknown>).subAccounts) ||
            ((info.data as Record<string, unknown>).subAccounts as unknown[]).length === 0
        ) {
            try {
                const ar = await fetchDirect(VIVO_QR.authUrl, "GET", {
                    Referer: VIVO_QR.baseUrl + "/",
                    "User-Agent": String(CHANNEL_COMMON.vivo.ua),
                    Cookie: serializeCookies(cookies),
                });
                cookies = mergeSetCookies(cookies, ar.headers);
                const loc = getHeader(ar.headers, "Location");
                if (
                    loc &&
                    isHostOrSubdomain(urlHostOf(loc), "vivo.com.cn") &&
                    loc.indexOf("openid=") !== -1
                ) {
                    const q = parseQuery((loc as string).split("?")[1] || "");
                    if (q.openid) authOpenId = String(q.openid);
                }
            } catch (_) {}
            info = await vivoFetchSubAccountsWithRetry(cfg, cookies);
            if (info.cookies) cookies = info.cookies;
        }

        if (
            !info.ok ||
            !Array.isArray(info.data && (info.data as Record<string, unknown>).subAccounts) ||
            ((info.data as Record<string, unknown>).subAccounts as unknown[]).length === 0
        ) {
            if (!qrPollIsCurrent(gid, "nearme_vivo", sid)) return qrStaleResult();
            p.cookies = cookies;
            p.openId = authOpenId;
            savePending(); // 保留 stage 与 cookie，下轮只重试拉小号
            return {
                status: "network_error",
                msg:
                    "VIVO 扫码已确认，拉取小号暂时失败，正在重试 (code=" +
                    info.code +
                    (info.msg ? " " + info.msg : "") +
                    ")",
            };
        }
        const subs = (
            (info.data as Record<string, unknown>).subAccounts as Record<string, unknown>[]
        )
            .map((s: Record<string, unknown>) => ({
                subOpenId: String(s.subOpenId || ""),
                nickName: String(s.nickName || "默认帐号"),
            }))
            .filter((s: Record<string, unknown>) => s.subOpenId);
        if (subs.length === 0) {
            if (!qrPollIsCurrent(gid, "nearme_vivo", sid)) return qrStaleResult();
            p.cookies = cookies;
            savePending();
            return { status: "network_error", msg: "VIVO 小号列表暂时为空，正在重试" };
        }

        const infoOpenId = String((info.data as Record<string, unknown>).openId || "");
        if (infoOpenId && authOpenId && infoOpenId !== authOpenId) {
            if (!qrPollIsCurrent(gid, "nearme_vivo", sid)) return qrStaleResult();
            p.cookies = cookies;
            savePending();
            return { status: "error", msg: "VIVO 账号信息不一致，请重新扫码登录" };
        }
        const openId = infoOpenId || authOpenId;
        if (!openId) {
            if (!qrPollIsCurrent(gid, "nearme_vivo", sid)) return qrStaleResult();
            p.cookies = cookies;
            savePending();
            return { status: "network_error", msg: "VIVO 账号信息暂时不完整，正在重试" };
        }
        const prev = findChannelCredById(gs, "nearme_vivo", openId) || {};
        const chosen = prev.subOpenId
            ? subs.find((s: Record<string, unknown>) => s.subOpenId === prev.subOpenId)
            : subs[0];
        if (!chosen) {
            // 已选小号不在列表：不静默切第一个、不覆盖选择；保留
            // stage 供用户处理后重试
            p.cookies = cookies;
            p.openId = openId;
            savePending();
            return { status: "error", msg: "此前选择的小号不在列表中，请重新扫码或在面板重新选择" };
        }
        const useRes = await vivoUseSubAccountWithRetry(cfg, cookies, chosen.subOpenId);
        cookies = useRes.cookies || cookies;
        if (!useRes.ok || !useRes.openToken) {
            if (!qrPollIsCurrent(gid, "nearme_vivo", sid)) return qrStaleResult();
            p.cookies = cookies;
            p.openId = openId;
            savePending(); // 确认后失败不烧登录，stage 内重试
            return { status: "network_error", msg: "VIVO 小号授权暂时失败，正在重试" };
        }

        const cred = {
            openId,
            nick:
                String((info.data as Record<string, unknown>).nickName || p.nickName || "") +
                "-" +
                chosen.nickName,
            subOpenId: chosen.subOpenId,
            openToken: useRes.openToken,
            subAccounts: subs,
            cookies,
            updatedAt: Date.now(),
        };
        if (!qrPollIsCurrent(gid, "nearme_vivo", sid)) return qrStaleResult();
        saveChannelCred(gs, "nearme_vivo", cred);
        gs.activeMode = "nearme_vivo";
        delete gs.pendingQr.nearme_vivo;
        if (!saveState(state)) {
            return { status: "network_error", msg: "VIVO 登录保存失败，正在重试" }; // M6
        }
        notify(
            (game ? game.name : gid) + " VIVO 扫码登录成功",
            cred.nick,
            "共 " + subs.length + " 个小号，可在面板切换",
        );
        return { status: "ok", nick: cred.nick };
    }
    Object.assign(ctx, {
        VIVO_QR,
        _vivoQrRsaPub,
        getVivoQrRsaPub,
        pollVivoQr,
        startVivoQr,
        vivoEncodeParams,
        vivoPassportSafePost,
    });
}
