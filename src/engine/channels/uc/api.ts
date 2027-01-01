import type { ChannelCtx } from "../types";
import { asJson } from "../types";
import { ucMergeSubAccountLists } from "./sub-accounts";
// Channel section installed onto the shared factory context.
export function installUcApi(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        PANEL_BASE,
        UC_RECHECK_CB_RE,
        aes128CbcDecrypt,
        aes128CbcEncrypt,
        base64DecodeBytes,
        base64EncodeBytes,
        bytesToUtf8,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        htmlReply,
        isHttpsUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        loadState,
        localRateLimit,
        log,
        markPrepareTransient,
        md5Hex,
        notify,
        parseDerRsaSpki,
        parseQuery,
        randomBytes,
        randomHex,
        randomUuid,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaPkcs1v15Encrypt,
        saveChannelCred,
        saveState,
        sha256Hex,
        utf8ToBytes,
    } = ctx;
    function ensureUcDevice(state: unknown, gameId: string) {
        const gs = getGameState(state, gameId);
        let d = isPlainObject(gs.devices.uc) ? gs.devices.uc : null;
        if (!d || !d.androidId || !d.utdid || !d.csid) {
            d = {
                androidId: (d && d.androidId) || randomHex(16),
                utdid: (d && d.utdid) || randomHex(24),
                csid: (d && d.csid) || randomUuid(),
                firstInstallTime: (d && d.firstInstallTime) || Date.now(),
                rsaVer: (d && d.rsaVer) || CHANNEL_COMMON.uc.initRsaVer,
                rsaPubKeyB64: (d && d.rsaPubKeyB64) || CHANNEL_COMMON.uc.initRsaPubKeyB64,
                werewolf: (d && d.werewolf) || "",
                si: (d && d.si) || "",
            };
            gs.devices.uc = d;
            saveState(state);
        }
        return d;
    }

    function ucBuildClientData(dev: Record<string, unknown>) {
        const md5Upper = (s: unknown) => md5Hex(s || "ffffffffffffffff").toUpperCase();
        const mikasa = md5Upper("");
        const sola = md5Upper("");
        const ackerman = md5Upper(dev.androidId);
        const kaisa = md5Upper(dev.csid);
        const uya = md5Upper(dev.utdid);
        const ex = [
            "werewolf:" + (dev.werewolf || ""),
            "orient:L",
            "sola:" + sola,
            "csid:" + dev.csid,
            "netType:-2",
            "bssid:02:00:00:00:00:00",
            "utdid:" + dev.utdid,
            "net_id:-1",
            "imsi:",
            "osId:" + dev.androidId,
            "resY:1080",
            "resX:1920",
            "ssid:<unknown ssid>",
            "mac:",
            "kaisa:" + kaisa,
            "ackerman:" + ackerman,
            "imei:",
            "mikasa:" + mikasa,
            "model:Pixel 6",
            "mobi:",
            "net:wifi",
            "uya:" + uya,
            "oaId:null",
        ].join("|");
        return {
            ex,
            fr: "API Level-33 - Google Pixel 6-13",
            os: "android",
            si: dev.si || "",
            ve: CHANNEL_COMMON.uc.clientSdkVer,
            mve: CHANNEL_COMMON.uc.clientSdkVer,
            appId: CHANNEL_COMMON.uc.appId,
            apiLevel: 33,
            ssid: "<unknown ssid>",
        };
    }

    function ucBuildGameData(cfg: Record<string, unknown>, dev: Record<string, unknown>) {
        return {
            cpId: 0,
            gameId: cfg.uc_game_id,
            channelId: "",
            serverId: 0,
            serverName: "",
            roleId: "",
            roleName: "",
            roleLevel: "",
            zoneId: "",
            zoneName: "",
            apkChannelId: "",
            versionCode: cfg.version_code,
            versionName: cfg.version_name,
            brandId: "JY",
            firstInstallTime: Number(dev.firstInstallTime) || Date.now(),
            packType: "net",
            sign: "",
            runtimeType: "",
        };
    }

    async function ucCallApi(
        cfg: unknown,
        dev: Record<string, unknown>,
        service: unknown,
        data: unknown,
    ) {
        const ucCommon = CHANNEL_COMMON.uc;
        const pub = parseDerRsaSpki(dev.rsaPubKeyB64 || asJson(ucCommon).initRsaPubKeyB64);
        const aesKey = randomBytes(16);
        const aesIv = randomBytes(16);
        const body = {
            id: Date.now(),
            service,
            data: data || {},
            game: ucBuildGameData(cfg as Record<string, unknown>, dev),
            client: ucBuildClientData(dev),
        };
        const plainBytes = new Uint8Array(utf8ToBytes(JSON.stringify(body)));
        const encPayload = {
            k: base64EncodeBytes(rsaPkcs1v15Encrypt(aesKey, pub)),
            i: base64EncodeBytes(rsaPkcs1v15Encrypt(aesIv, pub)),
            d: base64EncodeBytes(aes128CbcEncrypt(plainBytes, aesKey, aesIv)),
            v: Number(dev.rsaVer) || asJson(ucCommon).initRsaVer,
        };
        const host =
            (asJson(ucCommon).hostMap as Record<string, string>)[String(service)] ||
            (String(service || "").indexOf("unifiedAccount.") === 0
                ? "sdk-account.9game.cn"
                : asJson(ucCommon).defaultHost);
        // 九游 SDK 协议强制 HTTP（HTTPS 会断连，上游不支持）；载荷为 AES+RSA 加密信封，
        // fetchDirect 的 scheme 白名单仅对 *.9game.cn 放行 http，其余一律 https。
        const url = "http://" + host + "/ng/client/" + service + "?ver=0&df=adat&os=android";
        const resp = await fetchDirect(
            url,
            "POST",
            {
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "okhttp/${project.version}",
                Host: host,
            },
            JSON.stringify(encPayload),
        );
        // M7：HTTP 408/429/5xx 按状态归瞬时，不靠响应文案猜；
        // 错误信息带 HTTP 状态供 errLooksTransient 分类。
        if (isTransientHttpStatus(resp.statusCode)) {
            throw new Error("九游服务暂时不可用 (HTTP " + resp.statusCode + ")");
        }
        let rawJson;
        try {
            rawJson = jsonObj(resp.body);
        } catch (_) {
            throw new Error("九游服务响应解析失败 (HTTP " + resp.statusCode + ")");
        }
        const code = rawJson.c !== undefined ? rawJson.c : -1;
        if (!rawJson.d) {
            // 网关/上游明文错误：保留 msg 如实报错；明文不接受成功码与
            // 数据（成功必须走加密信封），防假成功。
            const rawState = isPlainObject(rawJson.state) ? rawJson.state : {};
            const rawCode = Number(rawState.code);
            return {
                code,
                __httpStatus: Number(resp.statusCode) || 0,
                // 二次验证的 authUrl 可能随明文错误返回，保留 data
                // 供 ucBuildRecheckReply 取地址（成功码仍强制 -1）。
                data: isPlainObject(rawJson.data) ? rawJson.data : undefined,
                state: {
                    code: rawCode === 1 ? -1 : Number.isFinite(rawCode) ? rawCode : code,
                    msg: String(rawState.msg || rawJson.msg || rawJson.message || ""),
                },
            };
        }
        const decBytes = aes128CbcDecrypt(base64DecodeBytes(rawJson.d), aesKey, aesIv);
        const result = jsonObj(bytesToUtf8(decBytes));
        result.code = code;
        result.__httpStatus = Number(resp.statusCode) || 0;
        return result;
    }

    async function ucInitConfig(state: unknown, gameId: string, force: unknown) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "uc_platform");
        if (!cfg) throw new Error("当前游戏未配置九游渠道");
        const gs = getGameState(state, gid);
        const dev = ensureUcDevice(state, gid);
        if (!force && dev.si) return dev;
        // 明文 HTTP 下密钥更新收紧：版本只升不降、新钥先试用，
        // si.apply 成功才落盘；失败回滚旧钥，伪造响应不能换钥。
        const prevKey = { rsaVer: dev.rsaVer, rsaPubKeyB64: dev.rsaPubKeyB64, si: dev.si };
        let keyChanged = false;
        try {
            const skRes = await ucCallApi(cfg, dev, "system.getSecurityKey", {});
            if (
                skRes &&
                skRes.state &&
                Number(asJson(skRes.state).code) === 1 &&
                isPlainObject(skRes.data)
            ) {
                const secKey = String(skRes.data.securityKey || "");
                const bar = secKey.indexOf("|");
                if (bar > 0) {
                    const ver = parseInt(secKey.slice(0, bar), 10);
                    const b64 = secKey.slice(bar + 1);
                    if (Number.isInteger(ver) && b64 && ver >= Number(dev.rsaVer || 0)) {
                        const pub = parseDerRsaSpki(b64);
                        if (pub && pub.kLen >= 64) {
                            dev.rsaVer = ver;
                            dev.rsaPubKeyB64 = b64;
                            keyChanged = b64 !== prevKey.rsaPubKeyB64;
                        }
                    }
                }
                const wf = String(skRes.data.device || skRes.data.crcCode || "");
                if (wf) dev.werewolf = wf;
            }
        } catch (_) {}
        let siOk = false;
        try {
            const siRes = await ucCallApi(cfg, dev, "si.apply", {});
            if (
                siRes &&
                siRes.state &&
                Number(asJson(siRes.state).code) === 1 &&
                isPlainObject(siRes.data) &&
                siRes.data.si
            ) {
                dev.si = String(siRes.data.si);
                siOk = true;
            }
        } catch (_) {}
        if (!siOk && keyChanged) {
            dev.rsaVer = prevKey.rsaVer;
            dev.rsaPubKeyB64 = prevKey.rsaPubKeyB64;
            dev.si = prevKey.si || "";
        }
        gs.devices.uc = dev;
        saveState(state);
        return dev;
    }

    // 发短信失败分类：只有明确像 SI/密钥/签名失效才重置重发；频控、
    // 参数、号码问题如实报错，不重置（重置只会再触发频控/掩盖真因）。
    function ucSmsNeedsReinit(st: Record<string, unknown>) {
        const msg = String((st && st.msg) || "");
        if (
            /频繁|频控|次数|上限|稍后再|too many|limit|手机号|号码|参数|格式|未注册|不存在|invalid mobile/i.test(
                msg,
            )
        ) {
            return false;
        }
        return /\bsi\b|密钥|签名|sign|过期|失效|expired|session|token|解密|encrypt|security/i.test(
            msg,
        );
    }

    async function ucForceReinitSi(state: unknown, gameId: string, dev: Record<string, unknown>) {
        dev.rsaVer = CHANNEL_COMMON.uc.initRsaVer;
        dev.rsaPubKeyB64 = CHANNEL_COMMON.uc.initRsaPubKeyB64;
        dev.si = "";
        await ucInitConfig(state, gameId, true);
        return dev;
    }

    // si 失效自愈：业务码失败且命中 needsReinit 分类时，清 si
    // force reinit 后原调用重试一次；其余失败原样返回不重试。
    async function ucCallWithSiReinit(
        state: unknown,
        gameId: string,
        dev: Record<string, unknown>,
        fn: (dev: Record<string, unknown>) => Promise<Record<string, unknown>>,
    ) {
        let res = await fn(dev);
        const st = ((res && res.state) || {}) as Record<string, unknown>;
        if (Number(st.code) !== 1 && dev.si && ucSmsNeedsReinit(st)) {
            await ucForceReinitSi(state, gameId, dev);
            res = await fn(dev);
        }
        return res;
    }

    // 小号列表合并：fresh 标签优先，旧列表补齐 fresh 缺失项；
    // 合并后达到 totalCount 则不再标 truncated。
    function ucMergeSubAccounts(freshList: unknown, oldList: unknown) {
        return ucMergeSubAccountLists(freshList, oldList);
    }
    Object.assign(ctx, {
        ensureUcDevice,
        ucBuildClientData,
        ucBuildGameData,
        ucCallApi,
        ucCallWithSiReinit,
        ucForceReinitSi,
        ucInitConfig,
        ucMergeSubAccounts,
        ucSmsNeedsReinit,
    });
}
