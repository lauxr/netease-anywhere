import type { ChannelCtx } from "../types";
import { asJson } from "../types";
export function install4399(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        M4399_CB_RE,
        PANEL_BASE,
        PENDING_LOGIN_TTL_MS,
        credUpdatedWithin,
        doneOnce,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        htmlRedirectInResponse,
        htmlResponseReply,
        isPlainObject,
        isTransientHttpStatus,
        loadState,
        markPrepareTransient,
        md5Hex,
        notify,
        parseQuery,
        quoteStrict,
        randomHex,
        realnameJson,
        req,
        resolveGameId,
        resp,
        safeHostUrl,
        safeJsonParse,
        saveChannelCred,
        saveState,
    } = ctx;
    // ── Channel 1: 4399 ───────────────────────────────────────

    function build4399Udid() {
        const now = new Date();
        const p2 = (n: number) => (n < 10 ? "0" : "") + n;
        const ts =
            String(now.getFullYear()) +
            p2(now.getMonth() + 1) +
            p2(now.getDate()) +
            p2(now.getHours()) +
            p2(now.getMinutes()) +
            p2(now.getSeconds());
        const prefix = ts + md5Hex(randomHex(32)) + "00";
        return prefix + md5Hex("cn.m4399.uuid" + prefix).slice(0, 14);
    }

    function build4399Device(cfg: Record<string, unknown>, prev: unknown, uid: unknown) {
        const d = isPlainObject(prev) ? prev : {};
        return {
            DEVICE_IDENTIFIER: String(d.DEVICE_IDENTIFIER || "pc-idv-login"),
            PLATFORM_TYPE: "android",
            SDK_VERSION: cfg.sdk_version,
            GAME_KEY: cfg.game_key,
            GAME_VERSION: String(d.GAME_VERSION || cfg.game_version || "1.0.0"),
            GAME_VERSION_CODE: Number(d.GAME_VERSION_CODE || cfg.game_version_code || 100),
            BID: cfg.package_name,
            RUNTIME: "android",
            CANAL_IDENTIFIER: CHANNEL_COMMON.m4399.channel,
            UDID: String(d.UDID || build4399Udid()),
            DEBUG: "false",
            VIP_INFO: "",
            TEAM: 0,
            UID: String(uid || ""),
            SCREEN_RESOLUTION: "1080*1920",
            DEVICE_MODEL: "Pixel 7",
            SYSTEM_VERSION: "13",
            NETWORK_TYPE: "wifi",
        };
    }

    async function post4399(url: string, device: unknown, extra: unknown) {
        const body = "device=" + quoteStrict(JSON.stringify(device)) + "&" + encodeForm(extra);
        const resp = await fetchDirect(
            url,
            "POST",
            {
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "User-Agent": CHANNEL_COMMON.m4399.ua,
            },
            body,
        );
        const data = safeJsonParse(resp.body, null);
        return {
            statusCode: Number(resp.statusCode),
            data,
            code: isPlainObject(data) ? String(data.code || "") : "",
        };
    }

    function is4399Ok(data: unknown) {
        return (
            isPlainObject(data) &&
            (String(data.code) === "100" || String(data.code) === "200") &&
            isPlainObject(data.result) &&
            Boolean(data.result.uid) &&
            Boolean(data.result.state)
        );
    }

    async function start4399Login(state: Record<string, unknown>, gameId: string) {
        const gid = gameId;
        const cfg = getChannelCfg(gid, "4399com");
        if (!cfg) return { ok: false, error: "当前游戏未配置 4399 渠道" };
        const gs = getGameState(state, gid);
        const dev = build4399Device(cfg, gs.devices.m4399, "");
        gs.devices.m4399 = dev;
        state.panelGame = gid;
        state.redirectGame = gid;
        // 回调绑定：4399 的 login_url 是上游自己的登录页，登录后由上游
        // 跳转 oauth-callback.html，回调 query 只有 refresh_token 等上游
        // 参数，不回传任何我们附加的参数（state/__nn 都不会带回，曾因此
        // 每次回调都被 nonce 校验拒绝）。故只能以 pending 存在+时效+
        // 成功后一次性消费绑定本次发起，回调侧再辅以 Referer 校验。
        state.pending4399 = { gameId: gid, createdAt: Date.now() };
        if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" };
        const res = await post4399(CHANNEL_COMMON.m4399.oauthApi, dev, { top_bar: "1" });
        const loginUrl =
            res.code === "607" && isPlainObject(asJson(res.data) && asJson(res.data).result)
                ? safeHostUrl(asJson(asJson(res.data).result).login_url || "", [
                      "4399.com",
                      "4399api.com",
                  ]) ||
                  safeHostUrl(asJson(asJson(res.data).result).login_url_backup || "", [
                      "4399.com",
                      "4399api.com",
                  ])
                : "";
        if (!loginUrl) {
            state.pending4399 = null;
            saveState(state);
            return { ok: false, error: "获取 4399 登录链接失败 code=" + res.code };
        }
        return { ok: true, url: loginUrl };
    }

    async function handle4399CallbackResponse(qs: unknown) {
        const query = parseQuery(qs || "");
        const rawBody = typeof resp.body === "string" ? resp.body : "";
        let data: unknown = null;
        try {
            data = safeJsonParse(rawBody);
        } catch (_) {}
        if (is4399Ok(data)) {
            const state = loadState();
            const pend = isPlainObject(state.pending4399) ? state.pending4399 : null;
            // Referer 若存在必须来自 4399 登录页域（login_url 已限定在
            // 4399.com/4399api.com 后缀内）：跨站构造的回调导航会带攻击
            // 者源的 Referer，据此拒绝且不消费 pending。Referer 缺失
            // （浏览器策略剥离）不拒绝，避免误伤正常登录。
            const referer = String(getHeader(req.headers, "Referer") || "");
            const refererHost = (/^https?:\/\/([^/?#]+)/i.exec(referer) || [])[1] || "";
            const refererHostname = refererHost.split("@").pop()!.split(":")[0].toLowerCase();
            const refererOk =
                !referer ||
                refererHostname === "4399.com" ||
                refererHostname.endsWith(".4399.com") ||
                refererHostname === "4399api.com" ||
                refererHostname.endsWith(".4399api.com");
            if (
                !pend ||
                !getGame(pend.gameId) ||
                !freshAgeMs(pend.createdAt, PENDING_LOGIN_TTL_MS) ||
                !refererOk
            ) {
                // 校验失败：不透传可能含 token 的上游响应体
                return htmlResponseReply(
                    "<h3>4399 登录校验失败</h3><p>请从控制面板重新发起登录。</p><p><a href='" +
                        PANEL_BASE +
                        "'>返回控制面板</a></p>",
                );
            }
            // 回调 claim（L1）：并发重复回调只允许一个消费 pending，
            // 保存失败释放 claim 供重试，成功一次性消费。
            if (pend.claimId && freshAgeMs(pend.claimAt, 45000)) {
                return htmlResponseReply(
                    "<h3>4399 登录正在处理中</h3><p>请稍候，或返回控制面板查看登录状态。</p><p><a href='" +
                        PANEL_BASE +
                        "'>返回控制面板</a></p>",
                );
            }
            const claim4399Id = randomHex(16);
            pend.claimId = claim4399Id;
            pend.claimAt = Date.now();
            state.pending4399 = pend;
            if (!saveState(state)) {
                return htmlResponseReply(
                    "<h3>4399 登录保存失败，请重试</h3><p><a href='" +
                        PANEL_BASE +
                        "'>返回控制面板</a></p>",
                );
            }
            const release4399Claim = () => {
                try {
                    const fresh = loadState();
                    const fp = isPlainObject(fresh.pending4399) ? fresh.pending4399 : null;
                    if (fp && fp.claimId === claim4399Id) {
                        delete fp.claimId;
                        delete fp.claimAt;
                        fresh.pending4399 = fp;
                        saveState(fresh);
                    }
                } catch (_) {}
            };
            const gid = pend.gameId as string;
            const game = getGame(gid);
            const gs = getGameState(state, gid);
            const r = asJson(asJson(data).result);
            const uid = String(r.uid);
            const prev = findChannelCredById(gs, "4399com", uid) || {};
            const cred = {
                uid,
                state: String(r.state),
                accessToken: String(r.access_token || prev.accessToken || ""),
                refreshToken: String(query.refresh_token || prev.refreshToken || ""),
                nick: String(r.nick || r.username || uid),
                updatedAt: Date.now(),
            };
            saveChannelCred(gs, "4399com", cred);
            gs.activeMode = "4399com";
            state.panelGame = gid;
            state.pending4399 = null; // 一次性消费
            if (!saveState(state)) {
                release4399Claim();
                return htmlResponseReply(
                    "<h3>4399 登录保存失败，请重试</h3><p><a href='" +
                        PANEL_BASE +
                        "?game=" +
                        encodeURIComponent(gid) +
                        "'>返回控制面板</a></p>",
                );
            }
            notify((game ? game.name : gid) + " 4399 登录成功", cred.nick, "已切换当前模式为 4399");
            return htmlRedirectInResponse(
                PANEL_BASE + "?game=" + encodeURIComponent(gid) + "&msg=4399_ok",
                "4399 登录成功",
            );
        }
        return doneOnce({});
    }

    async function prepare4399Session(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "4399com");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "4399com");
        if (!cfg || !c || !c.uid || !c.state) return null;
        const dev = build4399Device(cfg, gs.devices.m4399, "");
        gs.devices.m4399 = dev;
        const cred = Object.assign({}, c);
        let diag = "cached";
        // state 校验的失败性质决定 cached 放行：瞬时故障可放行，
        // 上游明确拒绝（HTTP 200 业务码非成功）不放行。
        let stateFailureTransient = false;
        let stateFailureExplicit = false;
        let refreshExplicit = false;

        if (cred.refreshToken) {
            try {
                const r = await post4399(
                    CHANNEL_COMMON.m4399.refreshApi,
                    build4399Device(cfg, dev, cred.uid),
                    {
                        refresh_token: cred.refreshToken,
                        source: "4399",
                        cloud_ext: "",
                    },
                );
                if (is4399Ok(asJson(r.data))) {
                    if (String(asJson(asJson(r.data).result).uid) !== String(cred.uid)) return null; // identity 变化拒绝会话（M1）
                    cred.state = String(asJson(asJson(r.data).result).state);
                    cred.accessToken = String(
                        asJson(asJson(r.data).result).access_token || cred.accessToken || "",
                    );
                    if (asJson(asJson(r.data).result).refresh_token)
                        cred.refreshToken = String(asJson(asJson(r.data).result).refresh_token);
                    cred.updatedAt = Date.now();
                    diag = "rt_ok";
                } else if (isTransientHttpStatus(r.statusCode)) {
                    stateFailureTransient = true;
                } else {
                    refreshExplicit = true; // refresh_token 已被明确拒绝
                }
            } catch (err) {
                if (errLooksTransient(err)) stateFailureTransient = true;
                else refreshExplicit = true;
            }
        }
        if (diag === "cached" && cred.state) {
            try {
                const r = await post4399(CHANNEL_COMMON.m4399.oauthApi, dev, {
                    state: cred.state,
                    source: "4399",
                    refresh: "1",
                });
                if (is4399Ok(asJson(r.data))) {
                    if (String(asJson(asJson(r.data).result).uid) !== String(cred.uid)) return null; // identity 变化拒绝会话（M1）
                    cred.state = String(asJson(asJson(r.data).result).state);
                    if (asJson(asJson(r.data).result).access_token)
                        cred.accessToken = String(asJson(asJson(r.data).result).access_token);
                    if (asJson(asJson(r.data).result).refresh_token)
                        cred.refreshToken = String(asJson(asJson(r.data).result).refresh_token);
                    cred.updatedAt = Date.now();
                    diag = "state_ok";
                } else if (isTransientHttpStatus(r.statusCode)) {
                    stateFailureTransient = true;
                } else {
                    stateFailureExplicit = true;
                }
            } catch (err) {
                if (errLooksTransient(err)) stateFailureTransient = true;
                else stateFailureExplicit = true;
            }
        }
        if (diag === "cached") {
            if (stateFailureTransient && !stateFailureExplicit && credUpdatedWithin(cred)) {
                diag = "cached_unverified"; // 瞬时故障 + 本地未证过期：放行旧 state
            } else {
                if (stateFailureTransient && !stateFailureExplicit)
                    markPrepareTransient(gid, "4399com");
                return null; // 明确拒绝/凭据过旧：不拿旧 state 登录
            }
        }
        if (
            refreshExplicit &&
            diag !== "rt_ok" &&
            cred.refreshToken === String(c.refreshToken || "")
        ) {
            cred.refreshToken = ""; // 死 refresh_token 清掉，下次直接走 state 校验
        }
        saveChannelCred(gs, "4399com", cred);
        saveState(state);
        return {
            channel: "4399com",
            sdkVersion: cfg.sdk_version,
            uid: cred.uid,
            session: cred.state,
            escapeSlash: true,
            extraReq: {
                is_unisdk_guest: 0,
                get_access_token: "1",
                realname: realnameJson(0, false),
            },
            extraSeed: { realname: realnameJson(0, false) },
            diag,
        };
    }
    Object.assign(ctx, {
        build4399Udid,
        build4399Device,
        post4399,
        is4399Ok,
        start4399Login,
        handle4399CallbackResponse,
        prepare4399Session,
    });
}
