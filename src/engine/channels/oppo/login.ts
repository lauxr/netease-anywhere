import type { ChannelCtx } from "../types";
import { asJson } from "../types";
// OPPO channel section. Installed onto the shared channel context.
export function installOppoLogin(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        HOP_HEADER_RE,
        OPPO_BRIDGE_RE,
        OPPO_WEB_RE,
        PANEL_BASE,
        PANEL_PATH,
        PENDING_LOGIN_TTL_MS,
        aes128CtrCrypt,
        base64DecodeBytes,
        base64DecodeUtf8,
        base64EncodeBytes,
        base64EncodeUtf8,
        bytesToUtf8,
        doneOnce,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        findHeaderKey,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        hmacSha1Base64,
        isHostOrSubdomain,
        isOppoStaticUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        jsonReply,
        loadState,
        markPrepareTransient,
        md5Hex,
        notify,
        parseCookieString,
        parseDerRsaSpki,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaOaepSha1Encrypt,
        safeHostUrl,
        safeJsonParse,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        syntheticResponse,
        timingSafeEqual,
        urlHostOf,
        utf8ToBytes,
    } = ctx;
    const {
        OPPO_ID_V1,
        completeOppoWebLogin,
        ensureOppoDevice,
        oppoCallGameSdkLatestRole,
        oppoCallGameSdkLogin,
        oppoFormatRoleAccounts,
        oppoPickSecondaryToken,
        oppoRefreshOpenAccount,
    } = ctx;
    let _oppoIdRsaPub: unknown = null;
    function getOppoIdRsaPub() {
        if (!_oppoIdRsaPub) _oppoIdRsaPub = parseDerRsaSpki(OPPO_ID_V1.rsaPubSpki);
        return _oppoIdRsaPub;
    }

    function createOppoQrSessionCtx(state: unknown, gameId: string) {
        // QR 会话 deviceId 持久化复用，不每次扫码换新设备标识
        const qrDeviceId = ensureOppoDevice(state, gameId, "").qrDeviceId;
        const pub = getOppoIdRsaPub();
        const aesKey = randomHex(16);
        const aesIv = randomHex(16);
        const encKey = base64EncodeBytes(
            rsaOaepSha1Encrypt(new Uint8Array(utf8ToBytes(aesKey)), pub),
        );
        const encIv = base64EncodeBytes(
            rsaOaepSha1Encrypt(new Uint8Array(utf8ToBytes(aesIv)), pub),
        );
        return {
            sid: randomHex(16),
            deviceId: qrDeviceId,
            traceId: "LG_" + randomHex(32),
            aesKey,
            aesIv,
            encKey,
            encIv,
            createdAt: Date.now(),
        };
    }

    async function oppoIdentityV1Post(
        ctx: Record<string, unknown>,
        pathStr: unknown,
        bodyObj: unknown,
        extraHeaders?: unknown,
    ) {
        const oc = CHANNEL_COMMON.oppo;
        const plain = JSON.stringify(bodyObj || {});
        const reqTime = String(Date.now());
        const rb = md5Hex(plain);
        const sigStr =
            "requestBody=" +
            rb +
            "&requestTime=" +
            reqTime +
            "&signAlgorithm=HMAC1_SK" +
            OPPO_ID_V1.signKey;
        const sign = hmacSha1Base64(OPPO_ID_V1.signSecret, sigStr);
        const keyBytes = new Uint8Array(utf8ToBytes(ctx.aesKey));
        const ivBytes = new Uint8Array(utf8ToBytes(ctx.aesIv));
        const encData = base64EncodeBytes(
            aes128CtrCrypt(new Uint8Array(utf8ToBytes(plain)), keyBytes, ivBytes),
        );
        const payload = JSON.stringify(ctx.encKey + "." + ctx.encIv + "." + encData);
        const headers = Object.assign(
            {
                "Content-Type": "application/json;charset=UTF-8",
                Accept: "application/json",
                "X-Envelope-Version": "V1",
                "X-Sign-Key": OPPO_ID_V1.signKey,
                "X-Sign": sign,
                "X-RequestTime": reqTime,
                "X-App-AcAppKey": OPPO_ID_V1.acAppKey,
                "X-App-DeviceId": ctx.deviceId,
                "X-App-FromHT": "true",
                "X-App-OverseaClient": "false",
                "X-App-TraceId": ctx.traceId,
                "X-Biz-AppKey": oc.bizAppKey,
                "X-Device-Brand": "OPPO",
                "X-Device-ClientType": "WEB",
                "X-Web-Client-Type": "pc",
                "X-Timezone": "GMT+8",
                "Accept-Language": "zh-CN",
            },
            extraHeaders || {},
        );
        const resp = await fetchDirect(OPPO_ID_V1.baseUrl + pathStr, "POST", headers, payload);
        const raw = String(resp.body || "").trim();
        if (!raw) throw new Error("OPPO 扫码接口空响应 HTTP " + resp.statusCode);
        if (raw.charAt(0) === "{") {
            return jsonObj(raw);
        }
        const decBytes = aes128CtrCrypt(base64DecodeBytes(raw), keyBytes, ivBytes);
        return jsonObj(bytesToUtf8(decBytes));
    }

    async function startOppoQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "oppo");
        if (!cfg) return { ok: false, error: "当前游戏未配置 OPPO 渠道" };
        const ctx = createOppoQrSessionCtx(state, gid);
        const res = await oppoIdentityV1Post(ctx, "/identity/v1/authn/scan-code/generate-qrcode", {
            appId: "usercenter-web",
        });
        const d = res && res.data;
        const webFallback = PANEL_PATH + "/start/oppo?game=" + encodeURIComponent(gid);
        if (!res || Number(res.code) !== 200 || !d || !asJson(d).qid || !asJson(d).qrcodeUrl) {
            const msg =
                (res && res.error && asJson(res.error).message) || "code=" + (res && res.code);
            return {
                ok: false,
                error: "OPPO 二维码获取失败：" + msg,
                webUrl: webFallback,
                webLabel: "网页登录",
            };
        }
        const qrImg = safeHostUrl(asJson(d).qrcodeUrl, ["heytap.com", "heytapmobi.com"]);
        if (!qrImg) {
            return {
                ok: false,
                error: "OPPO 二维码获取失败：二维码地址无效",
                webUrl: webFallback,
                webLabel: "网页登录",
            };
        }
        const gs = getGameState(state, gid);
        gs.pendingQr.oppo = Object.assign(ctx, { qid: String(asJson(d).qid) });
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
            kind: "img",
            qrImg,
            webUrl: webFallback,
            webLabel: "网页登录",
            tip: "请使用手机，进入“设置-账号”扫码登录",
        };
    }

    function oppoExtractErr(res: Record<string, unknown>, fallback: unknown) {
        const m = res && res.error && asJson(res.error).message;
        const c = res && res.code !== undefined ? String(res.code) : "";
        return (m ? String(m) : fallback) + (c ? " (code=" + c + ")" : "");
    }

    async function pollOppoQr(
        state: unknown,
        gameId: string,
        captchaCode: string,
        verifyTicket: string,
        verifyProcessToken: string,
    ) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "oppo");
        const gs = getGameState(state, gid);
        const p = gs.pendingQr.oppo;
        if (!cfg || !p || !p.qid || !p.aesKey) return { status: "expired", msg: "请先生成二维码" };
        const sid = qrPendingSid(p);
        const vt = typeof verifyTicket === "string" ? verifyTicket.trim().slice(0, 8192) : "";
        const cap = typeof captchaCode === "string" ? captchaCode.trim().slice(0, 8192) : "";

        // 上游 v2.2.0 风控：已确认/带滑块/带二次验证票时跳过 check-qrcode，
        // 直接续走 check/validate/judge，不要求重新扫码。
        if (!vt && !cap && !p.confirmed) {
            let stRes;
            try {
                stRes = await oppoIdentityV1Post(p, "/identity/v1/authn/scan-code/check-qrcode", {
                    qid: p.qid,
                });
            } catch (err) {
                if (errLooksTransient(err)) {
                    return {
                        status: "network_error",
                        msg: "OPPO 扫码状态查询暂时失败，正在重试，二维码未失效",
                    };
                }
                throw err;
            }
            if (!stRes || Number(stRes.code) !== 200 || !isPlainObject(stRes.data)) {
                const stCode = Number(stRes && stRes.code);
                if (!stRes || isTransientHttpStatus(stCode) || !(stCode >= 400 && stCode < 500)) {
                    return {
                        status: "network_error",
                        msg:
                            "OPPO 扫码状态查询暂时失败，正在重试，二维码未失效：" +
                            oppoExtractErr(stRes, "未知错误"),
                    };
                }
                if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
                delete gs.pendingQr.oppo;
                saveState(state);
                return {
                    status: "error",
                    msg: "OPPO 扫码状态查询失败：" + oppoExtractErr(stRes, "未知错误"),
                };
            }
            const st = String(stRes.data.qrCodeStatus || "");
            if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
            if (st === "INITIAL") return { status: "pending" };
            if (st === "SCANNED") return { status: "scanned" };
            if (
                st === "EXPIRED" ||
                st === "INVALID" ||
                st === "CANCELED_LOGIN" ||
                st === "CANCELED_AUTHORIZE"
            ) {
                delete gs.pendingQr.oppo;
                saveState(state);
                return {
                    status: "expired",
                    msg:
                        st.indexOf("CANCELED") === 0
                            ? "已取消扫码登录"
                            : "二维码已过期，请重新生成",
                };
            }
            if (st !== "CONFIRMED") return { status: "pending", code: st };
            p.confirmed = true;
            gs.pendingQr.oppo = p;
            saveState(state);
        }
        if (p.exchangeClaimed && freshAgeMs(p.exchangeClaimedAt, 45000)) {
            return { status: "pending" }; // 另一轮换票进行中，不并发消费
        }
        p.exchangeClaimed = true;
        p.exchangeClaimedAt = Date.now();
        gs.pendingQr.oppo = p;
        if (!saveState(state)) return { status: "pending" };
        const releaseOppoExchangeClaim = () => {
            try {
                const fresh = loadState();
                const fp = getGameState(fresh, gid).pendingQr.oppo;
                if (fp && qrPendingSid(fp) === sid) {
                    delete fp.exchangeClaimed;
                    delete fp.exchangeClaimedAt;
                    saveState(fresh);
                }
            } catch (_) {}
        };
        // need_captcha/need_verify 是暂停等用户验证，不是失败：
        // 释放 claim 并保留 confirmed/processToken，验证后同 sid 续走。
        const pauseForVerify = (result: unknown) => {
            releaseOppoExchangeClaim();
            return result;
        };

        const oc = CHANNEL_COMMON.oppo;
        const sdkHeaders = {
            "X-Biz-AppId": oc.appId,
            "X-App-HostPackage": oc.pkgHost,
            "X-Biz-Package": oc.pkgHost,
            "X-Biz-Version": "2.1.27_efe796d_250819_outgoing_dom",
            "X-Sdk-Type": "open",
            "X-Sdk-Version": "2.2.2",
            "X-Protocol-Version": "3.0",
            "X-App": JSON.stringify({
                appPackage: oc.pkgHost,
                hostPackage: oc.pkgHost,
                appVersion: oc.appVersion,
                ucPackage: oc.pkgAccountSdk,
                fromHT: "true",
            }),
        };

        try {
            let processToken = "";
            let ticket = "";
            if (vt) {
                processToken = String(
                    (typeof verifyProcessToken === "string" && verifyProcessToken.trim()) ||
                        p.processToken ||
                        "",
                ).trim();
                if (!processToken) {
                    if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
                    delete gs.pendingQr.oppo;
                    saveState(state);
                    return { status: "expired", msg: "二次验证会话已过期，请重新扫码" };
                }
                ticket = vt;
                const judgeHeaders = p.usedSdkHeaders ? sdkHeaders : {};
                const judgeRes = await oppoIdentityV1Post(
                    p,
                    "/completion/v1/redirect-judge",
                    {
                        reRegister: false,
                        processToken,
                        ticket,
                    },
                    judgeHeaders,
                );
                if (!judgeRes || Number(judgeRes.code) !== 200) {
                    const jCode = Number(judgeRes && judgeRes.code);
                    if (
                        !judgeRes ||
                        isTransientHttpStatus(jCode) ||
                        !(jCode >= 400 && jCode < 500)
                    ) {
                        releaseOppoExchangeClaim();
                        return {
                            status: "network_error",
                            msg:
                                "OPPO 扫码确认暂时失败，正在重试，二维码未失效 [completion]: " +
                                oppoExtractErr(judgeRes, "流程校验失败"),
                        };
                    }
                    if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
                    delete gs.pendingQr.oppo;
                    saveState(state);
                    return {
                        status: "error",
                        msg:
                            "OPPO 扫码确认失败 [completion]: " +
                            oppoExtractErr(judgeRes, "流程校验失败"),
                    };
                }
                if (isPlainObject(judgeRes.data)) {
                    if (judgeRes.data.ticket) ticket = String(judgeRes.data.ticket);
                    if (judgeRes.data.completionUrl && !judgeRes.data.loginInterceptGuide) {
                        if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
                        delete gs.pendingQr.oppo;
                        saveState(state);
                        return {
                            status: "error",
                            msg: "OPPO 账号需补全信息，请点击下方「网页登录」完成",
                        };
                    }
                }
            } else {
                const buildCheckBody = (sceneId: unknown) => {
                    const body: Record<string, unknown> = {
                        accountId: p.qid,
                        sceneId,
                        fromRegisterPage: false,
                        deviceToken: "{}",
                    };
                    if (cap) {
                        body.captchaCode = cap;
                        body.captchaAppId = OPPO_ID_V1.captchaAppId;
                    }
                    return body;
                };
                const needCap = () =>
                    pauseForVerify({
                        status: "need_captcha",
                        captchaAppId: OPPO_ID_V1.captchaAppId,
                        captchaDomain: OPPO_ID_V1.captchaDomain,
                        msg: cap
                            ? "滑块校验未通过，请重试"
                            : "OPPO 触发安全校验，请完成下方滑块验证",
                        tip: "验证通过后将自动登录，无需重新扫码",
                    });
                let usedSdkHeaders = false;
                let usedSceneId = OPPO_ID_V1.sceneWeb;
                let checkRes = await oppoIdentityV1Post(
                    p,
                    "/identity/v1/authn/check",
                    buildCheckBody(OPPO_ID_V1.sceneWeb),
                    { "X-Validation-Method": "scan" },
                );
                if (
                    !checkRes ||
                    Number(asJson(checkRes).code) !== 200 ||
                    !asJson(checkRes).data ||
                    !asJson(asJson(checkRes).data).processToken
                ) {
                    if (checkRes && Number(asJson(checkRes).code) === 101001) return needCap();
                    const retryRes = await oppoIdentityV1Post(
                        p,
                        "/identity/v1/authn/check",
                        buildCheckBody(OPPO_ID_V1.sceneAndroidSdk),
                        Object.assign({ "X-Validation-Method": "scan" }, sdkHeaders),
                    );
                    if (
                        retryRes &&
                        Number(retryRes.code) === 200 &&
                        retryRes.data &&
                        asJson(retryRes.data).processToken
                    ) {
                        checkRes = retryRes;
                        usedSdkHeaders = true;
                        usedSceneId = OPPO_ID_V1.sceneAndroidSdk;
                    } else if (retryRes && Number(retryRes.code) === 101001) {
                        return needCap();
                    } else {
                        const chkCode = Number(checkRes && asJson(checkRes).code);
                        if (
                            !checkRes ||
                            isTransientHttpStatus(chkCode) ||
                            !(chkCode >= 400 && chkCode < 500)
                        ) {
                            releaseOppoExchangeClaim();
                            return {
                                status: "network_error",
                                msg:
                                    "OPPO 扫码校验暂时失败，正在重试，二维码未失效 [check]: " +
                                    oppoExtractErr(checkRes, "无 processToken"),
                            };
                        }
                        if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
                        delete gs.pendingQr.oppo;
                        saveState(state);
                        return {
                            status: "error",
                            msg:
                                "OPPO 扫码校验失败 [check]: " +
                                oppoExtractErr(checkRes, "无 processToken"),
                        };
                    }
                }
                processToken = String(asJson(asJson(checkRes).data).processToken);

                const valHeaders = usedSdkHeaders
                    ? Object.assign({ "X-Validation-Method": "scan" }, sdkHeaders)
                    : { "X-Validation-Method": "scan" };
                const valRes = await oppoIdentityV1Post(
                    p,
                    "/identity/v1/authn/validate",
                    {
                        validateParam: {},
                        processToken,
                    },
                    valHeaders,
                );
                if (
                    !valRes ||
                    Number(valRes.code) !== 200 ||
                    !isPlainObject(valRes.data) ||
                    !valRes.data.ticket
                ) {
                    const vd = isPlainObject(valRes && valRes.data) ? valRes.data : null;
                    if (valRes && Number(valRes.code) === 200 && vd && asJson(vd).verificationUrl) {
                        p.confirmed = true;
                        p.processToken = processToken;
                        p.sceneId = usedSceneId;
                        p.usedSdkHeaders = usedSdkHeaders;
                        gs.pendingQr.oppo = p;
                        saveState(state);
                        const verifyOrigin = "https://id.heytap.com";
                        const verifyUrl =
                            verifyOrigin +
                            "/identify-engine-web?sceneId=" +
                            encodeURIComponent(usedSceneId) +
                            "&bizAppKey=" +
                            encodeURIComponent(String(oc.bizAppKey)) +
                            "&region=CN&processToken=" +
                            encodeURIComponent(processToken);
                        return pauseForVerify({
                            status: "need_verify",
                            verifyUrl,
                            verifyOrigin,
                            msg: "OPPO 触发二次安全校验，请在弹出的验证页中完成验证",
                            tip: "验证通过后将自动登录，无需重新扫码",
                        });
                    }
                    const valCode = Number(valRes && valRes.code);
                    if (
                        !valRes ||
                        isTransientHttpStatus(valCode) ||
                        !(valCode >= 400 && valCode < 500)
                    ) {
                        releaseOppoExchangeClaim();
                        return {
                            status: "network_error",
                            msg:
                                "OPPO 扫码确认暂时失败，正在重试，二维码未失效 [validate]: " +
                                oppoExtractErr(valRes, "无 ticket"),
                        };
                    }
                    if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
                    delete gs.pendingQr.oppo;
                    saveState(state);
                    if (valRes && Number(valRes.code) === 200 && vd) {
                        if (asJson(vd).accountStatus && asJson(vd).accountStatus !== "NORMAL") {
                            return {
                                status: "error",
                                msg:
                                    "OPPO 账号状态异常 (" +
                                    String(asJson(vd).accountStatus) +
                                    ")，请改用「网页登录」查看",
                            };
                        }
                        if (asJson(vd).registered === false) {
                            return {
                                status: "error",
                                msg: "该 OPPO 账号未完成注册，请先在网页端登录",
                            };
                        }
                        return {
                            status: "error",
                            msg:
                                "OPPO 扫码确认失败 [validate]: 无 ticket (keys=" +
                                Object.keys(vd).join(",") +
                                ")",
                        };
                    }
                    return {
                        status: "error",
                        msg: "OPPO 扫码确认失败 [validate]: " + oppoExtractErr(valRes, "无 ticket"),
                    };
                }
                ticket = String(valRes.data.ticket);
            }

            const loginRes = await oppoIdentityV1Post(
                p,
                "/identity/v1/authn/login",
                {
                    packages: [oc.pkgHost],
                    processToken,
                    ticket,
                },
                sdkHeaders,
            );
            if (
                !loginRes ||
                Number(asJson(loginRes).code) !== 200 ||
                !isPlainObject(asJson(loginRes).data)
            ) {
                const loginCode = Number(loginRes && asJson(loginRes).code);
                if (
                    !loginRes ||
                    isTransientHttpStatus(loginCode) ||
                    !(loginCode >= 400 && loginCode < 500)
                ) {
                    releaseOppoExchangeClaim();
                    return {
                        status: "network_error",
                        msg:
                            "OPPO 扫码换票暂时失败，正在重试，二维码未失效 [login]: " +
                            oppoExtractErr(loginRes, "无数据"),
                    };
                }
                if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
                delete gs.pendingQr.oppo;
                saveState(state);
                return {
                    status: "error",
                    msg: "OPPO 扫码换票失败 [login]: " + oppoExtractErr(loginRes, "无数据"),
                };
            }
            const lr = asJson(loginRes).data;
            const hasIdToken =
                isPlainObject(asJson(lr).accountToken) &&
                Boolean(asJson(asJson(lr).accountToken).idToken);
            const hasSecMap =
                isPlainObject(asJson(lr).secondaryTokenMap) &&
                Object.keys(asJson(asJson(lr).secondaryTokenMap)).some((k) =>
                    Boolean(asJson(asJson(lr).secondaryTokenMap)[k]),
                );
            if (!asJson(lr).ssoid || (!hasIdToken && !hasSecMap)) {
                if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
                delete gs.pendingQr.oppo;
                saveState(state);
                return {
                    status: "error",
                    msg: "OPPO 扫码返回字段异常: keys=" + Object.keys(asJson(lr)).join(","),
                };
            }
            if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
            const done = await completeOppoWebLogin(state, gid, lr);
            delete gs.pendingQr.oppo;
            if (!saveState(state)) {
                return { status: "network_error", msg: "OPPO 登录保存失败，正在重试" }; // M6 不报 ok
            }
            return { status: "ok", nick: done.nick };
        } catch (err) {
            if (
                errLooksTransient(err) ||
                /保存失败/.test(String((err && asJson(err).message) || err || ""))
            ) {
                releaseOppoExchangeClaim();
                return {
                    status: "network_error",
                    msg: "OPPO 换票暂时失败，正在重试，二维码未失效",
                };
            }
            if (!qrPollIsCurrent(gid, "oppo", sid)) return qrStaleResult();
            delete gs.pendingQr.oppo;
            saveState(state);
            return {
                status: "error",
                msg: "OPPO 扫码登录失败：" + formatErr(err) + "，请重新生成二维码",
            };
        }
    }

    async function prepareOppoSession(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "oppo");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "oppo");
        if (!cfg || !c || !isPlainObject(c.loginResp) || !cfg.package_name) return null;

        const cred = Object.assign({}, c);
        const loginResp = Object.assign({}, c.loginResp);
        cred.loginResp = loginResp;
        const sdkVer = parseInt(String(cfg.sdk_version), 10) || 6070105;
        let dev = ensureOppoDevice(state, gid, String(loginResp.deviceId || ""));
        let secondaryToken = oppoPickSecondaryToken(cred);
        let diag = "cached";

        let loginRes: unknown = null;
        let oppoTransient = false;
        let oppoExplicit = false;
        const cachedOppoSession = () => {
            // 瞬时故障放行：仅 10 分钟内签发的 ticket（时效无据不放行更久）
            if (!oppoTransient || oppoExplicit) {
                // explicit+transient 混合：瞬时那路可能恢复，标
                // transient 让 verify 报 network_error 而非 expired。
                if (oppoTransient && oppoExplicit) markPrepareTransient(gid, "oppo");
                return null;
            }
            const lt = isPlainObject(cred.lastTicket) ? cred.lastTicket : null;
            if (!lt || !lt.ticket || !lt.accountId || !freshAgeMs(lt.savedAt, 10 * 60 * 1000)) {
                markPrepareTransient(gid, "oppo");
                return null;
            }
            if (cred.chosenAccountId && String(lt.accountId) !== String(cred.chosenAccountId)) {
                // 旧 ticket 属于另一个小号：放行即串号，拒绝并标
                // transient（新 ticket 签发恢复后即可用所选小号）。
                markPrepareTransient(gid, "oppo");
                return null;
            }
            const extraDataStr = JSON.stringify({ adv_channel: "0", adid: "0" });
            const realnameStr = realnameJson(Number(lt.age || 0), false);
            return {
                channel: "oppo",
                loginChannel: "oppo",
                appChannel: "oppo",
                sdkVersion: String(sdkVer),
                uid: String(lt.accountId),
                session: String(lt.ticket),
                escapeSlash: true,
                extraReq: {
                    is_unisdk_guest: 0,
                    get_access_token: "1",
                    extra_data: extraDataStr,
                    realname: realnameStr,
                },
                extraSeed: { extra_data: extraDataStr, realname: realnameStr },
                diag: "cached_unverified",
            };
        };
        if (secondaryToken) {
            try {
                loginRes = await oppoCallGameSdkLogin(
                    cfg.package_name,
                    secondaryToken,
                    dev,
                    sdkVer,
                );
                if (
                    !asJson(loginRes).ticket &&
                    asJson(loginRes).code &&
                    asJson(loginRes).code !== "200"
                )
                    oppoExplicit = true;
            } catch (err) {
                if (errLooksTransient(err)) oppoTransient = true;
                else oppoExplicit = true;
            }
        }
        if (
            !loginRes ||
            (asJson(loginRes).code && asJson(loginRes).code !== "200") ||
            !asJson(loginRes).ticket
        ) {
            let refreshResp: unknown = null;
            try {
                refreshResp = await oppoRefreshOpenAccount(dev, loginResp);
                if (refreshResp && isTransientHttpStatus(asJson(refreshResp).__httpStatus))
                    oppoTransient = true;
            } catch (err) {
                if (errLooksTransient(err)) oppoTransient = true;
                else oppoExplicit = true;
            }
            if (
                !refreshResp ||
                asJson(refreshResp).success !== true ||
                !isPlainObject(asJson(refreshResp).data)
            ) {
                return cachedOppoSession();
            }
            const d = asJson(refreshResp).data;
            if (
                asJson(d).ssoid &&
                loginResp.ssoid &&
                String(asJson(d).ssoid) !== String(loginResp.ssoid)
            ) {
                return null; // identity 变化拒绝会话（M1），不合并新 token
            }
            // refresh 返回的新 token 全部合并（accountToken/primary/refreshTicket
            // 可能已轮换，旧值随即失效），并立即落盘，不等后续角色查询成败
            if (isPlainObject(asJson(d).accountToken)) {
                loginResp.accountToken = Object.assign(
                    {},
                    loginResp.accountToken || {},
                    asJson(d).accountToken,
                );
            }
            for (const k of ["primaryToken", "refreshTicket", "ssoid"]) {
                if (asJson(d)[k]) loginResp[k] = String(asJson(d)[k]);
            }
            if (
                isPlainObject(asJson(d).secondaryTokenMap) &&
                Object.keys(asJson(asJson(d).secondaryTokenMap)).length > 0
            ) {
                cred.secondaryTokenMap = Object.assign({}, asJson(d).secondaryTokenMap);
                loginResp.secondaryTokenMap = Object.assign(
                    {},
                    loginResp.secondaryTokenMap || {},
                    asJson(d).secondaryTokenMap,
                );
            }
            if (asJson(d).deviceId) {
                loginResp.deviceId = String(asJson(d).deviceId);
                dev = ensureOppoDevice(state, gid, loginResp.deviceId);
            }
            cred.loginResp = loginResp;
            cred.updatedAt = Date.now();
            saveChannelCred(gs, "oppo", cred);
            if (!saveState(state)) {
                try {
                    console.log("[netease] oppo refresh token persist failed");
                } catch (_) {}
            }
            secondaryToken = oppoPickSecondaryToken(cred);
            if (!secondaryToken) return cachedOppoSession();
            try {
                loginRes = await oppoCallGameSdkLogin(
                    cfg.package_name,
                    secondaryToken,
                    dev,
                    sdkVer,
                );
            } catch (err) {
                if (errLooksTransient(err)) {
                    oppoTransient = true;
                    oppoExplicit = false;
                }
                return cachedOppoSession();
            }
            diag = "rt_ok";
        }
        if (
            !loginRes ||
            (asJson(loginRes).code && asJson(loginRes).code !== "200") ||
            !asJson(loginRes).ticket
        ) {
            return cachedOppoSession();
        }

        const preferred = String(cred.chosenAccountId || "");
        // M5：role 查询瞬时失败且 chosen 已知时用刚签发的新 ticket
        // 登录，不丢弃新 ticket 退回旧 lastTicket/null。
        const sessionWithNewTicket = () => {
            cred.lastTicket = {
                ticket: String(asJson(loginRes).ticket),
                accountId: preferred,
                age: Number(asJson(loginRes).age || 0) || 0,
                savedAt: Date.now(),
            };
            cred.updatedAt = Date.now();
            saveChannelCred(gs, "oppo", cred);
            saveState(state);
            const extraDataStr = JSON.stringify({ adv_channel: "0", adid: "0" });
            const realnameStr = realnameJson(asJson(loginRes).age || 0, false);
            return {
                channel: "oppo",
                loginChannel: "oppo",
                appChannel: "oppo",
                sdkVersion: String(sdkVer),
                uid: preferred,
                session: String(asJson(loginRes).ticket),
                escapeSlash: true,
                extraReq: {
                    is_unisdk_guest: 0,
                    get_access_token: "1",
                    extra_data: extraDataStr,
                    realname: realnameStr,
                },
                extraSeed: { extra_data: extraDataStr, realname: realnameStr },
                diag: diag === "cached" ? "oppo_live_ok" : diag,
            };
        };
        let roleRes;
        try {
            roleRes = await oppoCallGameSdkLatestRole(
                cfg.package_name,
                secondaryToken,
                dev,
                sdkVer,
            );
        } catch (err) {
            if (
                errLooksTransient(err) &&
                Array.isArray(asJson(loginRes).fallbackAccounts) &&
                (asJson(loginRes).fallbackAccounts as unknown[]).length > 0
            ) {
                roleRes = { accounts: [] }; // 用 login 自带账号列表，不因角色查询瞬时故障阻断
            } else if (errLooksTransient(err)) {
                if (preferred) return sessionWithNewTicket();
                oppoTransient = true;
                oppoExplicit = false;
                const cached = cachedOppoSession();
                if (!cached) markPrepareTransient(gid, "oppo");
                return cached;
            } else {
                if (oppoTransient) markPrepareTransient(gid, "oppo"); // 混合 explicit+transient
                return null; // 明确失败 return null，不 throw（M5）
            }
        }
        const roleAccounts = Array.isArray(roleRes.accounts) ? roleRes.accounts : [];
        const acctList = (
            roleAccounts.length > 0 ? roleAccounts : asJson(loginRes).fallbackAccounts
        ) as Record<string, unknown>[];
        if (acctList.length === 0) {
            if (preferred) return sessionWithNewTicket();
            return cachedOppoSession();
        }

        const fmt = oppoFormatRoleAccounts(acctList);
        const sorted = acctList
            .slice()
            .sort((a, b) => Number(b.loginTime || 0) - Number(a.loginTime || 0));
        const chosen = preferred
            ? acctList.find((a: Record<string, unknown>) => a.accountId === preferred)
            : sorted[0];
        if (!chosen) {
            // H3：已选小号不在列表 return null，不静默切最近、
            // 不覆盖 chosen/nick 选择；但 subAccounts 更新为
            // fresh 列表，面板才能展示新列表供用户重选。
            cred.subAccounts = asJson(fmt).subAccounts;
            cred.chosenAccountId = preferred;
            saveChannelCred(gs, "oppo", cred);
            saveState(state);
            return null;
        }
        cred.subAccounts = asJson(fmt).subAccounts;
        cred.chosenAccountId = chosen.accountId;
        cred.nick =
            asJson(asJson(fmt).labelMap)[String(chosen.accountId)] ||
            asJson(loginRes).userName ||
            chosen.accountId;
        cred.lastTicket = {
            ticket: String(asJson(loginRes).ticket),
            accountId: String(chosen.accountId),
            age: Number(asJson(loginRes).age || 0) || 0,
            savedAt: Date.now(),
        };
        cred.updatedAt = Date.now();
        saveChannelCred(gs, "oppo", cred);
        saveState(state);

        const extraDataStr = JSON.stringify({ adv_channel: "0", adid: "0" });
        const realnameStr = realnameJson(asJson(loginRes).age || 0, false);
        return {
            channel: "oppo",
            loginChannel: "oppo",
            appChannel: "oppo",
            sdkVersion: String(sdkVer),
            uid: chosen.accountId,
            session: asJson(loginRes).ticket,
            escapeSlash: true,
            extraReq: {
                is_unisdk_guest: 0,
                get_access_token: "1",
                extra_data: extraDataStr,
                realname: realnameStr,
            },
            extraSeed: {
                extra_data: extraDataStr,
                realname: realnameStr,
            },
            diag: diag === "cached" ? "oppo_live_ok" : diag,
        };
    }
    Object.assign(ctx, {
        getOppoIdRsaPub,
        createOppoQrSessionCtx,
        oppoIdentityV1Post,
        startOppoQr,
        pollOppoQr,
        oppoExtractErr,
        prepareOppoSession,
    });
}
