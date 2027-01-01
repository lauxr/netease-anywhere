import type { JsonObject, ServiceCtx } from "./types";
export function createRouter(deps: ServiceCtx) {
    const {
        MPAY_CONFIG_RE,
        MPAY_CREATE_LOGIN_RE,
        MPAY_EXCHANGE_TOKEN_RE,
        MPAY_GAME_USER_RE,
        MPAY_LOGIN_METHODS_RE,
        MPAY_QUERY_RE,
        MPAY_USERS_API_RE,
        OPPO_BRIDGE_RE,
        PANEL_PATH,
        PANEL_RE,
        SAUTH_PLAN_PREFIX,
        SAUTH_RE,
        UC_RECHECK_CB_RE,
        doneOnce,
        env,
        escapeXml,
        formatErr,
        getEffectiveMode,
        getGame,
        getGameState,
        handleMpayConfigResponse,
        handleMpayCreateLoginRequest,
        handleMpayCreateLoginResponse,
        handleMpayExchangeTokenRequest,
        handleMpayExchangeTokenResponse,
        handleMpayGameUserRequest,
        handleMpayLoginMethodsResponse,
        handleMpayQrQueryResponse,
        handleMpayUsersApiRequest,
        handlePanel,
        handleUniSauthRequest,
        handleUniSauthResponse,
        htmlReply,
        isAllowedUpstreamUrl,
        jsonReply,
        loadState,
        log,
        matchChannelRequest,
        matchChannelResponse,
        readSauthPlans,
        req,
        resp,
    } = deps;
    // ── Two-Stage Router (Anywhere phase 0 request / phase 1 response) ──

    // 非法 body（charset 严格解码失败）fail-closed：面板/sauth/MPay/
    // OPPO bridge 的请求体解不开就合成 400，绝不把空串/乱码当 body
    // 继续处理或透传登错账号。响应体解不开同理在各 handler 入口拦截。
    function requestBodyInvalid(url: string) {
        if (!req || req.bodyDecodeOk !== false) return false;
        return (
            PANEL_RE.test(url) ||
            SAUTH_RE.test(url) ||
            OPPO_BRIDGE_RE.test(url) ||
            MPAY_CREATE_LOGIN_RE.test(url) ||
            MPAY_EXCHANGE_TOKEN_RE.test(url) ||
            MPAY_USERS_API_RE.test(url) ||
            MPAY_GAME_USER_RE.test(url)
        );
    }

    async function handleRequest() {
        if (!req) return doneOnce({});
        const url = String(req.url || "");
        if (requestBodyInvalid(url)) {
            return jsonReply(400, {
                ok: false,
                error: "invalid_body_encoding",
                message: "请求内容编码不合法，已阻止处理",
            });
        }

        const panelMatch = PANEL_RE.exec(url);
        if (panelMatch) return handlePanel(panelMatch[1] || "", panelMatch[2] || "");

        const chReqHandler = matchChannelRequest(url);
        if (chReqHandler) return chReqHandler();

        if (MPAY_CREATE_LOGIN_RE.test(url)) return handleMpayCreateLoginRequest();
        if (MPAY_EXCHANGE_TOKEN_RE.test(url)) return handleMpayExchangeTokenRequest();

        const mpayUsersMatch = MPAY_USERS_API_RE.exec(url);
        if (mpayUsersMatch)
            return handleMpayUsersApiRequest(mpayUsersMatch[1] || "", mpayUsersMatch[2] || "");

        const mpayGameUserMatch = MPAY_GAME_USER_RE.exec(url);
        if (mpayGameUserMatch) {
            return handleMpayGameUserRequest(
                mpayGameUserMatch[1] || "",
                mpayGameUserMatch[2] || "",
                mpayGameUserMatch[3] || "",
            );
        }

        const sauthMatch = SAUTH_RE.exec(url);
        if (sauthMatch) return handleUniSauthRequest(sauthMatch);

        return doneOnce({});
    }

    async function handleResponse() {
        if (!req || !resp) return doneOnce({});
        const url = String(req.url || "");

        const chRespHandler = matchChannelResponse(url);
        if (chRespHandler) return chRespHandler();

        const mpayLmMatch = MPAY_LOGIN_METHODS_RE.exec(url);
        if (mpayLmMatch) return handleMpayLoginMethodsResponse(mpayLmMatch[1] || "");

        const mpayCfgMatch = MPAY_CONFIG_RE.exec(url);
        if (mpayCfgMatch) return handleMpayConfigResponse(mpayCfgMatch[1] || "");

        if (MPAY_CREATE_LOGIN_RE.test(url)) return handleMpayCreateLoginResponse();
        if (MPAY_QUERY_RE.test(url)) return handleMpayQrQueryResponse();
        if (MPAY_EXCHANGE_TOKEN_RE.test(url)) return handleMpayExchangeTokenResponse();

        const sauthMatch = SAUTH_RE.exec(url);
        if (sauthMatch) return handleUniSauthResponse(sauthMatch);

        return doneOnce({});
    }

    // 异常 fail-closed 判定：只有明确可透传才放行（doneOnce({})）。
    // - 面板/exchange/OPPO bridge：合成错误，绝不透传。
    // - sauth 请求：渠道模式或模式不可确定（state 读失败等）合成
    //   错误；明确 ios/official 才透传原载荷。
    // - sauth 响应：有 channel plan 或 plan 不可确定时合成错误 body；
    //   无 plan / ios_reset / official 透传原登录响应（账号本就正确）。
    // - MPay create/query/users/login_methods/config：透传即普通
    //   扫码/真实账号流程，不注入不错登，可放行。
    function sauthChannelModeOrUnknown(match: unknown) {
        try {
            const gid = (match as RegExpExecArray)[2] || "";
            if (!getGame(gid)) return true;
            const state = loadState();
            if (state.__stateCorrupt) return true;
            const mode = getEffectiveMode(gid, getGameState(state, gid));
            return mode !== "ios" && mode !== "official";
        } catch (_) {
            return true;
        }
    }
    function syntheticError(status: unknown, error: unknown) {
        if (env.phase === "response") {
            return doneOnce({
                status,
                headers: {
                    "Content-Type": "application/json; charset=utf-8",
                    "Cache-Control": "no-store",
                },
                body: JSON.stringify({ code: status, ok: false, error }),
            });
        }
        return jsonReply(status, {
            ok: false,
            code: status,
            error,
            message: "登录处理异常，已阻止登录以免登错账号，请重试",
        });
    }
    function handleRouterError(err: unknown) {
        const msg = formatErr(err);
        log("UNHANDLED", msg);
        const url = req ? String(req.url || "") : "";
        if (PANEL_RE.test(url)) {
            if (env.phase === "response") return syntheticError(500, msg);
            if (url.indexOf(PANEL_PATH + "/api/") !== -1) {
                return jsonReply(500, { ok: false, error: msg });
            }
            return htmlReply(200, "<h3>面板异常</h3><pre>" + escapeXml(msg) + "</pre>");
        }
        if (
            MPAY_EXCHANGE_TOKEN_RE.test(url) ||
            OPPO_BRIDGE_RE.test(url) ||
            UC_RECHECK_CB_RE.test(url)
        ) {
            return syntheticError(502, "login_handler_failed");
        }
        const sauthMatch = SAUTH_RE.exec(url);
        if (sauthMatch) {
            if (env.phase === "response") {
                let plan: JsonObject | null = null;
                try {
                    // 直接读槽做存在性检查：槽内有 channel plan 就
                    // fail-closed，不按 uid 猜这条响应属于哪条 plan。
                    const plans = readSauthPlans(SAUTH_PLAN_PREFIX + (sauthMatch[2] || ""));
                    plan = plans.find((pl) => pl.kind === "channel") || null;
                } catch (_) {
                    return syntheticError(502, "sauth_handler_failed");
                }
                if (plan) {
                    return syntheticError(502, "sauth_handler_failed");
                }
                return doneOnce({});
            }
            if (sauthChannelModeOrUnknown(sauthMatch)) {
                return syntheticError(502, "sauth_handler_failed");
            }
            return doneOnce({});
        }
        return doneOnce({});
    }

    async function main() {
        if (env.phase === "response") return handleResponse();
        return handleRequest();
    }

    return {
        main: async () => {
            try {
                await main();
            } catch (err) {
                handleRouterError(err);
            }
        },
        handleResponse: async () => {
            try {
                await handleResponse();
            } catch (err) {
                handleRouterError(err);
            }
        },
        // adapter 代理入口复用同一上游白名单（同 host 或白名单内才代理）
        isAllowedUpstreamUrl,
    };
}
