import type { ChannelCtx, JsonView } from "../types";
// Channel section installed onto the shared factory context.
export function installMyAppQqLogin(ctx: ChannelCtx) {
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
    const {
        decodeJsEscapes,
        exchangeMyAppQqCode,
        isQqHttpsUrl,
        parsePtuiCb,
        qqHash33,
        qqMergeCookies,
        resolveQqOAuthFromRedirect,
        resolveRelativeUrl,
        verifyMyAppQqImplicit,
    } = ctx;
    async function startMyAppQqQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "myapp_qq");
        if (!cfg) return { ok: false, error: "当前游戏未配置应用宝 QQ 渠道" };
        const gs = getGameState(state, gid);
        const ua = CHANNEL_COMMON.myapp.qqUa;
        const mAuthUrl =
            "https://openmobile.qq.com/oauth2.0/m_authorize?client_id=" +
            quoteStrict(cfg.offer_id) +
            "&scope=all&redirect_uri=auth://tauth.qq.com/&style=qr&response_type=code"; // 上游 scope

        const r1 = await fetchDirect(mAuthUrl, "GET", { "User-Agent": ua });
        let cookies = qqMergeCookies({}, r1.headers);
        let xloginUrl = "";
        const loc1 = getHeader(r1.headers, "Location");
        if (loc1 && loc1.indexOf("xlogin") !== -1) {
            xloginUrl = resolveRelativeUrl(mAuthUrl, loc1);
        } else {
            const mSrc = /var\s+src\s*=\s*["']([^"']+)["']/.exec(String(r1.body || ""));
            if (mSrc && mSrc[1]) xloginUrl = decodeJsEscapes(mSrc[1]);
        }
        if (!xloginUrl || xloginUrl.indexOf("?") === -1 || !isQqHttpsUrl(xloginUrl)) {
            return { ok: false, error: "QQ 授权页初始化失败" };
        }
        const xloginQs = xloginUrl.slice(xloginUrl.indexOf("?") + 1);

        const r2 = await fetchDirect(xloginUrl, "GET", {
            "User-Agent": ua,
            Referer: mAuthUrl,
            Cookie: serializeCookies(cookies),
        });
        cookies = qqMergeCookies(cookies, r2.headers);
        const verMatch = /ptui_version\s*=\s*encodeURIComponent\(["']([^"']+)["']\)/.exec(
            String(r2.body || ""),
        );
        const jsVer = verMatch ? verMatch[1] : "";

        const qrShowUrl =
            "https://ssl.ptlogin2.qq.com/ptqrshow?s=8&e=0&appid=716027609&type=1&t=" +
            secureRandomInt(1000000) / 1000000 +
            "&u1=http%3A%2F%2Fconnect.qq.com&daid=381&pt_3rd_aid=" +
            quoteStrict(cfg.offer_id);
        const r3 = await fetchDirect(qrShowUrl, "GET", {
            "User-Agent": ua,
            Referer: xloginUrl,
            Cookie: serializeCookies(cookies),
        });
        cookies = qqMergeCookies(cookies, r3.headers);

        const cbMatch = /ptui_qrcode_CB\s*\(\s*(\{[\s\S]*?\})\s*\)/.exec(String(r3.body || ""));
        let qrJson: JsonView = {};
        qrJson = cbMatch ? jsonObj(cbMatch[1]) : {};
        const qrUrl = safeHostUrl(qrJson.qrcode || "", ["qq.com"]);
        if (!qrUrl || !cookies.qrsig) {
            return { ok: false, error: "获取 QQ 二维码失败" };
        }

        gs.pendingQr.myapp_qq = {
            sid: randomHex(16),
            qrsig: cookies.qrsig,
            cookies,
            xloginUrl,
            xloginQs,
            mAuthUrl,
            jsVer,
            createdAt: Date.now(),
        };
        if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" }; // M6
        return {
            ok: true,
            kind: "text",
            qrText: qrUrl,
            webUrl: "wtloginmqq3://ptlogin/qlogin?qrcode=" + quoteStrict(qrUrl),
            webLabel: "QQ 一键授权",
            tip: "请使用 QQ 扫码或点下方「QQ 一键授权」，确认后切回本页即可",
        };
    }

    async function pollMyAppQqQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "myapp_qq");
        const gs = getGameState(state, gid);
        const p = gs.pendingQr.myapp_qq;
        if (p && p.done && freshAgeMs(p.completedAt, 60000)) {
            return { status: "ok", nick: String(p.nick || "") };
        }
        if (!cfg || !p || !p.qrsig || !p.xloginQs)
            return { status: "expired", msg: "请先生成二维码" };
        const sid = qrPendingSid(p);

        const ua = CHANNEL_COMMON.myapp.qqUa;
        const openLoginData = p.xloginQs + "&pt_flex=1";
        const pollUrl =
            "https://ssl.ptlogin2.qq.com/ptqrlogin?u1=http%3A%2F%2Fconnect.qq.com" +
            "&from_ui=1&type=1&ptlang=2052" +
            "&ptqrtoken=" +
            qqHash33(p.qrsig) +
            "&daid=381&aid=716027609" +
            "&pt_3rd_aid=" +
            quoteStrict(cfg.offer_id) +
            "&pt_openlogin_data=" +
            quoteStrict(openLoginData) +
            "&device=2&ptopt=1&pt_uistyle=35" +
            (p.jsVer ? "&jsver=" + quoteStrict(p.jsVer) : "") +
            "&r=" +
            secureRandomInt(1000000) / 1000000;

        let resp;
        try {
            resp = await fetchDirect(pollUrl, "GET", {
                "User-Agent": ua,
                Referer: p.xloginUrl || "https://xui.ptlogin2.qq.com/",
                Cookie: serializeCookies(p.cookies),
            });
        } catch (err) {
            if (errLooksTransient(err)) {
                return {
                    status: "network_error",
                    msg: "QQ 扫码状态查询暂时失败，正在重试，二维码未失效",
                };
            }
            throw err;
        }
        if (isTransientHttpStatus(resp.statusCode)) {
            const rotCookies = qqMergeCookies(p.cookies, resp.headers);
            if (JSON.stringify(p.cookies || {}) !== JSON.stringify(rotCookies)) {
                p.cookies = rotCookies;
                if (rotCookies.qrsig) p.qrsig = rotCookies.qrsig;
                gs.pendingQr.myapp_qq = p;
                saveState(state); // 瞬时路径 cookie 轮换也落盘（L2）
            }
            return {
                status: "network_error",
                msg: "QQ 扫码状态查询暂时失败，正在重试，二维码未失效",
            };
        }
        const cookies = qqMergeCookies(p.cookies, resp.headers);
        if (!qrPollIsCurrent(gid, "myapp_qq", sid)) return qrStaleResult();
        // 轮询中更新的 cookie 落盘，不丢弃（下次轮询/重试继续用新 jar）
        if (JSON.stringify(p.cookies || {}) !== JSON.stringify(cookies)) {
            p.cookies = cookies;
            if (cookies.qrsig) p.qrsig = cookies.qrsig;
            gs.pendingQr.myapp_qq = p;
            if (!saveState(state)) {
                return { status: "network_error", msg: "QQ 登录状态保存失败，正在重试" };
            }
        }
        const cb = parsePtuiCb(resp.body);
        if (!cb || cb.length === 0) return { status: "pending" };

        const code = String(cb[0] || "");
        if (code === "66") return { status: "pending", code };
        if (code === "67") return { status: "scanned", code };
        if (code === "65" || code === "68") {
            delete gs.pendingQr.myapp_qq;
            saveState(state);
            return { status: "expired", msg: cb[4] || "二维码已失效，请重新获取" };
        }
        if (code !== "0") {
            // 明确拒绝删 pending（M8）；未知 code 不保留死二维码
            delete gs.pendingQr.myapp_qq;
            saveState(state);
            return { status: "error", msg: cb[4] || "QQ 扫码失败 code=" + code };
        }

        const sigUrl = String(cb[2] || "");
        const cbNick = String(cb[5] || "").trim();
        // 不预标记 sig 已消费：poll claim 防并发，成功后 done 标记即
        // 一次性消费；瞬时失败保留二维码重试，不误报「已使用」。
        if (p.exchangeCodeHash) {
            delete p.exchangeCodeHash;
            gs.pendingQr.myapp_qq = p;
            saveState(state);
        }
        let oauthRes;
        let tokenInfo;
        try {
            oauthRes = await resolveQqOAuthFromRedirect(sigUrl, cookies, cfg, p);
            if (!oauthRes) {
                gs.pendingQr.myapp_qq = p;
                saveState(state); // 重定向中轮换的 cookie 落盘（L2）
                return {
                    status: "network_error",
                    msg: "QQ 授权回调暂时解析失败，正在重试，二维码未失效",
                };
            }
            tokenInfo =
                oauthRes.flow === "code"
                    ? await exchangeMyAppQqCode(cfg, oauthRes.code, oauthRes.pf, oauthRes.pfkey)
                    : await verifyMyAppQqImplicit(cfg, oauthRes);
        } catch (err) {
            if (errLooksTransient(err)) {
                gs.pendingQr.myapp_qq = p;
                saveState(state);
                return { status: "network_error", msg: "QQ 换票暂时失败，正在重试，二维码未失效" };
            }
            delete gs.pendingQr.myapp_qq;
            saveState(state);
            return { status: "error", msg: formatErr(err) + "，请重新生成二维码" };
        }

        let nick = cbNick || String(tokenInfo.openid || "").slice(0, 10);
        // 回调已带昵称就跳过资料接口；没有才短超时拉取，不阻塞登录
        if (!cbNick) {
            const uJson = await fetchNickJsonShortTimeout(
                "https://graph.qq.com/user/get_user_info?access_token=" +
                    quoteStrict(tokenInfo.atk) +
                    "&oauth_consumer_key=" +
                    quoteStrict(cfg.offer_id) +
                    "&openid=" +
                    quoteStrict(tokenInfo.openid),
            );
            if (uJson && uJson.nickname) nick = String(uJson.nickname);
        }

        if (!qrPollIsCurrent(gid, "myapp_qq", sid)) return qrStaleResult();
        saveChannelCred(gs, "myapp_qq", {
            openid: tokenInfo.openid,
            atk: tokenInfo.atk,
            rtk: tokenInfo.rtk,
            atkExpire: tokenInfo.atkExpire,
            issuedAt: Math.floor(Date.now() / 1000),
            pf: tokenInfo.pf,
            pfKey: tokenInfo.pfKey,
            nick,
            updatedAt: Date.now(),
        });
        gs.pendingQr.myapp_qq = { done: true, sid: qrPendingSid(p), nick, completedAt: Date.now() };
        gs.activeMode = "myapp_qq";
        if (!saveState(state)) {
            return { status: "network_error", msg: "QQ 登录保存失败，正在重试" }; // M6 不报 ok
        }
        notify(
            (game ? game.name : gid) + " 应用宝(QQ) 登录成功",
            nick,
            "已切换当前模式为应用宝(QQ)",
        );
        return { status: "ok", nick };
    }
    Object.assign(ctx, { pollMyAppQqQr, startMyAppQqQr });
}
