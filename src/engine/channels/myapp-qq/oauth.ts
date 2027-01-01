import type { ChannelCtx } from "../types";
// Channel section installed onto the shared factory context.
export function installMyAppQqOauth(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        fetchNickJsonShortTimeout,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hmacSha256Base64,
        isDangerousKey,
        isHostOrSubdomain,
        isHttpsUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        notify,
        parseQuery,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        randomUuid,
        realnameJson,
        resolveGameId,
        resp,
        safeHostUrl,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        urlHostOf,
        withIoRecorder,
        ysdkSig,
    } = ctx;
    function qqHash33(str: string) {
        let e = 0;
        const s = String(str || "");
        for (let i = 0; i < s.length; i++) {
            e = (e + (e << 5) + s.charCodeAt(i)) | 0;
        }
        return e & 0x7fffffff;
    }

    function qqGtk(skey: unknown) {
        let h = 5381;
        const s = String(skey || "");
        for (let i = 0; i < s.length; i++) {
            h = (h + (h << 5) + s.charCodeAt(i)) | 0;
        }
        return h & 0x7fffffff;
    }

    function decodeJsEscapes(str: string) {
        return String(str || "")
            .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
            .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
            .replace(/\\\//g, "/");
    }

    function qqMergeCookies(jar: Record<string, unknown>, headers: unknown) {
        const out = Object.create(null);
        for (const k of Object.keys(jar || {})) {
            if (!isDangerousKey(k)) out[k] = jar[k];
        }
        if (!headers) return out;
        const headerMap = headers as Record<string, unknown>;
        for (const k of Object.keys(headerMap)) {
            if (k.toLowerCase() !== "set-cookie") continue;
            const raw = headerMap[k];
            const items = Array.isArray(raw) ? raw : String(raw).split(/,\s*(?=[^;,=\s]+=)/);
            for (const item of items) {
                const first = String(item).split(";")[0];
                const eq = first.indexOf("=");
                if (eq <= 0) continue;
                const name = first.slice(0, eq).trim();
                const val = first.slice(eq + 1).trim();
                if (isDangerousKey(name)) continue;
                if (name && val) out[name] = val;
                else if (name) delete out[name];
            }
        }
        return out;
    }

    function parsePtuiCb(text: string) {
        const m = /ptuiCB\s*\(([\s\S]*?)\)\s*;?/.exec(String(text || ""));
        if (!m) return null;
        const args: unknown[] = [];
        const re = /'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"/g;
        let hit;
        while ((hit = re.exec(m[1])) !== null) {
            args.push(decodeJsEscapes(hit[1] !== undefined ? hit[1] : hit[2]));
        }
        return args;
    }

    function extractQqOAuthResult(text: string) {
        const s = decodeJsEscapes(String(text || "")).replace(/&amp;/g, "&");
        const codeMatch =
            /(?:auth|https?):\/\/[^\s"'<>]*tauth\.qq\.com[^\s"'<>]*[?&]code=[^\s"'<>]+/i.exec(s);
        if (codeMatch) {
            const url = codeMatch[0];
            const qIdx = url.indexOf("?");
            const q = parseQuery(qIdx >= 0 ? url.slice(qIdx + 1).split("#")[0] : "");
            if (q.code) {
                return {
                    flow: "code",
                    code: String(q.code),
                    pf: String(q.pf || ""),
                    pfkey: String(q.pfkey || ""),
                };
            }
        }
        const impMatch =
            /https?:\/\/imgcache\.qq\.com\/open\/connect\/widget\/mobile\/login\/proxy\.htm#[^\s"'<>]+/i.exec(
                s,
            );
        if (impMatch) {
            const url = impMatch[0];
            const hIdx = url.indexOf("#");
            const frag = parseQuery(hIdx >= 0 ? url.slice(hIdx + 1) : "");
            if (frag.access_token && frag.openid) {
                return {
                    flow: "implicit",
                    accessToken: String(frag.access_token),
                    openid: String(frag.openid),
                    payToken: String(frag.pay_token || ""),
                    expiresIn: Number(frag.expires_in || 7200) || 7200,
                };
            }
        }
        return null;
    }

    function resolveRelativeUrl(baseUrl: unknown, loc: unknown) {
        const target = String(loc || "").trim();
        if (!target) return "";
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target;
        const m = /^(https?:\/\/[^/?#]+)/i.exec(String(baseUrl || ""));
        if (!m) return target;
        if (target.startsWith("//"))
            return (m[1].startsWith("https:") ? "https:" : "http:") + target;
        if (target.startsWith("/")) return m[1] + target;
        const dir = String(baseUrl || "")
            .split(/[?#]/)[0]
            .replace(/[^/]*$/, "");
        return dir + target;
    }

    function extractHtmlRedirectUrl(body: unknown, baseUrl: unknown) {
        const s = decodeJsEscapes(String(body || "")).replace(/&amp;/g, "&");
        const patterns = [
            /(?:window\.|top\.|self\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/i,
            /(?:window\.|top\.|self\.)?location\.replace\s*\(\s*["']([^"']+)["']\s*\)/i,
            /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+url\s*=\s*([^"'>\s]+)/i,
        ];
        for (const re of patterns) {
            const m = re.exec(s);
            if (m && m[1]) {
                const u = resolveRelativeUrl(baseUrl, m[1]);
                if (u && u !== baseUrl) return u;
            }
        }
        return "";
    }

    function isQqHttpsUrl(url: string) {
        return isHttpsUrl(url) && isHostOrSubdomain(urlHostOf(url), "qq.com");
    }

    async function resolveQqOAuthFromRedirect(
        sigUrl: unknown,
        initCookies: unknown,
        cfg: Record<string, unknown>,
        pending: Record<string, unknown>,
    ) {
        const ua = CHANNEL_COMMON.myapp.qqUa;
        let jar = Object.assign({}, initCookies || {}) as Record<string, unknown>;
        let curUrl = String(sigUrl || "").trim();
        let prevUrl = String((pending && pending.xloginUrl) || "https://xui.ptlogin2.qq.com/");

        for (let hop = 0; hop < 6 && curUrl; hop++) {
            const direct = extractQqOAuthResult(curUrl);
            if (direct) return direct;
            if (!isQqHttpsUrl(curUrl)) break; // 跨域重定向不跟随、不携带 cookie
            if ((jar.p_skey || jar.skey) && /^https?:\/\/connect\.qq\.com(?:\/|$|\?)/i.test(curUrl))
                break;

            let resp;
            try {
                resp = await fetchDirect(curUrl, "GET", {
                    "User-Agent": ua,
                    Referer: prevUrl,
                    Cookie: serializeCookies(jar),
                });
            } catch (err) {
                if (jar.p_skey || jar.skey) break;
                throw err;
            }
            jar = qqMergeCookies(jar, resp.headers);
            if (pending) pending.cookies = jar; // cookie 轮换随 pending 落盘（L2）

            const loc = getHeader(resp.headers, "Location");
            if (loc) {
                const resolvedLoc = resolveRelativeUrl(curUrl, loc);
                const locRes = extractQqOAuthResult(resolvedLoc);
                if (locRes) return locRes;
                prevUrl = curUrl;
                curUrl = resolvedLoc;
                continue;
            }

            const body = String(resp.body || "");
            const bodyRes = extractQqOAuthResult(body);
            if (bodyRes) return bodyRes;

            const nextUrl = extractHtmlRedirectUrl(body, curUrl);
            if (nextUrl) {
                const nextRes = extractQqOAuthResult(nextUrl);
                if (nextRes) return nextRes;
                prevUrl = curUrl;
                curUrl = nextUrl;
                continue;
            }

            const formMatch =
                /<form[^>]+action\s*=\s*["']([^"']*authorize[^"']*)["'][^>]*>([\s\S]*?)<\/form>/i.exec(
                    body,
                );
            if (formMatch) {
                const actionUrl = resolveRelativeUrl(curUrl, formMatch[1].replace(/&amp;/g, "&"));
                if (!isQqHttpsUrl(actionUrl)) break;
                const fields: Record<string, unknown> = {};
                const inpRe = /<input[^>]+>/gi;
                let inp;
                while ((inp = inpRe.exec(formMatch[2])) !== null) {
                    const nm = /name\s*=\s*["']([^"']+)["']/i.exec(inp[0]);
                    const vm = /value\s*=\s*["']([^"']*)["']/i.exec(inp[0]);
                    if (nm && nm[1]) fields[nm[1]] = vm ? vm[1] : "";
                }
                if (!fields.g_tk && (jar.p_skey || jar.skey))
                    fields.g_tk = String(qqGtk(jar.p_skey || jar.skey));
                const postResp = await fetchDirect(
                    actionUrl,
                    "POST",
                    {
                        "User-Agent": ua,
                        "Content-Type": "application/x-www-form-urlencoded",
                        Referer: curUrl,
                        Cookie: serializeCookies(jar),
                    },
                    encodeForm(fields),
                );
                jar = qqMergeCookies(jar, postResp.headers);
                if (pending) pending.cookies = jar;
                const pLoc = getHeader(postResp.headers, "Location");
                const pRes =
                    extractQqOAuthResult(String(pLoc || "")) ||
                    extractQqOAuthResult(String(postResp.body || ""));
                if (pRes) return pRes;
                if (pLoc && isQqHttpsUrl(resolveRelativeUrl(actionUrl, pLoc))) {
                    prevUrl = actionUrl;
                    curUrl = resolveRelativeUrl(actionUrl, pLoc);
                    continue;
                }
            }
            break;
        }

        if (jar.p_skey || jar.skey) {
            const postResp = await fetchDirect(
                "https://graph.qq.com/oauth2.0/authorize",
                "POST",
                {
                    "User-Agent": ua,
                    "Content-Type": "application/x-www-form-urlencoded",
                    Referer: (pending && pending.mAuthUrl) || "https://openmobile.qq.com/",
                    Cookie: serializeCookies(jar),
                },
                encodeForm({
                    response_type: "code",
                    client_id: cfg.offer_id,
                    redirect_uri: "auth://tauth.qq.com/",
                    scope: "all", // 上游 scope
                    state: "",
                    switch: "",
                    from_ptlogin: "1",
                    src: "1",
                    update_auth: "1",
                    g_tk: String(qqGtk(jar.p_skey || jar.skey)),
                    auth_time: String(Date.now()),
                    ui: randomUuid(),
                }),
            );
            const fLoc = getHeader(postResp.headers, "Location");
            const fRes =
                extractQqOAuthResult(String(fLoc || "")) ||
                extractQqOAuthResult(String(postResp.body || ""));
            if (fRes) return fRes;
        }
        return null;
    }

    async function exchangeMyAppQqCode(
        cfg: Record<string, unknown>,
        code: unknown,
        pf: unknown,
        pfkey: unknown,
    ) {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const body = JSON.stringify({ appID: String(cfg.offer_id), loginCode: String(code) });
        const signStr = "POST\n/cmd/QQCodeLogin\njson\nysdk\n" + timestamp + "\n" + body;
        const digest = hmacSha256Base64(CHANNEL_COMMON.myapp.qqCodeKey, signStr);
        const resp = await fetchDirect(
            "https://ysdk.qq.com/cmd/QQCodeLogin?",
            "POST",
            {
                "Content-Type": "json",
                "Auth-Secret-ID": "ysdk",
                "Auth-Secret-Digest": digest,
                "Auth-Request-Time": timestamp,
            },
            body,
        );
        const json = jsonObj(resp.body);
        if (Number(json.code) !== 0) {
            throw new Error("QQ 授权码交换失败 (code=" + json.code + ")");
        }
        const data = isPlainObject(json.data) ? json.data : null;
        if (!data || Number(data.ret) !== 0 || !data.openID || !data.accessToken) {
            throw new Error("QQ 登录校验失败 (ret=" + (data ? data.ret : -1) + ")");
        }
        return {
            openid: String(data.openID),
            atk: String(data.accessToken),
            rtk: String(data.refreshToken || ""),
            atkExpire: Number(data.expiresIn || 5184000) || 5184000,
            pf: String(pf || ""),
            pfKey: String(pfkey || ""),
        };
    }

    async function verifyMyAppQqImplicit(
        cfg: Record<string, unknown>,
        imp: Record<string, unknown>,
    ) {
        const ts = String(Date.now());
        const sig = ysdkSig(ts);
        const resp = await fetchDirect(
            "https://ysdk.qq.com/auth/qq_verify_login?" +
                encodeForm({
                    channel: "00000000",
                    offerid: cfg.offer_id,
                    atk: imp.accessToken,
                    ptk: imp.payToken || "",
                    openid: imp.openid,
                    loginType: "0",
                    loginplatform: "0",
                    platform: "desktop_m_qq",
                    isCheckATK: "1",
                    isCheckPTK: "1",
                    version: cfg.sdk_version,
                    sig,
                    timestamp: ts,
                    appid: cfg.offer_id,
                    client_hope_switch: "1",
                    anti_hope_switch: "1",
                    visitor_switch: "-1",
                    regChannel: "",
                }),
            "GET",
            {},
        );
        const json = jsonObj(resp.body);
        if (Number(resp.statusCode) !== 200 || Number(json.ret) !== 0) {
            throw new Error("QQ YSDK 校验失败 (ret=" + json.ret + ")");
        }
        return {
            openid: String(json.openid || imp.openid),
            atk: String(json.atk || imp.accessToken),
            rtk: String(json.rtk || ""),
            atkExpire: Number(json.atk_expire || imp.expiresIn || 7200) || 7200,
            pf: String(json.pf || ""),
            pfKey: String(json.pfKey || ""),
        };
    }
    Object.assign(ctx, {
        decodeJsEscapes,
        exchangeMyAppQqCode,
        extractHtmlRedirectUrl,
        extractQqOAuthResult,
        isQqHttpsUrl,
        parsePtuiCb,
        qqGtk,
        qqHash33,
        qqMergeCookies,
        resolveQqOAuthFromRedirect,
        resolveRelativeUrl,
        verifyMyAppQqImplicit,
    });
}
