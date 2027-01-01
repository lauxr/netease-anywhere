import * as z from "zod/mini";
import type { ChannelCtx, JsonObject } from "../types";
export function installBilibili(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        credUpdatedWithin,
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
        qrExpiredByAge,
        qrMsgLooksExpired,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        resolveGameId,
        resp,
        safeHostUrl,
        saveChannelCred,
        saveState,
    } = ctx;
    // ── Channel 2: Bilibili ───────────────────────────────────

    function biliSign(params: Record<string, unknown>, appKey: unknown) {
        const keys = Object.keys(params).sort();
        let plain = "";
        for (const k of keys) {
            if (k !== "sign" && params[k] !== undefined && params[k] !== null) {
                plain += String(params[k]);
            }
        }
        return md5Hex(plain + appKey);
    }

    async function startBiliQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "bilibili_sdk");
        if (!cfg) return { ok: false, error: "当前游戏未配置 B 站渠道" };
        const gs = getGameState(state, gid);
        const params: Record<string, unknown> = {
            game_id: cfg.bili_game_id,
            timestamp: String(Math.floor(Date.now() / 1000)),
        };
        params.sign = biliSign(params, cfg.app_key);
        const resp = await fetchDirect(
            CHANNEL_COMMON.bilibili.qrGenUrl,
            "POST",
            {
                "Content-Type": "application/x-www-form-urlencoded",
            },
            encodeForm(params),
        );
        const data = jsonObj(resp.body);
        const qr = z.looseObject({ code: z.literal(0), ticket: z.string() }).safeParse(data);
        if (!qr.success || !qr.data.ticket) {
            return { ok: false, error: "B站二维码生成失败 code=" + data.code };
        }
        const ticket = String(data.ticket);
        const redirectUrl =
            safeHostUrl(data.redirect_url || "", ["bilibili.com", "biligame.com"]) ||
            "https://game.bilibili.com/sdk/scanH5/";
        const gameBaseId =
            data.game_base_id !== undefined && data.game_base_id !== null
                ? String(data.game_base_id)
                : "";
        const sep = redirectUrl.indexOf("?") === -1 ? "?" : "&";
        const qrContent =
            redirectUrl +
            sep +
            "ticket=" +
            quoteStrict(ticket) +
            "&fromNative=false&id=" +
            quoteStrict(gameBaseId);
        gs.pendingQr.bilibili_sdk = { ticket, sid: randomHex(16), createdAt: Date.now() };
        if (!saveState(state)) return { ok: false, error: "登录状态保存失败，请重试" }; // M6
        return { ok: true, kind: "text", qrText: qrContent, tip: "请使用哔哩哔哩 App 扫码登录" };
    }

    async function pollBiliQr(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "bilibili_sdk");
        const gs = getGameState(state, gid);
        const p = gs.pendingQr.bilibili_sdk;
        if (!cfg || !p || !p.ticket) return { status: "expired", msg: "请先生成二维码" };
        const sid = qrPendingSid(p);
        if (qrExpiredByAge(p)) {
            if (!qrPollIsCurrent(gid, "bilibili_sdk", sid)) return qrStaleResult();
            delete gs.pendingQr.bilibili_sdk;
            saveState(state);
            return { status: "expired", msg: "二维码已过期，请重新生成" };
        }
        const params: Record<string, unknown> = {
            game_id: cfg.bili_game_id,
            is_gov_ver: "1",
            merchant_id: "",
            ticket: p.ticket,
            timestamp: String(Math.floor(Date.now() / 1000)),
            zone_id: "",
        };
        params.sign = biliSign(params, cfg.app_key);
        let resp;
        try {
            resp = await fetchDirect(
                CHANNEL_COMMON.bilibili.qrPollUrl,
                "POST",
                {
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                encodeForm(params),
            );
        } catch (err) {
            if (errLooksTransient(err)) {
                return {
                    status: "network_error",
                    msg: "B站扫码状态查询暂时失败，正在重试，二维码未失效",
                };
            }
            if (!qrPollIsCurrent(gid, "bilibili_sdk", sid)) return qrStaleResult();
            delete gs.pendingQr.bilibili_sdk;
            saveState(state);
            return { status: "error", msg: "B站扫码状态查询失败，请重新生成二维码" };
        }
        let data: JsonObject = {};
        try {
            data = jsonObj(resp.body);
        } catch (_) {}
        if (data.code === 0 && data.access_key && data.uid) {
            if (!qrPollIsCurrent(gid, "bilibili_sdk", sid)) return qrStaleResult();
            const cred = {
                uid: String(data.uid),
                accessKey: String(data.access_key),
                nick: String(data.uname || data.uid),
                // 无 expires 置未知（0），不发明 30 天有效期（M2）；
                // 瞬时判定改看 updatedAt。
                expires: Number(data.expires || 0) || 0,
                updatedAt: Date.now(),
            };
            saveChannelCred(gs, "bilibili_sdk", cred);
            delete gs.pendingQr.bilibili_sdk;
            gs.activeMode = "bilibili_sdk";
            if (!saveState(state)) {
                return { status: "network_error", msg: "B站登录保存失败，正在重试" }; // M6 不报 ok
            }
            notify((game ? game.name : gid) + " B站 登录成功", cred.nick, "已切换当前模式为 B站");
            return { status: "ok", nick: cred.nick };
        }
        const biliMsg = String(data.message || data.msg || "");
        if (Number(data.code) === 86038 || qrMsgLooksExpired(biliMsg)) {
            if (!qrPollIsCurrent(gid, "bilibili_sdk", sid)) return qrStaleResult();
            delete gs.pendingQr.bilibili_sdk;
            saveState(state);
            return { status: "expired", msg: "二维码已过期，请重新生成" };
        }
        // poll 失败分类统一（M8）：瞬时 network_error 保留 pending，
        // 明确拒绝 error 删 pending。
        if (isTransientHttpStatus(resp.statusCode) || Number(data.code) <= -500) {
            return {
                status: "network_error",
                msg: "B站扫码状态查询暂时失败，正在重试，二维码未失效",
            };
        }
        if (Number(resp.statusCode) >= 400) {
            if (!qrPollIsCurrent(gid, "bilibili_sdk", sid)) return qrStaleResult();
            delete gs.pendingQr.bilibili_sdk;
            saveState(state);
            return { status: "error", msg: "B站扫码状态查询失败，请重新生成二维码" };
        }
        return { status: "pending", code: data.code };
    }

    async function prepareBiliSession(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "bilibili_sdk");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "bilibili_sdk");
        if (!cfg || !c || !c.uid || !c.accessKey) return null;
        const cred = Object.assign({}, c);
        let diag = "cached";
        let autoFailureTransient = false;
        try {
            const params: Record<string, unknown> = {
                access_key: cred.accessKey,
                game_id: cfg.bili_game_id,
                is_gov_ver: "1",
            };
            params.sign = biliSign(params, cfg.app_key);
            // 上游形式：参数走 query、POST 无 body（改 form body 无证据
            // 且可能被上游拒收，恢复 query）。
            const resp = await fetchDirect(
                CHANNEL_COMMON.bilibili.autoLoginUrl + "?" + encodeForm(params),
                "POST",
                {},
            );
            let data: JsonObject = {};
            try {
                data = jsonObj(resp.body);
            } catch (_) {
                data = {};
            }
            if (data.code === 0 && data.uid) {
                if (String(data.uid) !== String(cred.uid)) return null; // identity 变化拒绝会话（M1）
                if (data.access_key) cred.accessKey = String(data.access_key);
                if (data.uname) cred.nick = String(data.uname);
                // auto_ok 续窗（M2）：上游给 expires 用上游的；没给则
                // 置未知（0），不沿用已过期的旧 expires 判死后续瞬时
                // 放行——瞬时判定改看刚刷新的 updatedAt。
                cred.expires = Number(data.expires || 0) || 0;
                cred.updatedAt = Date.now();
                saveChannelCred(gs, "bilibili_sdk", cred);
                saveState(state);
                diag = "auto_ok";
            } else if (
                isTransientHttpStatus(resp.statusCode) ||
                Number(data.code) <= -500 ||
                data.code === undefined
            ) {
                autoFailureTransient = true; // 5xx/服务内部错误：瞬时故障
            }
            // 其余 HTTP 200 业务码为明确鉴权拒绝，下面 fail-closed。
        } catch (err) {
            if (errLooksTransient(err)) autoFailureTransient = true;
        }
        if (diag !== "auto_ok") {
            const nowSec = Math.floor(Date.now() / 1000);
            const expires = Number(cred.expires || 0);
            if (expires > 0 && expires <= nowSec) return null; // 已知过期：绝不放行
            const locallyValid = expires > nowSec + 60 || (expires <= 0 && credUpdatedWithin(cred));
            if (autoFailureTransient && locallyValid) {
                diag = "cached_unverified";
            } else {
                if (autoFailureTransient && !(expires > 0 && expires <= nowSec)) {
                    markPrepareTransient(gid, "bilibili_sdk");
                }
                return null; // 明确拒绝/本地已过期：fail-closed
            }
        }
        return {
            channel: "bilibili_sdk",
            sdkVersion: cfg.sdk_version,
            uid: cred.uid,
            session: cred.accessKey,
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
    Object.assign(ctx, { biliSign, startBiliQr, pollBiliQr, prepareBiliSession });
}
