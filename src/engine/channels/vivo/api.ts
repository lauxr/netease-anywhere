import * as z from "zod/mini";
import type { ChannelCtx, JsonView } from "../types";
import { asJson } from "../types";
// Channel section installed onto the shared factory context.
export function installVivoApi(ctx: ChannelCtx) {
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
    function vivoSleep(ms: unknown) {
        if (typeof setTimeout !== "function") return Promise.resolve();
        return new Promise((resolve) => setTimeout(resolve, Number(ms) || 0));
    }

    async function vivoFetchSubAccounts(cfg: unknown, cookies: unknown) {
        const url =
            CHANNEL_COMMON.vivo.getBaseUrl +
            "?gamePackage=" +
            quoteStrict((cfg as Record<string, unknown>).package_name);
        const resp = await fetchDirect(url, "GET", {
            Cookie: serializeCookies(cookies),
            "User-Agent": CHANNEL_COMMON.vivo.ua,
        });
        const newCookies = mergeSetCookies(cookies, resp.headers);
        let d: JsonView = {};
        try {
            d = jsonObj(resp.body);
        } catch (_) {}
        if (!z.looseObject({ code: z.literal(0), data: z.looseObject({}) }).safeParse(d).success) {
            return {
                ok: false,
                cookies: newCookies,
                code: d.code !== undefined ? d.code : null,
                msg: String(d.msg || ""),
                http: Number(resp.statusCode) || 0,
            };
        }
        return { ok: true, data: d.data, cookies: newCookies };
    }

    // 仅瞬时失败才值得重试：HTTP 408/429/5xx、网络异常、响应
    // 解析失败（无 code）、繁忙类文案，以及登录刚完成时小号列表
    // 尚未同步的空列表。明确业务拒绝（非零 code）重试无益，直接
    // 返回让调用方报错/走人工重试，不白等一轮。
    function vivoResultTransient(res: Record<string, unknown>) {
        if (!res) return true;
        if (res.ok) {
            return !(
                Array.isArray(res.data && asJson(res.data).subAccounts) &&
                (asJson(res.data).subAccounts as unknown[]).length > 0
            );
        }
        if (isTransientHttpStatus(res.http)) return true;
        if (res.code === null || res.code === undefined || res.code === "") return true;
        return errLooksTransient(res.msg);
    }

    async function vivoFetchSubAccountsWithRetry(cfg: unknown, cookies: unknown) {
        let curCookies = Object.assign({}, cookies || {});
        /** @type {any} */
        let last: Record<string, unknown> = {
            ok: false,
            cookies: curCookies,
            code: null,
            msg: "",
            http: 0,
        };
        for (let attempt = 0; attempt < 2; attempt++) {
            if (attempt > 0) await vivoSleep(500);
            try {
                const res = await vivoFetchSubAccounts(cfg, curCookies);
                curCookies = res.cookies || curCookies;
                if (
                    res.ok &&
                    Array.isArray(asJson(res.data).subAccounts) &&
                    (asJson(res.data).subAccounts as unknown[]).length > 0
                ) {
                    return res;
                }
                last = res;
                if (!vivoResultTransient(res)) break;
            } catch (e) {
                last = {
                    ok: false,
                    cookies: curCookies,
                    code: "ERR",
                    msg: String((e && asJson(e).message) || e || ""),
                    http: 0,
                };
                if (!errLooksTransient(e)) break;
            }
        }
        return last;
    }

    function vivoRetryHtml(nextRetry: unknown) {
        const n = Number(nextRetry) || 1;
        return (
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
            '<meta name="viewport" content="width=device-width,initial-scale=1">' +
            "<title>正在同步 VIVO 登录状态</title>" +
            "<style>body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;text-align:center;padding:48px 20px;color:#333;background:#f8f9fb}p{color:#666;font-size:14px}</style>" +
            "</head><body><h3>正在同步 VIVO 登录状态…</h3><p>第 " +
            n +
            " 次自动重试，请稍候</p>" +
            "<script>setTimeout(function(){" +
            'var u=location.href.split("#")[0].replace(/([?&])_vretry=\\d+&?/g,"$1").replace(/[?&]$/,"");' +
            'location.replace(u+(u.indexOf("?")>=0?"&":"?")+"_vretry=' +
            n +
            '");' +
            "},900);</script></body></html>"
        );
    }

    function vivoFailHtml(gid: string, info: Record<string, unknown>) {
        const panelUrl = PANEL_BASE + "?game=" + encodeURIComponent(gid);
        const detailParts: unknown[] = [];
        if (info && info.http) detailParts.push("HTTP " + info.http);
        if (info && info.code !== null && info.code !== undefined)
            detailParts.push("code=" + info.code);
        if (info && info.msg) detailParts.push(info.msg);
        const detailText = detailParts.length ? detailParts.join(" / ") : "未获取到小号列表";
        return (
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
            '<meta name="viewport" content="width=device-width,initial-scale=1">' +
            "<title>VIVO 拉取小号失败</title>" +
            "<style>body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;text-align:center;padding:40px 20px;color:#333;background:#f8f9fb}" +
            ".detail{color:#666;font-size:13px;margin:10px 0 22px;word-break:break-all}" +
            ".btns{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}" +
            "a,button{display:inline-block;padding:10px 18px;border-radius:10px;font-size:15px;text-decoration:none;border:none;cursor:pointer}" +
            ".btn-retry{background:#007aff;color:#fff}.btn-back{background:#e5e7eb;color:#111}</style>" +
            "</head><body><h3>VIVO 登录回调成功但拉取小号失败</h3>" +
            '<div class="detail">' +
            escapeXml(detailText) +
            "</div>" +
            '<div class="btns">' +
            "<button class=\"btn-retry\" onclick=\"var u=location.href.split('#')[0].replace(/([?&])_vretry=\\d+&?/g,'$1').replace(/[?&]$/,'');location.replace(u);\">重新拉取</button>" +
            '<a class="btn-back" href="' +
            escapeXml(panelUrl) +
            '">返回控制面板</a>' +
            "</div></body></html>"
        );
    }

    async function vivoUseSubAccount(cfg: unknown, cookies: unknown, subOpenId: unknown) {
        const resp = await fetchDirect(
            CHANNEL_COMMON.vivo.useUrl,
            "POST",
            {
                "Content-Type": "application/x-www-form-urlencoded",
                Cookie: serializeCookies(cookies),
                "User-Agent": CHANNEL_COMMON.vivo.ua,
            },
            encodeForm({
                noLoading: "true",
                subOpenId,
                gamePackage: (cfg as Record<string, unknown>).package_name,
            }),
        );
        const newCookies = mergeSetCookies(cookies, resp.headers);
        let d: JsonView = {};
        try {
            d = jsonObj(resp.body);
        } catch (_) {}
        if (d.code !== 0 || !d.data) {
            return {
                ok: false,
                cookies: newCookies,
                http: Number(resp.statusCode) || 0,
                code: d.code,
                msg: String(d.msg || ""),
            };
        }
        return { ok: true, openToken: String(d.data), cookies: newCookies };
    }

    // 小号授权仅瞬时失败重试一次；明确拒绝直接返回不白等
    async function vivoUseSubAccountWithRetry(cfg: unknown, cookies: unknown, subOpenId: unknown) {
        let useRes;
        try {
            useRes = await vivoUseSubAccount(cfg, cookies, subOpenId);
        } catch (err) {
            if (!errLooksTransient(err)) {
                return {
                    ok: false,
                    openToken: "",
                    cookies,
                    http: 0,
                    code: "ERR",
                    msg: formatErr(err),
                };
            }
            await vivoSleep(300);
            try {
                return await vivoUseSubAccount(cfg, cookies, subOpenId);
            } catch (_) {
                return {
                    ok: false,
                    openToken: "",
                    cookies,
                    http: 0,
                    code: "ERR",
                    msg: formatErr(err),
                };
            }
        }
        if (useRes.ok && useRes.openToken) return useRes;
        const retryable =
            isTransientHttpStatus(useRes.http) ||
            useRes.code === null ||
            useRes.code === undefined ||
            errLooksTransient(useRes.msg);
        if (!retryable) return useRes;
        await vivoSleep(300);
        try {
            return await vivoUseSubAccount(cfg, useRes.cookies || cookies, subOpenId);
        } catch (_) {
            return useRes;
        }
    }
    Object.assign(ctx, {
        vivoFailHtml,
        vivoFetchSubAccounts,
        vivoFetchSubAccountsWithRetry,
        vivoResultTransient,
        vivoRetryHtml,
        vivoSleep,
        vivoUseSubAccount,
        vivoUseSubAccountWithRetry,
    });
}
