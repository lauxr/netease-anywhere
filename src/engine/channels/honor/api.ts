import type { ChannelCtx, JsonObject } from "../types";
import { asJson } from "../types";
// Channel section installed onto the shared factory context.
export function installHonorApi(ctx: ChannelCtx) {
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
    function ensureHonorDevice(state: unknown, gameId: string) {
        const gs = getGameState(state, gameId);
        if (!isPlainObject(gs.devices.honor) || !gs.devices.honor.accountDeviceId) {
            gs.devices.honor = {
                accountDeviceId: randomUuid(),
                deviceId: randomHex(64),
                brand: "HONOR",
                manufacturer: "HONOR",
                phoneType: "PGT-AN10",
                androidVersion: "13",
            };
            saveState(state);
        }
        return gs.devices.honor;
    }

    async function honorAccountPost(
        site: unknown,
        svcIdx: unknown,
        path: unknown,
        body: unknown,
        ctype: unknown,
        dev: Record<string, unknown>,
        jar: unknown,
        extraQuery: unknown,
        gameHeaders: unknown,
    ) {
        const hc = CHANNEL_COMMON.honor;
        const hosts = asJson(hc.sites)[String(site)] || asJson(hc.sites)["1"];
        const q = Object.assign(
            {
                Version: hc.ifaceVer,
                cVersion: "HiHonorID_" + hc.accountVer,
                blackScreen: "0",
                appBrand: "HONOR",
                ctrID: hwCtrId(),
            },
            extraQuery || {},
        );
        const headers = Object.assign(
            {
                "Content-Type": ctype || "application/x-www-form-urlencoded; charset=UTF-8",
                "x-apk-version": hc.accountVer,
                PKG: hc.accountAppId,
                UUID: dev.accountDeviceId,
            },
            gameHeaders ? gameHeaders : { Authorization: String(Date.now()) },
        );
        const ck = serializeCookies(jar);
        if (ck) headers.Cookie = ck;
        const url = "https://" + (hosts as string[])[Number(svcIdx)] + path + "?" + encodeForm(q);
        const resp = await fetchDirect(url, "POST", headers, body);
        return {
            statusCode: Number(resp.statusCode),
            body: resp.body || "",
            cookies: mergeSetCookies(jar, resp.headers),
        };
    }

    function honorTerminalInfo(cfg: unknown, dev: unknown, openId: unknown, token: unknown) {
        const hc = CHANNEL_COMMON.honor;
        const cfgView = (cfg || {}) as Record<string, unknown>;
        const devView = (dev || {}) as Record<string, unknown>;
        return {
            openId: openId || "",
            accessToken: token || "",
            randomId: devView.deviceId,
            chId: hc.chId,
            pName: cfgView.package_name,
            apkVer: hc.apkVer,
            apkVerName: hc.apkVerName,
            hman: devView.brand,
            htype: devView.phoneType,
            osVer: devView.androidVersion,
            language: "zh_CN",
        };
    }

    function parseHonorGameSession(data: Record<string, unknown>) {
        if (!isPlainObject(data)) return null;
        if (
            data.errorCode !== undefined &&
            data.errorCode !== null &&
            String(data.errorCode) !== "0"
        )
            return null;
        const wrap = data.loginData || data.data || {};
        if (!isPlainObject(wrap)) return null;
        if (
            wrap.errorCode !== undefined &&
            wrap.errorCode !== null &&
            String(wrap.errorCode) !== "0"
        )
            return null;
        const ld = isPlainObject(wrap.data) ? wrap.data : wrap;
        const ut = ld.unionToken;
        if (!isPlainObject(ut) || !ut.openId || !ut.token) return null;
        return { unionToken: ut, displayName: String(ld.displayName || "") };
    }

    async function honorExchangeOAuthCode(
        cfg: Record<string, unknown>,
        cred: Record<string, unknown>,
        dev: Record<string, unknown>,
        diagOut: Record<string, unknown>,
        grantPermission: unknown,
    ) {
        const st = cred.serviceToken as string;
        if (!st || st.length < 20) {
            if (diagOut) diagOut.detail = "empty_st";
            return "";
        }
        const transformed = st.slice(0, 20) + sha256Hex(st + ":" + cfg.package_name);
        const form: Record<string, unknown> = {
            grant_type: "service_token",
            service_token: transformed,
            scope: "openid",
            device_type: "6",
            package_name: cfg.package_name,
            siteId: String(cred.siteId || "1"),
            device_id: dev.accountDeviceId,
            need_code: "true",
            app_version: "",
            client_id: cfg.app_id,
        };
        if (grantPermission) form.isPermissionGranted = "1";
        let res;
        try {
            res = await honorAccountPost(
                cred.siteId || "1",
                2,
                "/oauth2/v3/silent_token",
                encodeForm(form),
                "application/x-www-form-urlencoded; charset=UTF-8",
                dev,
                {},
                { client_id: cfg.app_id },
                { PKG: cfg.package_name, APPID: cfg.app_id, UID: cred.userId || "" },
            );
        } catch (err) {
            if (diagOut && errLooksTransient(err)) diagOut.transient = true;
            if (diagOut) diagOut.detail = "network";
            return "";
        }
        let d: JsonObject = {};
        try {
            d = jsonObj(res.body);
        } catch (_) {}
        if (d.code) return String(d.code);
        if (diagOut) {
            if (isTransientHttpStatus(res.statusCode)) diagOut.transient = true;
            diagOut.error = d.error !== undefined && d.error !== null ? String(d.error) : "";
            diagOut.subError =
                d.sub_error !== undefined && d.sub_error !== null ? String(d.sub_error) : "";
            const parts: unknown[] = [];
            if (diagOut.subError) parts.push("sub=" + diagOut.subError);
            if (diagOut.error) parts.push("err=" + diagOut.error);
            if (d.error_description) parts.push(String(d.error_description).slice(0, 60));
            if (parts.length === 0) parts.push("http=" + res.statusCode);
            diagOut.detail = parts.join(" ");
        }
        return "";
    }

    async function honorAggregateLogin(
        cfg: Record<string, unknown>,
        oauthCode: unknown,
        dev: Record<string, unknown>,
        diagOut: Record<string, unknown>,
    ) {
        const hc = CHANNEL_COMMON.honor;
        let resp;
        try {
            resp = await fetchDirect(
                hc.gameCenterApi + "/game/union/sdk/v1/aggregate/login",
                "POST",
                {
                    apkVer: String(hc.apkVer),
                    "core-version": String(hc.coreVer),
                    "Area-Id": hc.areaId,
                    "sdk-version": String(hc.coreVer),
                    "x-uuid": dev.deviceId,
                    "Content-Type": "application/json",
                },
                JSON.stringify({
                    amsPackageName: hc.amsPkg,
                    appId: cfg.app_id,
                    oauthCode,
                    realNameAuthMode: 0,
                    scene: 0,
                    trackingStr: "",
                    tInfo: honorTerminalInfo(cfg, dev, "", ""),
                }),
            );
        } catch (err) {
            if (diagOut && errLooksTransient(err)) diagOut.transient = true;
            return null;
        }
        let d: JsonObject = {};
        try {
            d = jsonObj(resp.body);
        } catch (_) {}
        const session = parseHonorGameSession(d);
        if (!session && diagOut && isTransientHttpStatus(resp.statusCode)) diagOut.transient = true;
        return session;
    }

    async function honorConfigLogin(
        cfg: unknown,
        openId: unknown,
        token: string,
        dev: Record<string, unknown>,
        diagOut: Record<string, unknown>,
    ) {
        const hc = CHANNEL_COMMON.honor;
        let resp;
        try {
            resp = await fetchDirect(
                hc.gameCenterApi + "/game/union/sdk/v1/aggregate/configLogin",
                "POST",
                {
                    apkVer: String(hc.apkVer),
                    "core-version": String(hc.coreVer),
                    "Area-Id": hc.areaId,
                    "sdk-version": String(hc.coreVer),
                    "x-uuid": dev.deviceId,
                    "Content-Type": "application/json",
                },
                JSON.stringify({
                    amsPackageName: hc.amsPkg,
                    appVersionCode: 0,
                    realNameAuthMode: 0,
                    scene: 0,
                    trackingStr: "",
                    tInfo: honorTerminalInfo(cfg, dev, openId, token),
                }),
            );
        } catch (err) {
            if (diagOut && errLooksTransient(err)) diagOut.transient = true;
            return null;
        }
        let d: JsonObject = {};
        try {
            d = jsonObj(resp.body);
        } catch (_) {}
        const session = parseHonorGameSession(d);
        if (!session && diagOut && isTransientHttpStatus(resp.statusCode)) diagOut.transient = true;
        return session;
    }
    Object.assign(ctx, {
        ensureHonorDevice,
        honorAccountPost,
        honorAggregateLogin,
        honorConfigLogin,
        honorExchangeOAuthCode,
        honorTerminalInfo,
        parseHonorGameSession,
    });
}
