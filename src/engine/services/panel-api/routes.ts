import { parseJsonObject } from "../../core/boundary";
import type { PersistedState } from "../../core/types";
import { asFields, type JsonObject, type ServiceCtx } from "../types";
export function installPanelRoutes(ctx: ServiceCtx) {
    const {
        GAMES,
        MODES,
        PANEL_BASE,
        PANEL_PATH,
        PANEL_TOKEN_GRACE_MS,
        PANEL_TOKEN_KEY,
        PANEL_TOKEN_TTL_MS,
        PENDING_LOGIN_TTL_MS,
        PLATFORM_ID,
        PLATFORM_LABEL,
        QR_POLL_CLAIM_TTL_MS,
        SCRIPT_VERSION,
        attachStateBase,
        channelTraits,
        clearChannelCreds,
        clearChannelPendingSlots,
        deepEqualJson,
        env,
        escapeXml,
        exportBackup,
        extractChannelUid,
        formatErr,
        freshAgeMs,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getModesForGame,
        getParamModeOverride,
        handleKuaishouCallback,
        htmlReply,
        importBackup,
        isPlainObject,
        jsonReply,
        listChannelContracts,
        loadState,
        m233AppLoginBySms,
        m233AppSendSms,
        m233CaptchaCreate,
        m233CaptchaVerify,
        parseQuery,
        persistentClaimFresh,
        pollBiliQr,
        pollHonorQr,
        pollHuaweiQr,
        pollMyAppQqQr,
        pollMyAppQr,
        pollOppoQr,
        pollVivoQr,
        qrExpiredByAge,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        randomHex,
        redirectReply,
        removeChannelAccount,
        req,
        resetAllStoredData,
        resolveGameId,
        safeJsonParse,
        saveChannelCred,
        saveState,
        selectChannelAccount,
        singleFlight,
        stateBackupWarning,
        storeRead,
        storeWrite,
        syncStateInPlace,
        timingSafeEqual,
        ucLoginBySms,
        ucSendSms,
        ucSwitchSubAccount,
        verifyChannelSession,
        vivoUseSubAccount,
    } = ctx;
    const {
        clearPendingForGame,
        ensurePanelToken,
        modeResponse,
        panelTokenValid,
        renderPanelHtml,
        startRedirectLogin,
        summarizeState,
    } = ctx;
    async function handlePanel(subPath: unknown, qs: unknown) {
        const path = String(subPath || "");
        const q = parseQuery(qs || "");
        const method = String(req.method || "GET").toUpperCase();
        ctx._lastSaveFailed = false;
        ctx._panelSaveGuard = path.indexOf("/api/") === 0;
        // GET status 纯只读：禁止任何 state 写入副作用
        if (path === "/api/status" && method === "GET") env.suppressStateWrites = true;
        // 面板 HTML 只需 token，不先全量解密 state（打开面板省一次
        // 解密+normalize+快照 clone）；其余路径照常 loadState。
        const state = (path === "" || path === "/" ? null : loadState()) as PersistedState;

        if (path === "" || path === "/") {
            if (method !== "GET" && method !== "HEAD") {
                return htmlReply("HTTP/1.1 405 Method Not Allowed", "<h3>Method Not Allowed</h3>");
            }
            // 渠道登录成功后从渠道域（4399/VIVO/OPPO）跨站跳回面板，
            // 顶层导航的 Sec-Fetch-Site 必为 cross-site，不能据此拒绝，
            // 否则登录成功落地即 403、刷新（same-origin/none）才好。
            // 跨站顶层导航读不到面板 token；真正要防的是 iframe 嵌入
            // 读取，已由 X-Frame-Options/CSP frame-ancestors 拦截，这里
            // 再按 Sec-Fetch-Dest 拒绝非 document 的嵌入式加载。
            const sfd = String(getHeader(req.headers, "Sec-Fetch-Dest") || "").toLowerCase();
            if (sfd && sfd !== "document") {
                return htmlReply("HTTP/1.1 403 Forbidden", "<h3>Forbidden</h3>");
            }
            try {
                const html = renderPanelHtml(ensurePanelToken(false));
                if (!html || html.indexOf("<html") === -1 || html.indexOf("X-Panel-Token") === -1) {
                    return htmlReply(
                        "HTTP/1.1 500 Internal Server Error",
                        "<h3>面板资源未注入</h3><p>模块构建不完整（面板源码 src/panel/ 未打包），请重新构建/更新模块，不要反复刷新。</p>",
                    );
                }
                return htmlReply("HTTP/1.1 200 OK", html);
            } catch (err) {
                return htmlReply(
                    "HTTP/1.1 500 Internal Server Error",
                    "<h3>面板凭证初始化失败</h3><p>" + escapeXml(formatErr(err)) + "</p>",
                );
            }
        }
        const ksCbMatch = /^\/kuaishou\/callback(?:\/([a-z0-9_]+))?$/.exec(path);
        if (ksCbMatch) {
            if (method !== "GET")
                return htmlReply("HTTP/1.1 405 Method Not Allowed", "<h3>Method Not Allowed</h3>");
            const pk = isPlainObject(state.pendingKuaishou) ? state.pendingKuaishou : null;
            const targetGid = ksCbMatch[1] || (pk && pk.gameId) || "";
            if (!getGame(targetGid)) {
                return htmlReply(
                    "HTTP/1.1 400 Bad Request",
                    "<h3>快手授权游戏不合法，请从面板重新发起</h3>",
                );
            }
            const res = await handleKuaishouCallback(state, targetGid, q);
            if (res.ok) {
                return redirectReply(
                    PANEL_BASE +
                        "?game=" +
                        encodeURIComponent(res.gameId as string) +
                        "&msg=kuaishou_ok",
                );
            }
            return htmlReply(
                "HTTP/1.1 200 OK",
                "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>快手授权</title></head>" +
                    "<body style='font-family:-apple-system,sans-serif;padding:24px;line-height:1.6'><h3>快手授权未完成</h3><p>" +
                    escapeXml(res.error || "授权失败") +
                    "</p><p><a href='" +
                    PANEL_PATH +
                    "?game=" +
                    encodeURIComponent(res.gameId as string) +
                    "'>返回控制面板</a></p></body></html>",
            );
        }
        // VIVO/OPPO 网页登录兜底直达链接：GET /start/<ch>?game= 创建
        // pending（含回调绑定）后 302 到渠道登录页。发起本身不写凭据，
        // 回调仍须通过 pending 时效/一次性消费与渠道绑定校验（VIVO
        // __nn 在场必匹配+Referer 域、OPPO nonce），故直达可用且不
        // 构成 login CSRF。
        const startPageMatch = /^\/start\/([a-z0-9_]+)$/.exec(path);
        if (
            startPageMatch &&
            channelTraits(startPageMatch[1]) &&
            channelTraits(startPageMatch[1])!.pendingRedirectUrl
        ) {
            if (method !== "GET")
                return htmlReply("HTTP/1.1 405 Method Not Allowed", "<h3>Method Not Allowed</h3>");
            const sfs2 = String(getHeader(req.headers, "Sec-Fetch-Site") || "").toLowerCase();
            if (sfs2 && sfs2 !== "same-origin" && sfs2 !== "none") {
                return htmlReply("HTTP/1.1 403 Forbidden", "<h3>请从控制面板发起登录</h3>");
            }
            if (q.game && !getGame(q.game))
                return htmlReply("HTTP/1.1 400 Bad Request", "<h3>未知游戏</h3>");
            const targetGid = q.game || resolveGameId(state.panelGame);
            const spSpec = channelTraits(startPageMatch[1])!;
            const existing = spSpec.pendingKey ? state[spSpec.pendingKey] : null;
            const anyFresh = listChannelContracts()
                .filter((s) => s.pendingKey)
                .map((s) => state[String(s.pendingKey)])
                .some((pp) => isPlainObject(pp) && freshAgeMs(pp.createdAt, PENDING_LOGIN_TTL_MS));
            if (isPlainObject(existing) && freshAgeMs(existing.createdAt, PENDING_LOGIN_TTL_MS)) {
                if (existing.gameId !== targetGid) {
                    return htmlReply(
                        "HTTP/1.1 409 Conflict",
                        "<h3>已有登录正在进行</h3><p>请先完成或等待过期后从控制面板重新发起。</p>",
                    );
                }
                return redirectReply(spSpec.pendingRedirectUrl!(existing));
            }
            if (anyFresh) {
                return htmlReply(
                    "HTTP/1.1 409 Conflict",
                    "<h3>已有登录正在进行</h3><p>请先完成或等待过期后从控制面板重新发起。</p>",
                );
            }
            const res = (await singleFlight("start:" + targetGid + ":" + startPageMatch[1], () =>
                startRedirectLogin(state, targetGid, startPageMatch[1]),
            )) as JsonObject;
            if (!res.ok || !res.url) {
                return htmlReply(
                    "HTTP/1.1 400 Bad Request",
                    "<h3>" +
                        escapeXml(res.error || "无法发起网页登录") +
                        "</h3><p><a href='" +
                        PANEL_PATH +
                        "'>返回控制面板</a></p>",
                );
            }
            return redirectReply(res.url);
        }
        if (path.indexOf("/start/") === 0) {
            return htmlReply(
                "HTTP/1.1 405 Method Not Allowed",
                "<h3>请从面板发起登录</h3><p><a href='" + PANEL_PATH + "'>返回控制面板</a></p>",
            );
        }
        if (path.indexOf("/api/") !== 0) {
            return htmlReply("HTTP/1.1 404 Not Found", "<h3>Not Found</h3>");
        }
        // 导入备份的密文文本可达数百 KB，单独放宽；其余 API 仍 64 KiB。
        const bodyLimit = path === "/api/backup/import" ? 1200000 : 65536;
        if (String(req.body || "").length > bodyLimit) {
            return jsonReply(413, { ok: false, error: "body_too_large" });
        }
        // 鉴权：Origin 必须存在且为面板源（面板同源 fetch 必带，
        // 缺失即非面板客户端，状态变更与只读 API 一律拒绝）+
        // Sec-Fetch-Site 同源 + token 校验。
        const origin = getHeader(req.headers, "Origin");
        if (origin && origin !== "https://mgbsdk.matrix.netease.com") {
            return jsonReply(403, { ok: false, error: "bad_origin" });
        }
        if (!origin && path !== "/api/status") {
            return jsonReply(403, { ok: false, error: "bad_origin" });
        }
        const secFetchSite = String(getHeader(req.headers, "Sec-Fetch-Site") || "").toLowerCase();
        if (secFetchSite && secFetchSite !== "same-origin") {
            return jsonReply(403, { ok: false, error: "bad_origin" });
        }
        if (!panelTokenValid(getHeader(req.headers, "X-Panel-Token"))) {
            return jsonReply(401, { ok: false, error: "unauthorized" });
        }
        // 状态变更一律 POST；只读 status 允许 GET（仍须 token）
        if (path === "/api/status") {
            if (method !== "GET" && method !== "POST") {
                return jsonReply(405, { ok: false, error: "method_not_allowed" });
            }
        } else if (method !== "POST") {
            return jsonReply(405, { ok: false, error: "method_not_allowed" });
        }
        // 面板参数 POST JSON body（game/id/ch/aid/sub/on/confirm，
        // on/confirm 为字符串 "1"/"0"）；query 保留兼容旧面板，body 优先。
        if (method === "POST" && String(req.body || "").trim()) {
            const bodyParams = parseJsonObject(String(req.body || ""));
            if (!bodyParams) {
                return jsonReply(400, { ok: false, error: "invalid_json" });
            }
            for (const k of [
                "game",
                "id",
                "ch",
                "aid",
                "sub",
                "on",
                "confirm",
                "sid",
                "captcha",
                "verifyTicket",
                "processToken",
                "rid",
            ]) {
                if (bodyParams[k] !== undefined && bodyParams[k] !== null) {
                    q[k] =
                        typeof bodyParams[k] === "boolean"
                            ? bodyParams[k]
                                ? "1"
                                : "0"
                            : String(bodyParams[k]);
                }
            }
        }
        // 无效 game 直接报错，不静默落默认游戏
        if (q.game && !getGame(q.game)) {
            return jsonReply(400, { ok: false, error: "unknown_game" });
        }
        const gid = q.game || resolveGameId(state.panelGame);
        if (
            q.game &&
            state.panelGame !== gid &&
            path !== "/api/status" &&
            path !== "/api/state/reset" &&
            path !== "/api/token/rotate" &&
            path !== "/api/backup/export" &&
            path !== "/api/backup/import"
        ) {
            state.panelGame = gid;
            if (!saveState(state)) return jsonReply(500, { ok: false, error: "保存失败，请重试" });
        }
        const gs = getGameState(state, gid);
        if (
            [
                "/api/mode",
                "/api/account/select",
                "/api/account/remove",
                "/api/clear",
                "/api/vivo_sub",
                "/api/oppo_sub",
                "/api/uc_sub",
            ].indexOf(path) !== -1 &&
            getModesForGame(gid).some((m) => persistentClaimFresh("prepare:" + gid + ":" + m.id))
        ) {
            return jsonReply(409, {
                ok: false,
                error: "channel_prepare_busy",
                message: "渠道登录正在进行中，请稍候再切换/删除",
            });
        }

        const startMatch = /^\/api\/start\/([a-z0-9_]+)$/.exec(path);
        if (startMatch) {
            try {
                // 双击/并发发起只生成一份 pending，后到者共享同一结果，
                // 不把先发起的 nonce/state 覆盖失效。
                const res = await singleFlight("start:" + gid + ":" + startMatch[1], () =>
                    startRedirectLogin(state, gid, startMatch[1]),
                );
                return jsonReply(200, res);
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }

        if (path === "/api/status") return jsonReply(200, summarizeState(state, gid));
        if (path === "/api/token/rotate") {
            try {
                return jsonReply(200, { ok: true, token: ensurePanelToken(true) });
            } catch (err) {
                return jsonReply(500, { ok: false, error: formatErr(err) });
            }
        }
        if (path === "/api/game") {
            // 面板切游戏：panelGame 已由上方通用逻辑持久化到 state
            // （保存失败已在那里报错，面板回退原游戏）；这里回读确认，
            // 刷新/重开面板时 status 按 panelGame 恢复上次游戏。
            if (state.panelGame !== gid) {
                state.panelGame = gid;
                if (!saveState(state))
                    return jsonReply(500, { ok: false, error: "保存失败，请重试" });
            }
            return jsonReply(200, summarizeState(state, gid));
        }
        if (path === "/api/state/reset") {
            // 清除全部登录数据：与其它状态变更同等鉴权（Origin +
            // Sec-Fetch-Site + X-Panel-Token + POST，见上方），另须
            // confirm=1 二次确认。state 未损坏时也允许（用户主动重置、
            // 坏密钥死锁解除都走这里），不再要求 state_not_corrupt。
            if (q.confirm !== "1") return jsonReply(400, { ok: false, error: "confirm_required" });
            // prepare 在途时清除会被对方随后的 saveState 复活，先拒绝。
            const prepareBusy = Object.keys(GAMES).some((g) =>
                MODES.some((m) => persistentClaimFresh("prepare:" + g + ":" + m.id)),
            );
            if (prepareBusy) {
                return jsonReply(409, {
                    ok: false,
                    error: "channel_prepare_busy",
                    message: "渠道登录正在进行中，请稍候再清除",
                });
            }
            const res = resetAllStoredData();
            if (!res.ok) {
                return jsonReply(500, {
                    ok: false,
                    error: "state_reset_failed",
                    message: "清除未完全成功，请重试",
                });
            }
            ctx._lastSaveFailed = false;
            ctx._lastBackupFailed = false;
            return jsonReply(200, { ok: true });
        }
        if (path === "/api/backup/export" || path === "/api/backup/import") {
            // 导出/导入备份：与其它状态变更同等鉴权（Origin +
            // Sec-Fetch-Site + X-Panel-Token + POST）。口令与备份文本
            // 只走 POST body，不进 URL/日志。导入整表覆盖现有数据，
            // 须 confirm=1 且无渠道 prepare 在途（防对方 save 复活）。
            const body = parseJsonObject(String(req.body || "{}"));
            if (!body) return jsonReply(400, { ok: false, error: "invalid_json" });
            if (path === "/api/backup/export") {
                // prepare 在途时导出会拿到轮换前的旧凭据快照，
                // 对方落盘后备份里的 refresh token 可能已失效；
                // 与导入/reset 同样先拒绝（409），稍候再导出。
                const prepareBusy = Object.keys(GAMES).some((g) =>
                    MODES.some((m) => persistentClaimFresh("prepare:" + g + ":" + m.id)),
                );
                if (prepareBusy) {
                    return jsonReply(409, {
                        ok: false,
                        error: "channel_prepare_busy",
                        message: "渠道登录正在进行中，请稍候再导出",
                    });
                }
                const res = exportBackup(state, body.password);
                if (!res.ok) {
                    const status =
                        res.error === "backup_state_corrupt"
                            ? 409
                            : res.error === "backup_crypto_unavailable"
                              ? 500
                              : 400;
                    return jsonReply(status, { ok: false, error: res.error });
                }
                return jsonReply(200, res);
            }
            if (q.confirm !== "1") return jsonReply(400, { ok: false, error: "confirm_required" });
            const prepareBusy = Object.keys(GAMES).some((g) =>
                MODES.some((m) => persistentClaimFresh("prepare:" + g + ":" + m.id)),
            );
            if (prepareBusy) {
                return jsonReply(409, {
                    ok: false,
                    error: "channel_prepare_busy",
                    message: "渠道登录正在进行中，请稍候再导入",
                });
            }
            const res = importBackup(body.backup, body.password);
            if (!res.ok) {
                const status =
                    res.error === "backup_import_failed" ||
                    res.error === "backup_crypto_unavailable"
                        ? 500
                        : 400;
                return jsonReply(status, { ok: false, error: res.error });
            }
            return jsonReply(200, res);
        }
        if (path === "/api/qr_remember") {
            const v = String(q.on || "").toLowerCase();
            state.qrRemember = v === "1" || v === "true";
            if (!saveState(state)) return jsonReply(500, { ok: false, error: "保存失败，请重试" });
            return jsonReply(200, { ok: true, qrRemember: state.qrRemember });
        }
        if (path === "/api/mode") {
            const id = String(q.id || "");
            if (getModesForGame(gid).some((m) => m.id === id)) {
                gs.activeMode = id;
                clearPendingForGame(state, gid, null);
                if (!saveState(state))
                    return jsonReply(500, { ok: false, error: "模式保存失败，请重试" });
                return jsonReply(200, modeResponse(state, gid));
            }
            return jsonReply(400, { ok: false, error: "unknown_mode" });
        }
        if (path === "/api/account/select") {
            const ch = String(q.ch || "");
            const aid = String(q.aid || "");
            if (!getChannelCfg(gid, ch) || !selectChannelAccount(gs, ch, aid)) {
                return jsonReply(400, { ok: false, error: "account_not_found" });
            }
            gs.activeMode = ch;
            clearPendingForGame(state, gid, ch);
            if (!saveState(state))
                return jsonReply(500, { ok: false, error: "账号切换保存失败，请重试" });
            return jsonReply(200, modeResponse(state, gid, { activeAccountId: aid }));
        }
        if (path === "/api/verify") {
            const res = await singleFlight("verify:" + gid + ":" + String(q.ch || ""), () =>
                verifyChannelSession(state, gid, q.ch),
            );
            return jsonReply(200, res);
        }
        if (path === "/api/account/remove") {
            const ch = String(q.ch || "");
            const aid = String(q.aid || "");
            if (!getChannelCfg(gid, ch))
                return jsonReply(400, { ok: false, error: "unknown_channel" });
            const res = removeChannelAccount(gs, ch, aid);
            if (!res.removed) return jsonReply(400, { ok: false, error: "account_not_found" });
            clearPendingForGame(state, gid, ch);
            if (res.remaining === 0 && gs.activeMode === ch) gs.activeMode = "ios";
            if (!saveState(state))
                return jsonReply(500, { ok: false, error: "删除保存失败，请重试" });
            return jsonReply(
                200,
                modeResponse(state, gid, {
                    remaining: res.remaining,
                    activeAccountId: res.activeId,
                }),
            );
        }
        if (path === "/api/clear") {
            const id = String(q.id || "");
            if (!getChannelCfg(gid, id))
                return jsonReply(400, { ok: false, error: "unknown_channel" });
            clearChannelCreds(gs, id);
            clearPendingForGame(state, gid, id);
            if (gs.activeMode === id) gs.activeMode = "ios";
            if (!saveState(state))
                return jsonReply(500, { ok: false, error: "清除保存失败，请重试" });
            return jsonReply(200, modeResponse(state, gid));
        }
        if (path === "/api/vivo_sub") {
            // 纳入 prepare claim：与渠道取票互斥，等待后重读最新凭据，
            // 不拿旧快照回滚已轮换的 token/cookies。
            const res = await singleFlight("prepare:" + gid + ":nearme_vivo", async () => {
                const cfg = getChannelCfg(gid, "nearme_vivo");
                const freshGs = getGameState(state, gid);
                const c = getChannelCred(freshGs, "nearme_vivo");
                const sub = String(q.sub || "");
                if (!cfg || !c || !sub) {
                    return { ok: false, httpStatus: 400, error: "VIVO 账号不存在，请重新登录" };
                }
                const found = (Array.isArray(c.subAccounts) ? c.subAccounts : []).find(
                    (x) => x.subOpenId === sub,
                );
                if (!found) {
                    return { ok: false, httpStatus: 400, error: "没找到这个小号，请刷新后重试" };
                }
                let useRes: JsonObject | null = null;
                try {
                    useRes = await vivoUseSubAccount(cfg, c.cookies || {}, found.subOpenId);
                } catch (_) {
                    useRes = null;
                }
                if (!useRes || !useRes.ok || !useRes.openToken) {
                    return { ok: false, error: "VIVO 小号切换失败，请重试" };
                }
                // 保存前重读：上游调用期间凭据可能已被并发流程更新，
                // 以最新凭据为基底只改小号字段，不回滚其它字段。
                const latest = loadState();
                if (latest.__stateCorrupt) {
                    return { ok: false, httpStatus: 500, error: "本地状态损坏，请重试" };
                }
                const latestGs = getGameState(latest, gid);
                const latestCred = getChannelCred(latestGs, "nearme_vivo");
                if (
                    !latestCred ||
                    !(Array.isArray(latestCred.subAccounts) ? latestCred.subAccounts : []).some(
                        (x) => asFields(x).subOpenId === sub,
                    )
                ) {
                    return { ok: false, httpStatus: 409, error: "账号状态已变化，请刷新后重试" };
                }
                const cred = Object.assign({}, latestCred);
                const prefix = String(cred.nick || "").split("-")[0];
                const nextNick = (prefix ? prefix + "-" : "") + found.nickName;
                const changed =
                    cred.subOpenId !== found.subOpenId ||
                    cred.openToken !== useRes.openToken ||
                    cred.nick !== nextNick ||
                    !deepEqualJson(cred.cookies || {}, useRes.cookies || {});
                cred.subOpenId = found.subOpenId;
                cred.nick = nextNick;
                cred.openToken = useRes.openToken;
                cred.cookies = useRes.cookies;
                if (changed) cred.updatedAt = Date.now();
                saveChannelCred(latestGs, "nearme_vivo", cred);
                clearPendingForGame(latest, gid, "nearme_vivo");
                if (!saveState(latest)) {
                    return { ok: false, httpStatus: 500, error: "VIVO 小号保存失败，请重试" };
                }
                syncStateInPlace(state, latest);
                attachStateBase(
                    state,
                    latest.__base ? latest.__base.raw : "",
                    latest,
                    latest.__base ? latest.__base.epoch : undefined,
                );
                return { ok: true };
            });
            return jsonReply(asFields(res).httpStatus || 200, res);
        }
        if (path === "/api/uc_sub") {
            try {
                const res = await singleFlight("uc_sub:" + gid, () =>
                    ucSwitchSubAccount(state, gid, String(q.sub || "")),
                );
                return jsonReply(200, res);
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }
        if (path === "/api/oppo_sub") {
            const res = await singleFlight("prepare:" + gid + ":oppo", async () => {
                const cfg = getChannelCfg(gid, "oppo");
                const sub = String(q.sub || "");
                // claim 内重读最新状态，不用请求开始时的旧快照覆盖
                const latest = loadState();
                if (latest.__stateCorrupt) {
                    return { ok: false, httpStatus: 500, error: "本地状态损坏，请重试" };
                }
                const latestGs = getGameState(latest, gid);
                const c = getChannelCred(latestGs, "oppo");
                if (!cfg || !c || !sub) {
                    return { ok: false, httpStatus: 400, error: "OPPO 账号不存在，请重新登录" };
                }
                const found = (Array.isArray(c.subAccounts) ? c.subAccounts : []).find(
                    (x) => x.subOpenId === sub,
                );
                if (!found) {
                    return { ok: false, httpStatus: 400, error: "没找到这个小号，请刷新后重试" };
                }
                const cred = Object.assign({}, c);
                const changed =
                    cred.chosenAccountId !== found.subOpenId || cred.nick !== found.nickName;
                cred.chosenAccountId = found.subOpenId;
                cred.nick = found.nickName;
                if (changed) cred.updatedAt = Date.now();
                saveChannelCred(latestGs, "oppo", cred);
                clearPendingForGame(latest, gid, "oppo");
                if (!saveState(latest)) {
                    return { ok: false, httpStatus: 500, error: "OPPO 小号保存失败，请重试" };
                }
                syncStateInPlace(state, latest);
                attachStateBase(
                    state,
                    latest.__base ? latest.__base.raw : "",
                    latest,
                    latest.__base ? latest.__base.epoch : undefined,
                );
                return { ok: true };
            });
            return jsonReply(asFields(res).httpStatus || 200, res);
        }
        if (path === "/api/qr/start") {
            const ch = String(q.ch || "");
            const qrSpec = channelTraits(ch);
            if (!qrSpec || !qrSpec.startQr) {
                return jsonReply(400, { ok: false, error: "这个渠道不支持扫码登录" });
            }
            try {
                const res = (await singleFlight("qrstart:" + gid + ":" + ch, () =>
                    qrSpec.startQr!(state, gid),
                )) as JsonObject;
                if (res && res.ok) {
                    // 把 pending sid 发给面板，poll 必须带回同一 sid，
                    // 旧二维码的轮询不能消费新二维码的 pending。
                    const fresh = loadState();
                    const pend = getGameState(fresh, gid).pendingQr[ch];
                    const sid = qrPendingSid(pend);
                    if (sid) res.sid = sid;
                }
                return jsonReply(200, res);
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }
        if (path === "/api/qr/poll") {
            const ch = String(q.ch || "");
            const confirm = q.confirm === "1";
            const pollFns = {
                bilibili_sdk: () => pollBiliQr(state, gid),
                huawei: () => pollHuaweiQr(state, gid),
                honor_sdk: () => pollHonorQr(state, gid, confirm),
                myapp: () => pollMyAppQr(state, gid),
                myapp_qq: () => pollMyAppQqQr(state, gid),
                nearme_vivo: () => pollVivoQr(state, gid),
                oppo: () => pollOppoQr(state, gid, q.captcha, q.verifyTicket, q.processToken),
            };
            if (!Object.hasOwn(pollFns, ch)) {
                return jsonReply(400, { status: "error", msg: "这个渠道不支持扫码登录" });
            }
            try {
                const pend = gs.pendingQr[ch];
                if (!pend) return jsonReply(200, { status: "expired", msg: "请先生成二维码" });
                // sid 绑定先于 done 判定：旧二维码轮询不能拿到新
                // 二维码的完成结果。
                const pendSid = qrPendingSid(pend);
                if (pendSid && (!q.sid || String(q.sid) !== pendSid)) {
                    return jsonReply(200, qrStaleResult());
                }
                if (pend.done) {
                    return jsonReply(
                        200,
                        freshAgeMs(pend.completedAt, 60000)
                            ? { status: "ok", nick: String(pend.nick || "") }
                            : { status: "expired", msg: "请先生成二维码" },
                    );
                }
                const sid = qrPendingSid(pend);
                if (!sid)
                    return jsonReply(200, { status: "expired", msg: "二维码状态异常，请重新生成" });
                if (!q.sid || String(q.sid) !== sid) {
                    return jsonReply(200, qrStaleResult());
                }
                if (qrExpiredByAge(pend)) {
                    if (!qrPollIsCurrent(gid, ch, sid)) return jsonReply(200, qrStaleResult());
                    delete gs.pendingQr[ch];
                    saveState(state);
                    return jsonReply(200, { status: "expired", msg: "二维码已过期，请重新生成" });
                }
                const claimId = randomHex(16);
                // confirm 与普通 poll 同 key 互斥（荣耀 grant 确认不能与
                // 轮询并发消费同一 code）
                const res = await singleFlight("qrpoll:" + gid + ":" + ch + ":" + sid, async () => {
                    // 跨上下文 claim fail-closed：拿不到 claim（已有新鲜
                    // claim / pending 已变 / 保存失败）就不打上游。
                    const fresh = loadState();
                    if (fresh.__stateCorrupt)
                        return { status: "error", msg: "本地状态损坏，请重新生成二维码" };
                    const fp = getGameState(fresh, gid).pendingQr[ch];
                    if (!fp || fp.done || qrPendingSid(fp) !== sid) return qrStaleResult();
                    if (fp.pollClaimId && freshAgeMs(fp.pollClaimAt, QR_POLL_CLAIM_TTL_MS)) {
                        return { status: "pending" };
                    }
                    fp.pollClaimId = claimId;
                    fp.pollClaimAt = Date.now();
                    if (!saveState(fresh)) return { status: "pending" };
                    const verify = loadState();
                    const vp = getGameState(verify, gid).pendingQr[ch];
                    if (!vp || vp.pollClaimId !== claimId) return { status: "pending" };
                    let pollRes: JsonObject | null = null;
                    try {
                        pollRes = (await pollFns[ch as keyof typeof pollFns]()) as JsonObject;
                        return pollRes;
                    } finally {
                        try {
                            const rel = loadState();
                            const relGs = getGameState(rel, gid);
                            const rp = relGs.pendingQr[ch];
                            if (rp && qrPendingSid(rp) === sid && rp.pollClaimId === claimId) {
                                if (
                                    pollRes &&
                                    !rp.done &&
                                    (pollRes.status === "ok" || pollRes.status === "expired")
                                ) {
                                    // 终态已消费二维码：poll 内的删除会被
                                    // saveState 三方合并当作「删除 vs claim
                                    // 修改」复活，这里以最新状态为准再删，
                                    // 保证一次性消费不被 claim 标记顶回。
                                    delete relGs.pendingQr[ch];
                                } else {
                                    delete rp.pollClaimId;
                                    delete rp.pollClaimAt;
                                }
                                saveState(rel);
                            }
                        } catch (_) {}
                    }
                });
                return jsonReply(200, res);
            } catch (err) {
                return jsonReply(200, { status: "error", msg: formatErr(err) });
            }
        }
        if (path === "/api/uc/recheck_poll") {
            const pr = isPlainObject(state.pendingUcRecheck) ? state.pendingUcRecheck : null;
            const reqRid = String(q.rid || "").slice(0, 64);
            if (
                pr &&
                pr.authCode &&
                (!reqRid || !pr.rid || pr.rid === reqRid) &&
                freshAgeMs(pr.createdAt, 900000)
            ) {
                const ac = String(pr.authCode);
                state.pendingUcRecheck = null;
                if (!saveState(state))
                    return jsonReply(500, { ok: false, error: "保存失败，请重试" });
                return jsonReply(200, { ok: true, done: true, authCode: ac });
            }
            return jsonReply(200, { ok: true, done: false });
        }
        if (path === "/api/uc/send_sms") {
            try {
                const body = parseJsonObject(String(req.body || "{}"));
                if (!body) return jsonReply(400, { ok: false, error: "invalid_json" });
                const targetGid = body.game ? (getGame(body.game) ? body.game : null) : gid;
                if (!targetGid) return jsonReply(400, { ok: false, error: "unknown_game" });
                return jsonReply(
                    200,
                    await singleFlight("uc_sms:" + targetGid, () =>
                        ucSendSms(state, targetGid, body.mobile, body.countryCode, body.authCode),
                    ),
                );
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }
        if (path === "/api/uc/login") {
            try {
                const body = parseJsonObject(String(req.body || "{}"));
                if (!body) return jsonReply(400, { ok: false, error: "invalid_json" });
                const targetGid = body.game ? (getGame(body.game) ? body.game : null) : gid;
                if (!targetGid) return jsonReply(400, { ok: false, error: "unknown_game" });
                return jsonReply(
                    200,
                    await singleFlight("uc_login:" + targetGid, () =>
                        ucLoginBySms(
                            state,
                            targetGid,
                            body.mobile,
                            body.smsCode,
                            body.countryCode,
                            body.authCode,
                        ),
                    ),
                );
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }
        if (path === "/api/m233/captcha/create") {
            try {
                const body = parseJsonObject(String(req.body || "{}"));
                if (!body) return jsonReply(400, { ok: false, error: "invalid_json" });
                const targetGid = body.game ? (getGame(body.game) ? body.game : null) : gid;
                if (!targetGid) return jsonReply(400, { ok: false, error: "unknown_game" });
                return jsonReply(
                    200,
                    await singleFlight("m233_captcha_create:" + targetGid, () =>
                        m233CaptchaCreate(state, targetGid),
                    ),
                );
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }
        if (path === "/api/m233/captcha/verify") {
            try {
                const body = parseJsonObject(String(req.body || "{}"));
                if (!body) return jsonReply(400, { ok: false, error: "invalid_json" });
                const targetGid = body.game ? (getGame(body.game) ? body.game : null) : gid;
                if (!targetGid) return jsonReply(400, { ok: false, error: "unknown_game" });
                return jsonReply(
                    200,
                    await singleFlight("m233_captcha_verify:" + targetGid, () =>
                        m233CaptchaVerify(state, targetGid, body.token, body.x),
                    ),
                );
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }
        if (path === "/api/m233/send_sms") {
            try {
                const body = parseJsonObject(String(req.body || "{}"));
                if (!body) return jsonReply(400, { ok: false, error: "invalid_json" });
                const targetGid = body.game ? (getGame(body.game) ? body.game : null) : gid;
                if (!targetGid) return jsonReply(400, { ok: false, error: "unknown_game" });
                return jsonReply(
                    200,
                    await singleFlight("m233_sms:" + targetGid, () =>
                        m233AppSendSms(state, targetGid, body.mobile, body.verificationToken),
                    ),
                );
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }
        if (path === "/api/m233/login") {
            try {
                const body = parseJsonObject(String(req.body || "{}"));
                if (!body) return jsonReply(400, { ok: false, error: "invalid_json" });
                const targetGid = body.game ? (getGame(body.game) ? body.game : null) : gid;
                if (!targetGid) return jsonReply(400, { ok: false, error: "unknown_game" });
                return jsonReply(
                    200,
                    await singleFlight("m233_login:" + targetGid, () =>
                        m233AppLoginBySms(state, targetGid, body.mobile, body.smsCode),
                    ),
                );
            } catch (err) {
                return jsonReply(200, { ok: false, error: formatErr(err) });
            }
        }

        return htmlReply("HTTP/1.1 404 Not Found", "<h3>Not Found</h3>");
    }
    Object.assign(ctx, { handlePanel });
}
