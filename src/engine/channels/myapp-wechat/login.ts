import type { ChannelCtx, JsonView } from "../types";
import { asJson } from "../types";
export function installMyAppWechat(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        isTransientHttpStatus,
        jsonObj,
        markPrepareTransient,
        md5Hex,
        notify,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        resolveGameId,
        resp,
        saveChannelCred,
        saveState,
    } = ctx;
    // ── Channel 6: MyApp (WeChat) ─────────────────────────────

    function ysdkSig(ts: unknown) {
        return md5Hex(String(ts) + CHANNEL_COMMON.myapp.sigMagic);
    }

    // 昵称是可选展示信息：短超时竞速，超时/失败返回 null 用
    // openid 前缀兜底，绝不让资料接口的慢响应阻塞登录完成
    // （fetchDirect 本身 12 秒超时，对昵称太长）。QQ 渠道共用。
    async function fetchNickJsonShortTimeout(url: string) {
        if (typeof setTimeout !== "function") return null;
        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
            const resp = await Promise.race([
                fetchDirect(url, "GET", {}),
                new Promise((resolve) => {
                    timer = setTimeout(() => resolve(null), 2500);
                }),
            ]);
            if (!resp) return null;
            return jsonObj(asJson(resp).body);
        } catch (_) {
            return null;
        } finally {
            if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer);
        }
    }

    async function startMyAppQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "myapp");
        if (!cfg) return { ok: false, error: "当前游戏未配置应用宝渠道" };
        const gs = getGameState(state, gid);
        const ts = String(Date.now());
        const sig = ysdkSig(ts);
        const r1 = await fetchDirect(
            "https://ysdk.qq.com/auth/wx_scan_code_login?" +
                encodeForm({
                    noncestr: "netease-all-" + ts,
                    scope: "snsapi_userinfo,snsapi_friend,snsapi_message", // 上游 scope，收窄会改变授权结果
                    wx_appid: cfg.wx_app_id,
                    loginplatform: "2",
                    sig,
                    appid: cfg.wx_app_id,
                    timestamp: ts,
                }),
            "GET",
            {},
        );
        const j1 = jsonObj(r1.body);
        if (Number(r1.statusCode) !== 200 || Number(j1.ret) !== 0) {
            return { ok: false, error: "微信扫码初始化失败 ret=" + j1.ret };
        }
        delete j1.msg;
        delete j1.ret;
        const r2 = await fetchDirect(
            "https://open.weixin.qq.com/connect/sdk/qrconnect?" + encodeForm(j1),
            "GET",
            {},
        );
        const j2 = jsonObj(r2.body);
        const qrB64 = j2.qrcode && asJson(j2.qrcode).qrcodebase64;
        if (!qrB64 || !/^[A-Za-z0-9+/=\s]+$/.test(String(qrB64)) || !j2.uuid) {
            return { ok: false, error: "获取微信二维码失败" };
        }
        gs.pendingQr.myapp = {
            uuid: String(j2.uuid),
            sid: randomHex(16),
            ts,
            sig,
            createdAt: Date.now(),
        };
        if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" }; // M6
        return {
            ok: true,
            kind: "img",
            qrImg: "data:image/png;base64," + qrB64,
            tip: "请使用另一台设备的微信扫码登录",
        };
    }

    async function pollMyAppQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "myapp");
        const gs = getGameState(state, gid);
        const p = gs.pendingQr.myapp;
        if (!cfg || !p || !p.uuid) return { status: "expired", msg: "请先生成二维码" };
        const sid = qrPendingSid(p);
        let resp;
        try {
            resp = await fetchDirect(
                "https://long.open.weixin.qq.com/connect/l/qrconnect?f=json&uuid=" +
                    quoteStrict(p.uuid),
                "GET",
                {},
            );
        } catch (err) {
            if (errLooksTransient(err)) {
                return {
                    status: "network_error",
                    msg: "微信扫码状态查询暂时失败，正在重试，二维码未失效",
                };
            }
            throw err;
        }
        if (isTransientHttpStatus(asJson(resp).statusCode)) {
            return {
                status: "network_error",
                msg: "微信扫码状态查询暂时失败，正在重试，二维码未失效",
            };
        }
        let poll: JsonView = {};
        try {
            poll = jsonObj(asJson(resp).body);
        } catch (_) {}
        const errCode = String(poll.wx_errcode || "");
        if (!qrPollIsCurrent(gid, "myapp", sid)) return qrStaleResult();
        if (errCode === "403") {
            delete gs.pendingQr.myapp;
            saveState(state);
            return { status: "error", msg: "用户已取消授权" };
        }
        if (errCode === "402") {
            delete gs.pendingQr.myapp;
            saveState(state);
            return { status: "expired", msg: "二维码已过期" };
        }
        if (!poll.wx_code) {
            return { status: errCode === "404" ? "scanned" : "pending", code: errCode };
        }

        // 不预标记 wx_code 已消费（同华为/荣耀/QQ）：poll claim 防并发，
        // 成功删 pending 即一次性消费，瞬时失败保留二维码重试。
        if (p.exchangeCodeHash) {
            delete p.exchangeCodeHash;
            gs.pendingQr.myapp = p;
            saveState(state);
        }
        let r3;
        try {
            r3 = await fetchDirect(
                "https://ysdk.qq.com/auth/wx_verify_code?" +
                    encodeForm({
                        channel: "00000000",
                        code: String(poll.wx_code),
                        offerid: cfg.offer_id,
                        platform: "desktop_m_wechat",
                        client_hope_switch: "1",
                        wx_appid: cfg.wx_app_id,
                        version: cfg.sdk_version,
                        sig: p.sig,
                        anti_hope_switch: "1",
                        appid: cfg.wx_app_id,
                        timestamp: p.ts,
                    }),
                "GET",
                {},
            );
        } catch (err) {
            if (errLooksTransient(err)) {
                return { status: "network_error", msg: "微信校验暂时失败，正在重试，二维码未失效" };
            }
            throw err;
        }
        let v: JsonView = {};
        try {
            v = jsonObj(r3.body);
        } catch (_) {
            v = {};
        }
        if (Number(r3.statusCode) !== 200 || Number(v.ret) !== 0 || !v.openid || !v.atk) {
            if (isTransientHttpStatus(r3.statusCode)) {
                return { status: "network_error", msg: "微信校验暂时失败，正在重试，二维码未失效" };
            }
            delete gs.pendingQr.myapp;
            saveState(state);
            return { status: "error", msg: "微信校验失败 ret=" + v.ret + "，请重新生成二维码" };
        }

        let nick = String(v.openid).slice(0, 10);
        const uJson = await fetchNickJsonShortTimeout(
            "https://api.weixin.qq.com/sns/userinfo?access_token=" +
                quoteStrict(v.atk) +
                "&openid=" +
                quoteStrict(v.openid),
        );
        if (uJson && uJson.nickname) nick = String(uJson.nickname);

        if (!qrPollIsCurrent(gid, "myapp", sid)) return qrStaleResult();
        saveChannelCred(gs, "myapp", {
            openid: String(v.openid),
            atk: String(v.atk),
            rtk: String(v.rtk || ""),
            atkExpire: Number(v.atk_expire || 7200),
            issuedAt: Math.floor(Date.now() / 1000),
            pf: String(v.pf || ""),
            pfKey: String(v.pfKey || ""),
            nick,
            updatedAt: Date.now(),
        });
        delete gs.pendingQr.myapp;
        gs.activeMode = "myapp";
        if (!saveState(state)) {
            return { status: "network_error", msg: "微信登录保存失败，正在重试" }; // M6 不报 ok
        }
        notify((game ? game.name : gid) + " 应用宝(微信) 登录成功", nick, "已切换当前模式为应用宝");
        return { status: "ok", nick };
    }

    async function prepareMyAppSession(state: unknown, gameId: string, forceRefresh: unknown) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "myapp");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "myapp");
        if (!cfg || !c || !c.openid || !c.atk) return null;
        const cred = Object.assign({}, c);
        const now = Math.floor(Date.now() / 1000);
        let diag = "cached";
        // H2：sns/auth 明确拒绝（atk 被直接证伪）与 refresh 明确失败
        // （只证伪 rtk）分开记；前者 fail-closed，后者本地未过期时
        // 降 cached_unverified_explicit（可登录，verify 不冒充 valid）。
        let wxExplicitAuthReject = false;
        let wxRefreshExplicit = false;
        let wxTransient = false;

        const wxSnsAuth = async () => {
            try {
                const authResp = await fetchDirect(
                    "https://api.weixin.qq.com/sns/auth?" +
                        encodeForm({
                            access_token: cred.atk,
                            openid: cred.openid,
                        }),
                    "GET",
                    {},
                );
                let authJson: JsonView = {};
                try {
                    authJson = jsonObj(authResp.body);
                } catch (_) {
                    authJson = {};
                }
                const ec = Number(authJson.errcode);
                if (ec === 0 && authJson.errcode !== undefined) return "ok";
                if (isTransientHttpStatus(authResp.statusCode) || ec === -1 || ec === 45009) {
                    return "transient"; // 系统繁忙/频控
                }
                if (authJson.errcode !== undefined) return "explicit";
                return "transient"; // 无 errcode 的异常响应：无法确认，不判死
            } catch (err) {
                return errLooksTransient(err) ? "transient" : "explicit";
            }
        };

        const localWindowValid =
            Number(cred.issuedAt) > 0 &&
            Number(cred.atkExpire) > 0 &&
            Number(cred.issuedAt) + Number(cred.atkExpire) > now + 120;
        let valid = !forceRefresh && localWindowValid;
        if (valid) {
            // 本地窗口内也做上游活校验；明确失效则走 refresh/拒绝，
            // 瞬时故障才允许已证有效窗内的 cached 会话。
            const auth = await wxSnsAuth();
            if (auth === "ok") diag = "wx_auth_ok";
            else if (auth === "transient") {
                diag = "cached_unverified";
                wxTransient = true;
            } else {
                valid = false;
                wxExplicitAuthReject = true;
            }
        }
        if (!valid && cred.rtk && diag !== "wx_auth_ok") {
            try {
                const resp = await fetchDirect(
                    "https://api.weixin.qq.com/sns/oauth2/refresh_token?" +
                        encodeForm({
                            appid: cfg.wx_app_id,
                            grant_type: "refresh_token",
                            refresh_token: cred.rtk,
                        }),
                    "GET",
                    {},
                );
                let d: JsonView = {};
                try {
                    d = jsonObj(asJson(resp).body);
                } catch (_) {
                    d = {};
                }
                if (d.access_token && d.refresh_token && !d.errcode) {
                    if (d.openid && String(d.openid) !== String(cred.openid)) {
                        return null; // identity 变化拒绝会话（M1）
                    }
                    cred.atk = String(d.access_token);
                    cred.rtk = String(d.refresh_token);
                    cred.atkExpire = Number(d.expires_in || 7200);
                    cred.issuedAt = now;
                    cred.updatedAt = Date.now();
                    saveChannelCred(gs, "myapp", cred);
                    saveState(state);
                    diag = "rt_ok";
                    wxExplicitAuthReject = false;
                } else if (
                    isTransientHttpStatus(asJson(resp).statusCode) ||
                    Number(d.errcode) === -1 ||
                    Number(d.errcode) === 45009
                ) {
                    wxTransient = true;
                } else {
                    wxRefreshExplicit = true;
                }
            } catch (err) {
                if (errLooksTransient(err)) wxTransient = true;
                else wxRefreshExplicit = true;
            }
        }
        if (forceRefresh && diag === "cached") {
            // force 必须活验 atk 本身（有无 rtk 都一样）：明确拒绝置
            // explicit，不再被本地窗口吞掉（H2）。
            const auth = await wxSnsAuth();
            if (auth === "ok") diag = "wx_auth_ok";
            else if (auth === "explicit") wxExplicitAuthReject = true;
            else wxTransient = true;
        }

        const provenValid =
            Number(cred.issuedAt) > 0 &&
            Number(cred.atkExpire) > 0 &&
            Number(cred.issuedAt) + Number(cred.atkExpire) > now + 120;
        // atk 被 sns/auth 直接证伪且续期未成功：不因本地窗口放行。
        if (wxExplicitAuthReject && diag !== "rt_ok" && diag !== "wx_auth_ok") {
            if (wxTransient) markPrepareTransient(gid, "myapp"); // explicit+transient 混合：续期瞬时故障可能恢复
            return null;
        }
        if (diag === "cached") {
            if (!provenValid) {
                if (wxTransient) markPrepareTransient(gid, "myapp"); // 混合 explicit+transient 也标 transient
                return null; // 过期/无过期信息且续期未成功：不拿死 token 登录
            }
            if (wxRefreshExplicit) diag = "cached_unverified_explicit";
            else if (wxTransient) diag = "cached_unverified";
            else if (forceRefresh) diag = "cached_unverified";
        }
        if (diag === "cached_unverified" && !provenValid) {
            markPrepareTransient(gid, "myapp");
            return null;
        }

        const extraDataStr = JSON.stringify({
            login_type: 8,
            session_id: "hy_gameid",
            session_type: "wc_actoken",
            openid: cred.openid,
            openkey: cred.atk,
            pf: cred.pf || "",
            pfkey: cred.pfKey || "",
            zoneid: "1",
        });

        return {
            channel: "myapp",
            sdkVersion: cfg.sdk_version,
            uid: cred.openid,
            session: cred.atk,
            escapeSlash: true,
            extraReq: {
                is_unisdk_guest: 0,
                get_access_token: "1",
                extra_data: extraDataStr,
                realname: realnameJson(0, false),
            },
            extraSeed: {
                extra_data: extraDataStr,
                realname: realnameJson(0, false),
            },
            diag,
        };
    }
    Object.assign(ctx, {
        ysdkSig,
        fetchNickJsonShortTimeout,
        startMyAppQr,
        pollMyAppQr,
        prepareMyAppSession,
    });
}
