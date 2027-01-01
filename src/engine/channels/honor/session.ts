import type { ChannelCtx } from "../types";
import { asJson, type JsonView } from "../types";
// Channel section installed onto the shared factory context.
export function installHonorSession(ctx: ChannelCtx) {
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
    const { ensureHonorDevice, honorAggregateLogin, honorConfigLogin, honorExchangeOAuthCode } =
        ctx;
    async function prepareHonorSession(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "honor_sdk");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "honor_sdk");
        if (!cfg || !c || (!c.unionToken && !c.serviceToken)) return null;
        const dev = ensureHonorDevice(state, gid);
        const cred = Object.assign({}, c);
        let diag = "cached";

        let refreshed: JsonView | null = null;
        let honorTransient = false;
        // M4 明确拒绝否决权不跨凭据：unionToken 被 configLogin 直接
        // 证伪（unionExplicit）才否决会话；serviceToken 路径明确
        // 失败（stExplicit）只证伪 ST，不否决未被证伪的 unionToken。
        let unionExplicit = false;
        let stExplicit = false;
        const prevUnionOpenId =
            cred.unionToken && asJson(cred.unionToken).openId
                ? String(asJson(cred.unionToken).openId)
                : "";
        if (cred.unionToken && asJson(cred.unionToken).openId && asJson(cred.unionToken).token) {
            const cfgDiag: Record<string, unknown> = {};
            refreshed = await honorConfigLogin(
                cfg,
                asJson(cred.unionToken).openId,
                asJson(cred.unionToken).token,
                dev,
                cfgDiag,
            );
            if (refreshed) diag = "cfg_ok";
            else if (cfgDiag.transient) honorTransient = true;
            else unionExplicit = true;
        }
        if (!refreshed && cred.serviceToken) {
            const oauthDiag: Record<string, unknown> = {};
            const code = await honorExchangeOAuthCode(cfg, cred, dev, oauthDiag);
            if (code) {
                const aggDiag: Record<string, unknown> = {};
                refreshed = await honorAggregateLogin(cfg, code, dev, aggDiag);
                if (refreshed) diag = "st_ok";
                else if (aggDiag.transient) honorTransient = true;
                else stExplicit = true;
            } else if (oauthDiag.transient) {
                honorTransient = true;
            } else {
                stExplicit = true;
            }
        }
        if (refreshed) {
            if (
                prevUnionOpenId &&
                refreshed.unionToken &&
                String(asJson(refreshed.unionToken).openId || "") !== prevUnionOpenId
            ) {
                return null; // identity 变化拒绝会话（M1）
            }
            cred.unionToken = refreshed.unionToken;
            if (refreshed.displayName) cred.nick = refreshed.displayName;
            cred.updatedAt = Date.now();
            saveChannelCred(gs, "honor_sdk", cred);
            saveState(state);
        }
        if (!cred.unionToken || !asJson(cred.unionToken).openId || !asJson(cred.unionToken).token) {
            if (honorTransient) markPrepareTransient(gid, "honor_sdk"); // 混合 explicit+transient 也标 transient
            return null;
        }
        if (diag === "cached") {
            if (unionExplicit) {
                if (honorTransient) markPrepareTransient(gid, "honor_sdk");
                return null; // 会话 token 被直接证伪
            }
            if (!credUpdatedWithin(cred)) {
                if (honorTransient) markPrepareTransient(gid, "honor_sdk");
                return null; // 本地已证过期窗口外不放行
            }
            if (stExplicit)
                diag = "cached_unverified_explicit"; // M4 降级不冒充 valid
            else if (honorTransient) diag = "cached_unverified";
            else return null;
        }

        return {
            channel: "honor_sdk",
            sdkVersion: cfg.sdk_version,
            uid: String(asJson(cred.unionToken).openId),
            session: String(asJson(cred.unionToken).token),
            escapeSlash: false,
            extraReq: {
                is_unisdk_guest: 0,
                get_access_token: "1",
                realname: realnameJson(0, false),
            },
            extraSeed: {
                realname: realnameJson(0, false),
            },
            diag,
        };
    }
    Object.assign(ctx, { prepareHonorSession });
}
