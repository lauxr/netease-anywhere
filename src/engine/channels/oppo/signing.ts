import type { ChannelCtx } from "../types";
import { asJson } from "../types";
// OPPO channel section. Installed onto the shared channel context.
export function installOppoSigning(ctx: ChannelCtx) {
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
    let oppoRsqSeq = Math.floor(Date.now() / 1000) % 100000;

    function formatOppoDatePrefix() {
        const d = new Date();
        const p2 = (n: number) => (n < 10 ? "0" : "") + n;
        return (
            String(d.getFullYear()).slice(-2) +
            p2(d.getMonth() + 1) +
            p2(d.getDate()) +
            p2(d.getHours())
        );
    }

    function ensureOppoDevice(state: unknown, gameId: string, deviceIdOverride: unknown) {
        const gs = getGameState(state, gameId);
        const prev = isPlainObject(gs.devices.oppo) ? gs.devices.oppo : {};
        const guidUuid =
            typeof prev.guidUuid === "string" && prev.guidUuid ? prev.guidUuid : randomHex(32);
        // 已持久化的 vaid 原样保留（其前缀含生成时刻的日期小时，绝不按当前
        // 时间重算，否则设备标识每小时漂移）；仅首次生成时拼前缀。
        const vaid =
            typeof prev.vaid === "string" && prev.vaid
                ? prev.vaid
                : formatOppoDatePrefix() + guidUuid.slice(0, 32);
        const qrDeviceId =
            typeof prev.qrDeviceId === "string" && prev.qrDeviceId
                ? prev.qrDeviceId
                : randomHex(32);
        const udid = typeof prev.udid === "string" && prev.udid ? prev.udid : randomHex(32);
        const devId =
            typeof deviceIdOverride === "string" && deviceIdOverride
                ? deviceIdOverride
                : String(prev.deviceId || "");
        const changed =
            !prev.guidUuid ||
            !prev.vaid ||
            !prev.udid ||
            !prev.qrDeviceId ||
            devId !== String(prev.deviceId || "");
        const dev = {
            guidUuid,
            vaid,
            udid,
            deviceId: devId,
            qrDeviceId,
            guid: CHANNEL_COMMON.oppo.pkgHost + guidUuid,
        };
        if (changed) {
            gs.devices.oppo = { guidUuid, vaid, udid, deviceId: devId, qrDeviceId };
            saveState(state);
        }
        return dev;
    }

    function oppoBuildVipHeaders(dev: unknown) {
        const devView = (dev || {}) as Record<string, unknown>;
        const oc = CHANNEL_COMMON.oppo;
        const rawXDevice = { wd: 1600, ht: 900, devicetype: "Mobile" };
        const rawXApp = {
            ucVersion: 0,
            ucPackage: "",
            acVersion: 200202,
            acPackage: asJson(oc).pkgAccountSdk,
            payVersion: 0,
            appPackage: asJson(oc).pkgHost,
            deviceId: devView.deviceId,
            appVersion: asJson(oc).appVersion,
            instantVersion: "",
            hostPackage: asJson(oc).pkgHost,
            hostVersion: asJson(oc).appVersion,
            fromHT: "true",
            overseaClient: "false",
            foldMode: "",
        };
        const rawXContext = {
            country: "CN",
            maskRegion: "CN",
            timeZone: "Asia/Shanghai",
            locale: "zh_CN",
        };
        const rawXSdk = {
            sdkName: "UCBasic",
            sdkBuildTime: "2024-01-16 14:58:22",
            sdkVersionName: "2.0.8",
            headerRevisedVersion: 1,
        };
        const rawXSys = {
            romVersion: "0",
            osVersion: "12.0.0",
            androidVersion: "31",
            osVersionCode: "31",
            osBuildTime: 1752315442000,
            uid: "0",
            utype: "P",
            betaEnv: false,
            rpname: "dipper",
            rotaver: "0",
            guid: devView.guid,
        };
        const rawXSystem = {
            uid: "0",
            usn: "",
            utype: "P",
            rpname: "dipper",
            rotaver: "0",
        };
        const rawXDeviceInfo = {
            model: "MI",
            ht: 900,
            wd: 1600,
            brand: "Xiaomi",
            hardwareType: "Mobile",
            nfc: false,
            lsd: false,
        };
        const emptySec = JSON.stringify({
            imei: "",
            imei1: "",
            mac: "",
            serialNum: "",
            serial: "",
            wifissid: "",
            hasPermission: false,
            deviceName: "",
            marketName: "",
        });
        return {
            "Ext-App": "/" + asJson(oc).appVersionStr + "/" + asJson(oc).pkgHost,
            "Ext-Instant-Version": "",
            "Ext-Mobile": "//" + devView.deviceId + "/1/CN",
            "Ext-System": "MI/12.0.0/2/Xiaomi//CHINA+MOBILE/200202/",
            "X-APP": quoteStrict(JSON.stringify(rawXApp)),
            "X-BIZ-PACKAGE": asJson(oc).pkgHost,
            "X-BIZ-VERSION": "2.1.27_efe796d_250819_outgoing_dom",
            "X-BusinessSystem": "other",
            "X-Client-Country": "CN",
            "X-Client-Device": devView.deviceId,
            "X-Client-GUID": devView.guid,
            "X-Client-HTOSVersion": "0",
            "X-Client-Locale": "zh_CN",
            "X-Client-Timezone": "Asia/Shanghai",
            "X-Client-package": asJson(oc).pkgAccountSdk,
            "X-Context": quoteStrict(JSON.stringify(rawXContext)),
            "X-Device": base64EncodeUtf8(JSON.stringify(rawXDevice)),
            "X-Device-Info": quoteStrict(JSON.stringify(rawXDeviceInfo)),
            "X-From-HT": "true",
            "X-Op-Upgrade": "true",
            "X-SDK": quoteStrict(JSON.stringify(rawXSdk)),
            "X-SDK-TYPE": "open",
            "X-SDK-VERSION": "2.2.2",
            "X-Safety": emptySec,
            "X-Security": emptySec,
            "X-Sys": quoteStrict(JSON.stringify(rawXSys)),
            "X-Sys-TalkBackState": "false",
            "X-System": base64EncodeUtf8(JSON.stringify(rawXSystem)),
            "accept-language": "zh-CN",
        };
    }

    function oppoBuildEnvParamMinimal() {
        const nowMs = Date.now();
        const upMs = secureRandomInt(7200000) + 600000;
        const payload = {
            SysInfo: {
                osVersion: "V10.0.11.0",
                romVersion: "V417IR release-keys",
                apiVersion: 31,
                secVersion: "2018-10-01",
                bootloaderVersion: "unknown",
                usbStatus: false,
                curTime: nowMs,
                upTime: upMs,
                activeTime: upMs,
            },
            DevInfo: {
                buildID: "1.0.0.0",
                model: "MI",
                product: "dipper",
                brand: "Xiaomi",
                hwName: "Xiaomi",
                platform: "phone",
            },
            NetInfo: {
                networkType: "",
                cellIP: "",
                isVpn: false,
                vpnIP: "",
            },
            EnvInfo: {
                isRoot: false,
                isVirtual: false,
                vmApp: "",
                hookFrame: false,
                hookMethods: false,
                isFileExist: false,
                OSisDebuggable: false,
                roSecure: 1,
            },
            HardInfo: {
                screenSize: "1600,900",
                screenDpi: 240,
                cpuID: "fp asimd aes pmull sha1 sha2 crc32 atomics,ARMv8 processor rev 1 (aarch64),8,placeholder,null",
                cpuType: "arm64-v8a,armeabi-v7a,armeabi",
                btName: "NOP",
                btMac: null,
            },
            OtherInfo: {
                batteryStatus: "charging",
                batteryPresent: true,
                batteryHealth: 2,
                sdkVersion: "1.1.0",
            },
        };
        return quoteStrict(JSON.stringify(payload));
    }

    function oppoBuildEnvInfoPkg(deviceId: unknown) {
        const oc = CHANNEL_COMMON.oppo;
        return JSON.stringify({
            appId: asJson(oc).appId,
            deviceId: String(deviceId || ""),
            envParam: oppoBuildEnvParamMinimal(),
            pkgName: asJson(oc).pkgAccountSdk,
            pkgNameSign: asJson(oc).pkgNameSign,
        });
    }

    function oppoJavaValueToString(value: unknown): string {
        if (value === null || value === undefined) return "null";
        if (typeof value === "boolean") return value ? "true" : "false";
        if (Array.isArray(value)) return "[" + value.map(oppoJavaValueToString).join(", ") + "]";
        if (isPlainObject(value)) {
            const keys = Object.keys(value).sort();
            return (
                "{" +
                keys
                    .map(
                        (k) =>
                            oppoJavaValueToString(k) +
                            "=" +
                            oppoJavaValueToString((value as Record<string, unknown>)[k]),
                    )
                    .join(", ") +
                "}"
            );
        }
        return String(value);
    }

    function oppoSignOpenAccount(fields: Record<string, unknown>) {
        const parts: string[] = [];
        for (const name of Object.keys(fields || {})) {
            const value = fields[name];
            if (name === "sign" || value === null || value === undefined) continue;
            if (typeof value === "string" && !value.trim()) continue;
            if (Array.isArray(value) && value.length === 0) continue;
            if (isPlainObject(value) && Object.keys(value).length === 0) continue;
            parts.push(name + "=" + oppoJavaValueToString(value) + "&");
        }
        parts.sort((a, b) => {
            const al = a.toLowerCase();
            const bl = b.toLowerCase();
            return al < bl ? -1 : al > bl ? 1 : 0;
        });
        const src = parts.join("");
        const withKey =
            !src || src.endsWith("&")
                ? src + "key=" + CHANNEL_COMMON.oppo.bizkSecret
                : src + "&key=" + CHANNEL_COMMON.oppo.bizkSecret;
        return md5Hex(withKey);
    }

    async function oppoPostOpenAccount(
        baseUrl: string,
        pathStr: string,
        dev: unknown,
        payloadFields: unknown,
        extraHeaders?: unknown,
    ) {
        const headers = oppoBuildVipHeaders(dev) as Record<string, unknown>;
        headers.is_open_account = "true";
        headers.Accept = "application/json";
        headers["X-Protocol-Ver"] = "3.0";
        headers["X-Protocol-Version"] = "3.0";
        headers["Content-Type"] = "application/json; charset=UTF-8";
        for (const drop of [
            "X-Key",
            "X-I-V",
            "X-Security",
            "X-Safety",
            "X-Protocol",
            "X-Session-Ticket",
        ]) {
            delete headers[drop];
        }
        if (isPlainObject(extraHeaders)) Object.assign(headers, extraHeaders);
        const url = baseUrl.replace(/\/+$/, "") + "/" + pathStr.replace(/^\/+/, "");
        const resp = await fetchDirect(url, "POST", headers, JSON.stringify(payloadFields));
        const out = jsonObj(resp.body);
        if (isPlainObject(out) && out.__httpStatus === undefined)
            out.__httpStatus = Number(resp.statusCode) || 0;
        return out;
    }

    async function oppoBuildVerifyUrl(dev: Record<string, unknown>, param: unknown) {
        const oc = CHANNEL_COMMON.oppo;
        const p = isPlainObject(param) ? param : {};
        const fields: Record<string, unknown> = {
            mspBizK: asJson(oc).bizk,
            mspBizSec: String(p.bizs || ""),
            appId: String(p.appId || "") || "3574817",
            ssoId: "",
            businessId: String(p.businessId || ""),
            deviceId: "",
            userToken: "",
            processToken: String(p.processToken || ""),
            captchaCode: "",
            envParam: oppoBuildEnvParamMinimal(),
            isBiometricClear: true,
            isLockScreenClear: false,
            validateSdkVersion: "2.2.1",
            duid: dev.guid,
            source: "app",
            bizk: asJson(oc).bizk,
            timestamp: Date.now(),
        };
        fields.sign = oppoSignOpenAccount(fields);
        const resp = await oppoPostOpenAccount(
            String(asJson(oc).authVerifyBase),
            "api/v2/business/authentication/auth",
            dev,
            fields,
            {
                "X-Sys-TalkBackState": "false",
                "X-BusinessSystem": "other",
                "X-Client-package": asJson(oc).pkgHost,
                "Ext-Mobile": "///1/CN",
                "X-Client-DUID": dev.guid,
            },
        );
        const data = isPlainObject(resp.data)
            ? resp.data
            : isPlainObject(resp.result)
              ? resp.result
              : {};
        const verifyUrl = safeHostUrl(data.verificationUrl || "", ["heytap.com", "heytapmobi.com"]);
        if (!verifyUrl) throw new Error("OPPO 获取安全校验页地址失败");
        return verifyUrl;
    }

    async function oppoAuthorizeOpenAccount(dev: Record<string, unknown>, idToken: unknown) {
        const oc = CHANNEL_COMMON.oppo;
        const fields: Record<string, unknown> = {
            bizk: asJson(oc).bizk,
            timestamp: Date.now(),
            envInfo: oppoBuildEnvInfoPkg(dev.deviceId),
            accountIdToken: String(idToken),
            bizAppKey: asJson(oc).bizAppKey,
        };
        fields.sign = oppoSignOpenAccount(fields);
        return oppoPostOpenAccount(
            String(asJson(oc).openAccountBase),
            "api/authorize",
            dev,
            fields,
        );
    }

    async function oppoRefreshOpenAccount(
        dev: Record<string, unknown>,
        loginResp: Record<string, unknown>,
    ) {
        const oc = CHANNEL_COMMON.oppo;
        const accountToken = isPlainObject(loginResp.accountToken) ? loginResp.accountToken : {};
        const secMap = isPlainObject(loginResp.secondaryTokenMap)
            ? loginResp.secondaryTokenMap
            : null;
        const hostSec =
            secMap && secMap[String(asJson(oc).pkgHost)]
                ? String(secMap[String(asJson(oc).pkgHost)])
                : "";
        const pkgSignMap = hostSec ? { [String(asJson(oc).pkgHost)]: hostSec } : null;
        const fields: Record<string, unknown> = {
            bizk: asJson(oc).bizk,
            timestamp: Date.now(),
            refreshToken: String(accountToken.refreshToken || ""),
            ssoid: String(loginResp.ssoid || ""),
            primaryToken: String(loginResp.primaryToken || ""),
            packageSignMap: pkgSignMap,
            refreshTicket: String(loginResp.refreshTicket || ""),
            envInfo: oppoBuildEnvInfoPkg(dev.deviceId),
            accessToken: String(accountToken.accessToken || ""),
        };
        fields.sign = oppoSignOpenAccount(fields);
        return oppoPostOpenAccount(
            String(asJson(oc).openAccountBase),
            "api/token/refresh",
            dev,
            fields,
        );
    }

    function oppoPickSecondaryToken(cred: Record<string, unknown>) {
        const oc = CHANNEL_COMMON.oppo;
        const lr = isPlainObject(cred && cred.loginResp)
            ? (cred.loginResp as Record<string, unknown>)
            : null;
        const sec1 =
            lr && isPlainObject(lr.secondaryTokenMap)
                ? (lr.secondaryTokenMap as Record<string, unknown>)
                : null;
        const sec2 = isPlainObject(cred && cred.secondaryTokenMap)
            ? (cred.secondaryTokenMap as Record<string, unknown>)
            : null;
        if (sec1 && sec1[String(asJson(oc).pkgHost)])
            return String(sec1[String(asJson(oc).pkgHost)]);
        if (sec2 && sec2[String(asJson(oc).pkgHost)])
            return String(sec2[String(asJson(oc).pkgHost)]);
        for (const m of [sec1, sec2]) {
            if (!m) continue;
            const keys = Object.keys(m);
            if (keys.length === 1 && m[keys[0]]) return String(m[keys[0]]);
        }
        return "";
    }

    function oppoBuildGameSdkHeaders(
        pathStr: unknown,
        queryStr: unknown,
        fullUrl: unknown,
        dev: unknown,
        sdkVer: string,
    ) {
        const devView = (dev || {}) as Record<string, unknown>;
        const oc = CHANNEL_COMMON.oppo;
        const ua = quoteStrict("Xiaomi/M2102K1AC/32/12/unknown/" + sdkVer + "/2401/" + sdkVer);
        const ocs = quoteStrict("Xiaomi/M2102K1AC/32/12/unknown/" + sdkVer + "/unknown/" + sdkVer);
        const tMs = String(Date.now());
        const deviceIdHdr = "///" + devView.vaid;
        const prefix =
            String(asJson(oc).sign2Oak) +
            String(asJson(oc).sign2Salt) +
            ocs +
            tMs +
            deviceIdHdr +
            pathStr +
            queryStr;
        const sign = md5Hex(prefix + String(prefix.length) + asJson(oc).rsaBlobStoreNew);
        oppoRsqSeq += 1;
        return {
            Accept: "application/json; charset=UTF-8",
            "User-Agent": ua,
            t: tMs,
            id: deviceIdHdr,
            udid: devView.udid,
            oaid: "",
            vaid: devView.vaid,
            MkMixId: "",
            ocs,
            ch: "2401",
            oak: asJson(oc).sign2Oak,
            locale: "-;cn",
            rom: "unknown",
            pid: "1001",
            country: "CN",
            sdkversion: String(sdkVer),
            sdkType: "0",
            net: "wifi",
            sign,
            appversion: "2.0.15",
            appid: "OPPO#1001#CN",
            ouidStatus: "false",
            clientTime: tMs,
            ct: tMs,
            h: "900",
            w: "1600",
            rsq: String(oppoRsqSeq),
            extOriginalUrl: fullUrl,
        };
    }

    async function oppoCallGameSdkLogin(
        pkgName: unknown,
        secondaryToken: unknown,
        dev: unknown,
        sdkVer: unknown,
    ) {
        const pathStr = "/gamesdk/v2/user/login";
        const queryStr = encodeForm({ adId: "", pkgName, token: secondaryToken });
        const fullUrl = CHANNEL_COMMON.oppo.gameSdkBase + pathStr + "?" + queryStr;
        const resp = await fetchDirect(
            fullUrl,
            "GET",
            oppoBuildGameSdkHeaders(pathStr, queryStr, fullUrl, dev, String(sdkVer)),
        );
        if (Number(resp.statusCode) !== 200)
            throw new Error("OPPO GameSDK user/login HTTP " + resp.statusCode);
        const j = jsonObj(resp.body);
        const userDto = isPlainObject(j.userDto)
            ? j.userDto
            : isPlainObject(j.user_dto)
              ? j.user_dto
              : {};
        const rawAccounts = Array.isArray(j.gameAccounts)
            ? j.gameAccounts
            : Array.isArray(j.game_accounts)
              ? j.game_accounts
              : [];
        return {
            code: String(j.code !== undefined && j.code !== null ? j.code : ""),
            msg: String(j.msg || ""),
            ticket: String(j.ticket || ""),
            userName: String(userDto.userName || userDto.user_name || ""),
            age: Number(userDto.age || 0) || 0,
            fallbackAccounts: rawAccounts
                .map((a) => ({
                    accountId: String(a.id || a.accountId || ""),
                    accountName: String(a.accountName || a.account_name || ""),
                    roleName: "",
                    loginTime: 0,
                }))
                .filter((a) => a.accountId),
        };
    }

    async function oppoCallGameSdkLatestRole(
        pkgName: unknown,
        secondaryToken: unknown,
        dev: unknown,
        sdkVer: unknown,
    ) {
        const pathStr = "/gamesdk/v2/user/account-latest-role";
        const queryStr = encodeForm({ pkgName, token: secondaryToken });
        const fullUrl = CHANNEL_COMMON.oppo.gameSdkBase + pathStr + "?" + queryStr;
        const resp = await fetchDirect(
            fullUrl,
            "GET",
            oppoBuildGameSdkHeaders(pathStr, queryStr, fullUrl, dev, String(sdkVer)),
        );
        if (Number(resp.statusCode) !== 200)
            throw new Error("OPPO GameSDK latest-role HTTP " + resp.statusCode);
        const j = jsonObj(resp.body);
        const rawList = Array.isArray(j.accountMsgDtoList)
            ? j.accountMsgDtoList
            : Array.isArray(j.account_msg_dto_list)
              ? j.account_msg_dto_list
              : [];
        const accounts = rawList
            .map((a) => ({
                accountId: String(a.accountId || a.account_id || a.id || ""),
                accountName: String(a.accountName || a.account_name || ""),
                roleName: String(a.roleName || a.role_name || ""),
                loginTime: Number(a.loginTime || a.login_time || 0) || 0,
            }))
            .filter((a) => a.accountId);
        return {
            code: String(j.code !== undefined && j.code !== null ? j.code : ""),
            msg: String(j.msg || ""),
            accounts,
        };
    }

    function oppoFormatRoleAccounts(accounts: unknown) {
        const arr: unknown[] = [];
        const map: Record<string, unknown> = {};
        const usedLabels: Record<string, unknown> = {};
        let guIndex = 0;
        for (const a of (accounts as Record<string, unknown>[]) || []) {
            let base = "";
            if (a.accountName && String(a.accountName).indexOf("GU") === 0) {
                guIndex += 1;
                base = a.roleName
                    ? "默认账号" + guIndex + " (" + a.roleName + ")"
                    : "默认账号" + guIndex;
            } else if (a.accountName) {
                base = String(a.accountName);
            } else if (a.roleName) {
                base = String(a.roleName);
            } else {
                base = String(a.accountId);
            }
            const label = usedLabels[base] ? base + " (" + a.accountId + ")" : base;
            usedLabels[label] = 1;
            map[String(a.accountId)] = label;
            arr.push({ subOpenId: a.accountId, nickName: label });
        }
        return { subAccounts: arr, labelMap: map };
    }

    Object.assign(ctx, {
        formatOppoDatePrefix,
        ensureOppoDevice,
        oppoJavaValueToString,
        oppoBuildEnvParamMinimal,
        oppoBuildEnvInfoPkg,
        oppoSignOpenAccount,
        oppoBuildGameSdkHeaders,
        oppoBuildVipHeaders,
        oppoPostOpenAccount,
        oppoPickSecondaryToken,
        oppoAuthorizeOpenAccount,
        oppoRefreshOpenAccount,
        oppoCallGameSdkLogin,
        oppoCallGameSdkLatestRole,
        oppoFormatRoleAccounts,
        oppoBuildVerifyUrl,
    });
}
