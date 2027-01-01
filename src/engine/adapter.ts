// Copyright (C) 2026 lauxr and contributors
// SPDX-License-Identifier: GPL-3.0-only
// NetEase 多游戏多渠道切换 + MPay 扫码桥接（纯 Anywhere 实现）
// 渠道/游戏协议逻辑来自 Naptila/netease-android（GPL-3.0-only），面板 UI 为自有重写。
// Anywhere 语义：每次 process(ctx) 都是全新 JS 上下文，顶层变量不跨消息；
// 跨消息状态只放 Anywhere.store；ctx 只有 body 可写，head 只读——需要改
// status/响应头/请求头的流程在请求相用 Anywhere.http 代理后 Anywhere.respond
// 回填完整响应。Anywhere.http 无 SSRF 过滤，上游 host 白名单在引擎 fetchDirect
// 与本层代理入口双重校验（代理入口只转发被拦截的原始请求 URL）。

import type { AnywhereContext } from "./anywhere";
import {
    anywhereHttp,
    charsetOfHeaders,
    decodeBodyStrict,
    HOP_HEADER_RE_TOP,
    logWarn,
    objToPairs,
    PROCESS_DEADLINE_MS,
    PROXY_FIRST_RE,
    pairsToObj,
    redactSensitiveText,
    setProcessDeadline,
} from "./core/runtime";
import type { EngineEnv } from "./core/types";
import { createEngine } from "./services/engine-bootstrap";

interface EnginePayload {
    body?: unknown;
    status?: unknown;
    headers?: unknown;
    response?: { status?: unknown; headers?: unknown; body?: unknown };
    proxyFirst?: unknown;
    url?: unknown;
    setCookie?: unknown;
}

interface AdapterEnv extends EngineEnv {
    payload: EnginePayload | null | undefined;
    responded: boolean;
    proxyAttempted: boolean;
}

function proxyHostOf(url: unknown) {
    const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#:@]+)(?::\d+)?(?:[/?#]|$)/i.exec(
        String(url || "").trim(),
    );
    return m ? m[1].toLowerCase() : "";
}
function idempotencyClaim(env: AdapterEnv) {
    // 并发重复执行防护：对有副作用的路由按 method+url+body(+关键头)
    // 指纹在内存 store 里做在途标记。标记只防真正并发的重复请求，
    // process() 完成（成功或失败）后立即释放——模式 A→B→A 回切、
    // 登录失败后原样重试都不再被误拦 409。TTL 只是持有者被看门狗
    // 杀掉时 finally 没跑到的自愈期限（35 秒，覆盖 30 秒看门狗），
    // 不是完成后的冷却期。同步读-写在单 VM 内原子；store 不可用时
    // 放行（不阻断正常登录）。返回 null 表示并发重复，{} 表示无需
    // 标记，其余为释放句柄。
    const url = env.request.url,
        method = env.request.method;
    let ttl = 0,
        scope = "";
    if (env.phase === "request") {
        // proxy-first 回调（4399/VIVO/快手/exchange）在请求相就 claim：
        // 它们在同一 process 内代理+跑响应逻辑，若等响应相才 claim，
        // 并发重复回调会双双代理并重复消费一次性 code。
        if (PROXY_FIRST_RE.test(url)) {
            ttl = 35000;
            scope = "callback";
        } else if (
            /\/netease-panel\/api\/(?:account\/(?:remove|select)|clear|mode|game|qr_remember|vivo_sub|oppo_sub|uc_sub|verify|start\/[a-z0-9_]+|qr\/start|uc\/(?:login|send_sms)|m233\/(?:login|send_sms|captcha\/(?:create|verify))|token\/rotate|state\/reset|backup\/(?:export|import))(?:\?|$)/.test(
                url,
            )
        ) {
            ttl = 35000;
            scope = "panel";
        } else if (/\/__oppo_bridge\/(?:complete|auth_verify)(?:\?|$)/.test(url)) {
            ttl = 35000;
            scope = "oppo-bridge";
        } else if (/\/sdk\/uni_sauth(?:\?|$)/.test(url) && method === "POST") {
            ttl = 35000;
            scope = "sauth";
        }
    } else if (env.phase === "response") {
        if (
            /(?:oauth-callback\.html|game-subaccount-login|exchange_token|open\.kuaishou\.com(?::443)?\/oauth2\/)/.test(
                url,
            )
        ) {
            ttl = 35000;
            scope = "callback";
        }
    }
    if (!ttl) return {};
    try {
        const hdr = (n: unknown) => {
            for (const k of Object.keys(env.request.headers || {})) {
                if (k.toLowerCase() === n) return String(env.request.headers[k] || "");
            }
            return "";
        };
        // 指纹绑定鉴权材料：未认证请求与已认证请求指纹不同，
        // 不能在鉴权前毒化已认证请求的幂等 claim。
        const sign =
            hdr("x-client-sign") +
            "\n" +
            hdr("x-panel-token") +
            "\n" +
            hdr("origin") +
            "\n" +
            hdr("cookie");
        const material =
            scope +
            "\n" +
            method +
            "\n" +
            url +
            "\n" +
            sign +
            "\n" +
            (env.phase === "response"
                ? String(env.response && env.response.status) + "\n" + env.response!.body
                : env.request.body);
        let fp = "";
        try {
            fp = Anywhere.codec.hex.encode(
                Anywhere.crypto.sha256(Anywhere.codec.utf8.encode(material)),
            );
        } catch (_) {
            let h = 5381;
            for (let i = 0; i < material.length; i++)
                h = ((h << 5) + h + material.charCodeAt(i)) >>> 0;
            fp = "h" + h.toString(16) + "_" + material.length;
        }
        const key = "netease_idem_" + fp.slice(0, 48);
        const now = Date.now();
        const prevTs = Number(
            String(Anywhere.store.getString(key, false) || "").split(":")[0] || 0,
        );
        if (prevTs && now - prevTs < ttl && prevTs <= now + 60000) return null;
        // owner 区分同毫秒的先后持有者，释放时只删自己的标记，
        // 不误删释放后立刻重新取得的同指纹标记。
        let owner = "";
        try {
            const b = Anywhere.crypto.randomBytes(8);
            owner = Array.from(b)
                .map((x) => x.toString(16).padStart(2, "0"))
                .join("");
        } catch (_) {
            owner = Math.random().toString(16).slice(2) + now.toString(16);
        }
        const value = now + ":" + owner;
        Anywhere.store.set(key, value, false);
        if (Anywhere.store.getString(key, false) !== value) return null;
        // 内存 key 到期自清理，避免 distinct 指纹无界累积（上下文存活时）
        try {
            if (typeof setTimeout === "function") {
                const t = setTimeout(() => {
                    try {
                        if (Anywhere.store.getString(key, false) === value) {
                            Anywhere.store.delete(key, false);
                        }
                    } catch (_) {}
                }, ttl + 1000);
                if (t && typeof t.unref === "function") t.unref();
            }
        } catch (_) {}
        return { key, value };
    } catch (_) {
        return {};
    }
}
function releaseIdempotencyClaim(claim: { key?: string; value?: string } | null) {
    if (!claim || !claim.key) return;
    try {
        if (Anywhere.store.getString(claim.key, false) === claim.value) {
            Anywhere.store.delete(claim.key, false);
        }
    } catch (_) {}
}

export async function process(ctx: AnywhereContext) {
    setProcessDeadline(Date.now() + PROCESS_DEADLINE_MS);
    const rawBody = ctx.body || new Uint8Array(0);
    const decoded = decodeBodyStrict(rawBody, ctx.headers);
    const env: AdapterEnv = {
        phase: ctx.phase === "response" ? "response" : "request",
        request: {
            url: String(ctx.url || ""),
            method: String(ctx.method || "GET").toUpperCase(),
            headers: pairsToObj(ctx.headers),
            body: decoded.text,
            bodyBytes: rawBody,
            bodyDecodeOk: decoded.ok,
            charset: decoded.charset,
        },
        response: null,
        payload: null,
        responded: false,
        proxyAttempted: false,
        complete(payload) {
            if (!env.payload) env.payload = payload || {};
        },
    };
    if (env.phase === "response") {
        env.response = {
            status: ctx.status as number,
            headers: pairsToObj(ctx.headers),
            body: decoded.text,
            bodyBytes: rawBody,
            bodyDecodeOk: decoded.ok,
            charset: decoded.charset,
        };
    }
    const respondOnce = (payload: unknown) => {
        if (env.responded) return;
        env.responded = true;
        // headers 形状统一为 pairs 数组：Anywhere.respond 的文档形状
        // 是 [[name, value], ...]，对象形状在真机可能被丢弃/误解析。
        const out = Object.assign({}, payload) as {
            status?: number;
            headers?: unknown;
            body?: unknown;
        };
        if (out.headers && !Array.isArray(out.headers)) out.headers = objToPairs(out.headers);
        Anywhere.respond(
            out as { status: number; headers?: [string, string][]; body?: string | Uint8Array },
        );
    };
    const doneDirective = () => {
        try {
            if (typeof Anywhere.done === "function") Anywhere.done();
        } catch (_) {}
    };

    const idemClaim = idempotencyClaim(env);
    if (!idemClaim) {
        if (env.phase === "response") {
            doneDirective();
            return;
        }
        respondOnce({
            status: 409,
            headers: [
                ["Content-Type", "application/json; charset=utf-8"],
                ["Cache-Control", "no-store"],
            ],
            body: JSON.stringify({
                ok: false,
                error: "duplicate_request",
                msg: "相同操作正在进行中，请稍候重试",
            }),
        });
        return;
    }

    try {
        try {
            const engine = createEngine(env);
            await engine.main();
            const p = (env.payload || {}) as EnginePayload;
            if (env.phase === "response") {
                // 响应相只能回写 body；status/头只读。需改头流程已在请求相代理
                // 处理，此处若仍收到 status/headers 只记录不伪造成功。
                if (p.body !== undefined) ctx.body = Anywhere.codec.utf8.encode(String(p.body));
                else if (p.status || p.headers)
                    logWarn("netease: response-phase status/headers dropped (read-only)");
                doneDirective();
                return;
            }
            if (p.response) {
                respondOnce({
                    status: p.response.status || 200,
                    headers: objToPairs(p.response.headers).filter(
                        (h) => !HOP_HEADER_RE_TOP.test(h[0]),
                    ),
                    body: p.response.body || "",
                });
                return;
            }
            if (
                PROXY_FIRST_RE.test(env.request.url) ||
                p.proxyFirst ||
                p.url ||
                p.headers ||
                p.body !== undefined
            ) {
                const url = p.url || env.request.url;
                // 代理 URL 白名单：与原请求同 host，或引擎上游白名单内；
                // 其余一律不代理（防 payload 把带凭据请求导向任意 host）。
                const sameHost =
                    proxyHostOf(url) !== "" && proxyHostOf(url) === proxyHostOf(env.request.url);
                const allowedUpstream =
                    typeof engine.isAllowedUpstreamUrl === "function" &&
                    engine.isAllowedUpstreamUrl(url);
                if (!sameHost && !allowedUpstream) {
                    respondOnce({
                        status: 502,
                        headers: [
                            ["Content-Type", "application/json; charset=utf-8"],
                            ["Cache-Control", "no-store"],
                        ],
                        body: JSON.stringify({ ok: false, error: "blocked_proxy_host" }),
                    });
                    return;
                }
                let headers = (p.headers || env.request.headers) as Record<
                    string,
                    string | string[]
                >;
                if (!sameHost) {
                    // 跨 host 转发剥掉 Cookie/Authorization/面板 token，
                    // 不把原 host 的凭据泄漏给另一个上游。
                    headers = Object.assign({}, headers) as Record<string, string | string[]>;
                    for (const k of Object.keys(headers)) {
                        if (/^(cookie|authorization|x-panel-token)$/i.test(k)) delete headers[k];
                    }
                }
                const body = p.body !== undefined ? String(p.body) : rawBody;
                env.proxyAttempted = true; // 此后无论成败都必须 respond，禁止运行时重发原始请求
                // 预留 3 秒给代理回来后的 handleResponse + respond：
                // 代理本身吃满 deadline 时响应逻辑会被看门狗杀在半路，
                // 一次性 code 已消费却没落盘。剩余不足时 anywhereHttp
                // 抛 timeout，走下方 fail-closed 502，不发请求。
                const r = await anywhereHttp(
                    env.request.method,
                    String(url),
                    headers,
                    body,
                    20000,
                    3000,
                );
                const respEnv: AdapterEnv = Object.assign({}, env, {
                    phase: "response",
                    request: {
                        url,
                        method: env.request.method,
                        headers,
                        body: p.body !== undefined ? String(p.body) : decoded.text,
                        bodyBytes:
                            p.body !== undefined
                                ? Anywhere.codec.utf8.encode(String(p.body))
                                : rawBody,
                        bodyDecodeOk: p.body !== undefined ? true : decoded.ok,
                        charset: p.body !== undefined ? "utf-8" : decoded.charset,
                    },
                    response: {
                        status: r.status,
                        headers: r.headers,
                        body: r.body,
                        bodyBytes: r.bodyBytes,
                        bodyDecodeOk: decodeBodyStrict(r.bodyBytes, r.headerPairs).ok,
                        charset: charsetOfHeaders(r.headerPairs),
                    },
                    payload: null,
                });
                respEnv.complete = (payload) => {
                    if (!respEnv.payload) respEnv.payload = (payload || {}) as EnginePayload;
                };
                await createEngine(respEnv).handleResponse();
                const rp = (respEnv.payload || {}) as EnginePayload;
                let outHeaders = rp.headers
                    ? objToPairs(rp.headers)
                    : (r.headerPairs || []).slice();
                // 保留上游 Set-Cookie（回调种 cookie 不能被合成头吞掉）
                if (rp.headers && !outHeaders.some((h) => h[0].toLowerCase() === "set-cookie")) {
                    for (const h of r.headerPairs || [])
                        if (h[0].toLowerCase() === "set-cookie") outHeaders.push(h);
                }
                if (rp.setCookie) {
                    for (const c of Array.isArray(rp.setCookie) ? rp.setCookie : [rp.setCookie])
                        outHeaders.push(["Set-Cookie", String(c)]);
                }
                // 未改写 body 时保留 Content-Encoding 与原始压缩字节配对，
                // 绝不剥头后交付压缩字节；已改写为明文文本才剥除。
                const keepEncoding =
                    rp.body === undefined &&
                    (r.headerPairs || []).some(
                        (h) =>
                            h[0].toLowerCase() === "content-encoding" &&
                            !/^\s*(identity)?\s*$/i.test(String(h[1] || "")),
                    );
                outHeaders = outHeaders.filter((h) =>
                    keepEncoding && h[0].toLowerCase() === "content-encoding"
                        ? true
                        : !HOP_HEADER_RE_TOP.test(h[0]),
                );
                // body 已改写为 UTF-8 文本时，同步修正非 UTF-8 charset，避免 GBK 页乱码
                if (rp.body !== undefined) {
                    const cs = charsetOfHeaders(outHeaders);
                    if (cs && cs !== "utf-8" && cs !== "utf8") {
                        outHeaders = outHeaders.map((h) =>
                            h[0].toLowerCase() === "content-type"
                                ? [
                                      h[0],
                                      String(h[1]).replace(
                                          /charset\s*=\s*"?[a-z0-9._-]+"?/i,
                                          "charset=utf-8",
                                      ),
                                  ]
                                : h,
                        );
                    }
                }
                respondOnce({
                    status: rp.status || r.status,
                    headers: outHeaders,
                    body: rp.body !== undefined ? String(rp.body) : r.bodyBytes,
                });
                return;
            }
            if (env.proxyAttempted && !env.responded) {
                respondOnce({
                    status: 502,
                    headers: [["Content-Type", "application/json; charset=utf-8"]],
                    body: JSON.stringify({ ok: false, error: "proxy_no_response" }),
                });
                return;
            }
            doneDirective(); // 原样放行（ctx.body 未改动，原始 bytes 保真）
        } catch (e) {
            logWarn(
                "netease: " +
                    redactSensitiveText(
                        e && typeof e === "object" && "message" in e && e.message
                            ? String(e.message)
                            : String(e),
                    ),
            );
            if (env.responded) return;
            const isPanel = /\/netease-panel(?:\/|\?|$)/.test(env.request.url);
            const failClosedRoute =
                isPanel ||
                /\/sdk\/uni_sauth(?:\?|$)/.test(env.request.url) ||
                /\/mpay\/api\/users\/login\/qrcode\/exchange_token(?:\?|$)/.test(env.request.url) ||
                /\/__oppo_bridge\//.test(env.request.url);
            if (env.phase === "request" && (env.proxyAttempted || failClosedRoute)) {
                // 请求已代理发出（或面板请求）：必须 respond 明确错误，禁止
                // fail-open 让运行时重发原始请求（非幂等 POST 会重复提交）。
                respondOnce({
                    status: isPanel && !env.proxyAttempted ? 500 : 502,
                    headers: [
                        ["Content-Type", "application/json; charset=utf-8"],
                        ["Cache-Control", "no-store"],
                    ],
                    body: JSON.stringify({
                        ok: false,
                        error: redactSensitiveText(
                            e && typeof e === "object" && "message" in e && e.message
                                ? String(e.message)
                                : String(e),
                        ),
                    }),
                });
                return;
            }
            if (env.phase === "response") {
                try {
                    if (typeof Anywhere.exit === "function") Anywhere.exit();
                } catch (_) {}
                return;
            }
            doneDirective();
        }
    } finally {
        // 成功、失败、异常都释放：claim 只防并发，不做完成冷却。
        releaseIdempotencyClaim(idemClaim);
    }
}
