import type { ChannelCtx } from "../types";
// Channel section installed onto the shared factory context.
export function installM233Api(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        aes128EcbDecrypt,
        aes128EcbEncrypt,
        base64DecodeBytes,
        base64EncodeBytes,
        bytesToUtf8,
        consumeSingleUseToken,
        credUpdatedWithin,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        formatErr,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hasPersistentStore,
        isPlainObject,
        isTransientHttpStatus,
        localRateLimit,
        log,
        markPrepareTransient,
        notify,
        randomDigits,
        randomHex,
        randomUuid,
        realnameJson,
        removeChannelAccount,
        resolveGameId,
        resp,
        safeJsonParse,
        saveChannelCred,
        saveState,
        selectChannelAccount,
        sha256Hex,
        storeWrite,
        utf8ToBytes,
    } = ctx;
    function ensureM233Device(state: unknown, gameId: string) {
        const gs = getGameState(state, gameId);
        const prev = isPlainObject(gs.devices.m233) ? gs.devices.m233 : null;
        if (prev && prev.udid && prev.imei && String(prev.onlyId || "").length >= 16) return prev;
        const dev = {
            udid: randomUuid(),
            imei: "86" + randomDigits(13),
            onlyId: randomHex(16),
            model: "ALN-AL00",
            brand: "huawei",
        };
        gs.devices.m233 = dev;
        saveState(state);
        return dev;
    }

    function m233EncryptKey(onlyId: unknown) {
        const s = String(onlyId || "");
        let out = "";
        for (let i = 0; i < s.length && out.length < 16; i += 2) out += s[i];
        while (out.length < 16) out += "0";
        return new Uint8Array(utf8ToBytes(out));
    }

    function m233DecryptKey(onlyId: unknown) {
        const s = String(onlyId || "");
        let odd = "";
        for (let i = 1; i < s.length && odd.length < 16; i += 2) odd += s[i];
        let rev = odd.split("").reverse().join("");
        while (rev.length < 16) rev += "0";
        return new Uint8Array(utf8ToBytes(rev));
    }

    async function m233CombinePost(
        cfg: unknown,
        dev: unknown,
        path: string,
        bodyObj: unknown,
        extraHeaders?: unknown,
    ) {
        const mc = CHANNEL_COMMON.m233;
        const cfgView = (cfg || {}) as Record<string, unknown>;
        const devView = (dev || {}) as Record<string, unknown>;
        const onlyId = String(devView.onlyId || "");
        const headers = Object.assign(
            {
                appKey: String(cfgView.app_key || "").trim(),
                cpId: String(cfgView.cp_id || "").trim() || mc.defaultCpId,
                gamePackageName: String(cfgView.package_name || "").trim(),
                selfPackageName: "com.meta.box",
                appVersionCode: "0",
                gameVersionCode: String(
                    cfgView.version_code !== undefined
                        ? cfgView.version_code
                        : mc.defaultVersionCode,
                ),
                sdkVersion: String(cfgView.mpg_sdk_version || mc.defaultMpgSdkVersion),
                onlyId,
                env: "system",
                metapaychannel: "",
                "Content-Type": "text/plain",
                "Ed-Version": mc.edVersion,
            },
            extraHeaders || {},
        );

        const plainBytes = new Uint8Array(utf8ToBytes(JSON.stringify(bodyObj || {})));
        const encryptedBody = base64EncodeBytes(
            aes128EcbEncrypt(plainBytes, m233EncryptKey(onlyId)),
        );
        const resp = await fetchDirect(mc.combineBaseUrl + path, "POST", headers, encryptedBody);
        if (isTransientHttpStatus(resp.statusCode)) {
            throw new Error("233 乐园服务暂时不可用 (HTTP " + resp.statusCode + ")");
        }
        const rawText = String(resp.body || "").trim();
        if (!rawText) throw new Error("233 乐园服务返回空响应 (HTTP " + resp.statusCode + ")");

        const edVer = (getHeader(resp.headers, "Ed-Version") as string).trim();
        let jsonText = rawText;
        if (edVer.toUpperCase() === mc.edVersion || !rawText.startsWith("{")) {
            try {
                const cipher = base64DecodeBytes(rawText);
                jsonText = bytesToUtf8(aes128EcbDecrypt(cipher, m233DecryptKey(onlyId)));
            } catch (_) {
                jsonText = rawText;
            }
        }
        const root = safeJsonParse(jsonText, null);
        if (!isPlainObject(root)) {
            throw new Error("233 乐园服务响应解析失败 (HTTP " + resp.statusCode + ")");
        }
        const code = Number(root && root.code !== undefined ? root.code : -1);
        if (code !== 200) {
            throw new Error(
                String((root && root.message) || "233 乐园校验失败 (code=" + code + ")"),
            );
        }
        if (!isPlainObject(root && root.data)) throw new Error("233 乐园服务响应缺少 data");
        return root.data;
    }

    function m233ParseAccount(data: Record<string, unknown>, fallbackCombineToken: unknown) {
        const myInfo = isPlainObject(data && data.myInfo)
            ? (data.myInfo as Record<string, unknown>)
            : null;
        const uuid = String((myInfo && myInfo.uuid) || (data && data.uuid) || "").trim();
        const sessionId = String((myInfo && myInfo.sessionId) || "").trim();
        const combineToken =
            String((data && data.combineToken) || "").trim() || String(fallbackCombineToken || "");
        const nickname = String((myInfo && myInfo.nickname) || "").trim();
        const isRealName = Boolean(myInfo && myInfo.bindIdCard === true);
        const age = Number((myInfo && myInfo.age) || 0) || 0;
        if (!uuid || !sessionId) throw new Error("233 乐园未返回有效会话凭据");
        return { uuid, combineToken, sessionId, nickname, isRealName, age };
    }

    async function m233ExchangeSsoToken(cfg: unknown, dev: unknown, authToken: unknown) {
        const data = await m233CombinePost(cfg, dev, CHANNEL_COMMON.m233.pathSsoCheck, {
            authToken,
        });
        return m233ParseAccount(data as Record<string, unknown>, "");
    }

    async function m233RefreshAccount(
        cfg: unknown,
        dev: unknown,
        uuid: unknown,
        combineToken: unknown,
        sessionId: unknown,
        diagOut: Record<string, unknown>,
    ) {
        if (combineToken) {
            try {
                const data = await m233CombinePost(
                    cfg,
                    dev,
                    CHANNEL_COMMON.m233.pathAccountCheck,
                    {},
                    {
                        uuid,
                        Authorization: combineToken,
                    },
                );
                return m233ParseAccount(data as Record<string, unknown>, combineToken);
            } catch (err) {
                if (!sessionId) throw err;
                // combine 已被明确拒绝但 sessionId 兜底：标记供
                // 调用方清死 combineToken，不被内部吞错洗白。
                const msg = formatErr(err);
                if (
                    diagOut &&
                    !(
                        !/401|402|身份验证失败|过期|失效|未登录|unauthorized|invalid.*token|token.*invalid/i.test(
                            msg,
                        ) && errLooksTransient(msg)
                    )
                ) {
                    diagOut.combineExplicit = true;
                }
            }
        }
        if (sessionId) {
            const data = await m233CombinePost(
                cfg,
                dev,
                CHANNEL_COMMON.m233.pathAccountCheck,
                {},
                {
                    uuid,
                    sessionId,
                },
            );
            return m233ParseAccount(data as Record<string, unknown>, combineToken);
        }
        throw new Error("233 乐园缺少续期凭据");
    }

    async function m233AppRequest(dev: unknown, path: unknown, bodyObj: unknown, opts: unknown) {
        const mc = CHANNEL_COMMON.m233;
        const devView = (dev || {}) as Record<string, unknown>;
        const optsView = (opts || {}) as Record<string, unknown>;
        const onlyId = String(devView.onlyId || "");
        if (!onlyId) throw new Error("233 乐园设备标识缺失");
        const encrypted = Boolean(optsView.encrypted);
        const headers = Object.assign(
            {
                uuid: "",
                onlyId,
                appVersionCode: mc.appVersionCode,
                channelId: "official",
                apkChannelId: "official",
                iosAndroid: "a",
                selfPackageName: "com.meta.box",
                supportAbi: "2",
                appAbi: "2",
                deviceBrand: String(devView.brand || "huawei"),
                deviceModel: String(devView.model || "ALN-AL00"),
                systemVersion: "13",
                systemVersionCode: "33",
                "Content-Type": encrypted ? "text/plain" : "application/json; charset=UTF-8",
                Accept: "application/json",
            },
            optsView.headers || {},
        );
        if (encrypted) (headers as Record<string, unknown>)["Ed-Version"] = mc.edVersion;

        const bodyText = JSON.stringify(bodyObj || {});
        const reqBody = encrypted
            ? base64EncodeBytes(
                  aes128EcbEncrypt(new Uint8Array(utf8ToBytes(bodyText)), m233EncryptKey(onlyId)),
              )
            : bodyText;
        const resp = await fetchDirect(mc.appApiBaseUrl + path, "POST", headers, reqBody);
        if (isTransientHttpStatus(resp.statusCode)) {
            throw new Error("233 乐园主服务暂时不可用 (HTTP " + resp.statusCode + ")");
        }
        const rawText = String(resp.body || "").trim();
        if (!rawText) throw new Error("233 乐园主服务返回空响应 (HTTP " + resp.statusCode + ")");

        const ct = (getHeader(resp.headers, "Content-Type") as string).toLowerCase();
        const edVer = (getHeader(resp.headers, "Ed-Version") as string).trim().toUpperCase();
        let jsonText = rawText;
        if (edVer === mc.edVersion || ct.indexOf("text/plain") === 0 || !rawText.startsWith("{")) {
            try {
                jsonText = bytesToUtf8(
                    aes128EcbDecrypt(base64DecodeBytes(rawText), m233DecryptKey(onlyId)),
                );
            } catch (_) {
                jsonText = rawText;
            }
        }
        const root = safeJsonParse(jsonText, null);
        if (!isPlainObject(root)) {
            throw new Error("233 乐园主服务响应解析失败 (HTTP " + resp.statusCode + ")");
        }
        return {
            code: Number(root && root.code !== undefined ? root.code : -1),
            message: String((root && root.message) || ""),
            data: root ? root.data : null,
            httpStatus: Number(resp.statusCode) || 0,
        };
    }

    async function m233AppPost(dev: unknown, path: unknown, bodyObj: unknown, opts: unknown) {
        const res = await m233AppRequest(dev, path, bodyObj, opts);
        if (res.code !== 200) {
            throw new Error(String(res.message || "请求失败") + " (code=" + res.code + ")");
        }
        return res.data;
    }

    function m233PngDims(b64: unknown) {
        try {
            // 只解头部：PNG 宽高在 IHDR（字节 16-23），取前 32 个
            // base64 字符（24 字节）足够，不整图解码大图片
            const head = String(b64 || "")
                .replace(/\s+/g, "")
                .slice(0, 32);
            const b = base64DecodeBytes(head);
            if (
                b.length >= 24 &&
                b[0] === 0x89 &&
                b[1] === 0x50 &&
                b[2] === 0x4e &&
                b[3] === 0x47
            ) {
                const w = ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0;
                const h = ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0;
                if (w > 0 && h > 0 && w <= 4096 && h <= 4096) return { width: w, height: h };
            }
        } catch (_) {}
        return { width: 0, height: 0 };
    }

    // 释放一次性 token 标记（与 30-state consumeSingleUseToken 同键
    // 公式）：失败可重试、短信成功后清残留，避免旧 token 必失效。
    Object.assign(ctx, {
        ensureM233Device,
        m233AppPost,
        m233AppRequest,
        m233CombinePost,
        m233DecryptKey,
        m233EncryptKey,
        m233ExchangeSsoToken,
        m233ParseAccount,
        m233PngDims,
        m233RefreshAccount,
    });
}
