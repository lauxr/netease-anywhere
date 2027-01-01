// Shared Anywhere runtime helpers. Kept out of adapter.js so core and
// services can import them without cycling through the process() entry.
export function pairsToObj(pairs: unknown): Record<string, string | string[]> {
    // 同名头不折叠丢失：Set-Cookie 等多值头保留为数组，Cookie 多行合并，
    // 其余同名头保留数组。null 原型对象防 __proto__ 等头名污染。
    const o = Object.create(null),
        seen = Object.create(null);
    for (const p of (pairs || []) as Iterable<readonly unknown[]>) {
        const name = String(p[0]),
            lower = name.toLowerCase();
        const val = String(p[1] == null ? "" : p[1]);
        const key = seen[lower] || name;
        seen[lower] = key;
        if (!(key in o)) {
            o[key] = lower === "set-cookie" ? [val] : val;
            continue;
        }
        if (lower === "cookie") {
            o[key] = o[key] ? o[key] + "; " + val : val;
            continue;
        }
        if (Array.isArray(o[key])) o[key].push(val);
        else o[key] = [o[key], val];
    }
    return o;
}
export function objToPairs(o: unknown): [string, string][] {
    const out: [string, string][] = [];
    const rec = (o || {}) as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
        const v = rec[k];
        if (Array.isArray(v)) for (const item of v) out.push([k, String(item == null ? "" : item)]);
        else out.push([k, String(v == null ? "" : v)]);
    }
    return out;
}
export function charsetOfHeaders(headers: unknown): string {
    let ct = "";
    if (Array.isArray(headers)) {
        for (const p of headers)
            if (String(p[0]).toLowerCase() === "content-type") {
                ct = String(p[1] || "");
                break;
            }
    } else if (headers) {
        const rec = headers as Record<string, unknown>;
        for (const k of Object.keys(rec))
            if (k.toLowerCase() === "content-type") {
                ct = String(rec[k] || "");
                break;
            }
    }
    const m = /charset\s*=\s*"?([a-z0-9._-]+)"?/i.exec(ct);
    return m ? m[1].toLowerCase() : "";
}
function isValidUtf8(bytes: ArrayLike<number> | null | undefined) {
    const b = bytes || new Uint8Array(0);
    let i = 0;
    while (i < b.length) {
        const c = b[i];
        if (c < 0x80) {
            i++;
            continue;
        }
        let extra = 0,
            min = 0,
            cp = 0;
        if ((c & 0xe0) === 0xc0) {
            extra = 1;
            min = 0x80;
            cp = c & 0x1f;
        } else if ((c & 0xf0) === 0xe0) {
            extra = 2;
            min = 0x800;
            cp = c & 0x0f;
        } else if ((c & 0xf8) === 0xf0) {
            extra = 3;
            min = 0x10000;
            cp = c & 0x07;
        } else return false;
        if (i + extra >= b.length) return false;
        for (let j = 1; j <= extra; j++) {
            const cc = b[i + j];
            if ((cc & 0xc0) !== 0x80) return false;
            cp = (cp << 6) | (cc & 0x3f);
        }
        if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return false;
        i += extra + 1;
    }
    return true;
}
export function decodeBytesAs(
    bytes: Uint8Array | null | undefined,
    charset: unknown,
    fatal: unknown,
) {
    const cs = String(charset || "utf-8").toLowerCase();
    // 无 TextDecoder 时 Anywhere.codec.utf8.decode 可能以替换符吞掉
    // 非法序列；严格模式先自校验 UTF-8，保证 bodyDecodeOk 可靠。
    if (fatal && (cs === "utf-8" || cs === "utf8") && !isValidUtf8(bytes)) {
        throw new Error("invalid_utf8");
    }
    if (typeof TextDecoder === "function") {
        try {
            return new TextDecoder(cs, fatal ? { fatal: true } : undefined).decode(
                bytes || new Uint8Array(0),
            );
        } catch (e) {
            if (fatal) throw e;
        }
    }
    if (cs !== "utf-8" && cs !== "utf8") {
        // 无对应解码器（如 GBK 不可用）：Latin-1 字节保真解码，ASCII 结构
        // （JSON/HTML 标签/表单字段）不被破坏，非 ASCII 文本可能乱码但不丢字节。
        let out = "";
        const b = bytes || new Uint8Array(0);
        for (let i = 0; i < b.length; i += 8192) {
            out += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 8192)));
        }
        return out;
    }
    try {
        return Anywhere.codec.utf8.decode(bytes || new Uint8Array(0));
    } catch (_) {
        return "";
    }
}
export function bytesToText(bytes: Uint8Array, headers: unknown) {
    // 上游响应文本：先严格按 charset 解码；失败时非 UTF-8 走 Latin-1
    // 字节保真（不产生替换符二次损坏），UTF-8 才用替换符让 JSON 解析
    // 走失败分支。未改写响应始终交付原始 bytes，不经文本往返。
    const cs = charsetOfHeaders(headers) || "utf-8";
    try {
        return decodeBytesAs(bytes, cs, true);
    } catch (_) {
        return decodeBytesAs(bytes, cs, false);
    }
}
export function redactSensitiveText(text: string) {
    return String(text == null ? "" : text)
        .replace(
            /([?&](?:access_token|refresh_token|token|code|sessionid|session|openid|ticket|password|sign|key)=)[^&\s"']+/gi,
            "$1[redacted]",
        )
        .replace(
            /\b(access_token|refresh_token|idToken|sessionid|session|token|password|cookie|ssoid|openid|ticket|verificationToken)(\s*[:=]\s*)[^\s,;}"']+/gi,
            "$1$2[redacted]",
        )
        .replace(/\b[0-9a-f]{48,}\b/gi, "[redacted-hex]")
        .slice(0, 500);
}
export function decodeBodyStrict(
    bytes: Uint8Array,
    headers: unknown,
): { text: string; ok: boolean; charset: string } {
    // 被拦截消息的 body：严格按 charset 解码。失败时 text="" 且 ok=false，
    // 调用方必须保留原始 bytes 转发/透传，绝不把解码失败的空串当 body 发出。
    const charset = charsetOfHeaders(headers) || "utf-8";
    if (!bytes || bytes.length === 0) return { text: "", ok: true, charset };
    try {
        return { text: decodeBytesAs(bytes, charset, true), ok: true, charset };
    } catch (_) {
        return { text: "", ok: false, charset };
    }
}
export function logWarn(msg: unknown) {
    try {
        if (
            typeof Anywhere === "object" &&
            Anywhere &&
            Anywhere.log &&
            typeof Anywhere.log.warning === "function"
        ) {
            Anywhere.log.warning(redactSensitiveText(String(msg)));
            return;
        }
    } catch (_) {}
    try {
        console.log(redactSensitiveText(String(msg)));
    } catch (_) {}
}
export const HOP_HEADER_RE_TOP =
    /^(content-length|content-encoding|transfer-encoding|connection)$/i;
export const PROXY_STRIP_RE =
    /^(host|content-length|content-encoding|transfer-encoding|connection|accept-encoding|x-netease-bypass)$/i;
// 需要改 status/响应头（跳转、Content-Type、剥 x-uni-encryption）的流程：
// Anywhere 响应相头只读、只能回写 body，故在请求相代理后跑响应逻辑，再以
// 完整 status/headers/body respond。4399/VIVO 回调、exchange_token、快手 OAuth。
// OPPO 网页注入由引擎按 pending 状态以 payload.proxyFirst 动态决定。
export const PROXY_FIRST_RE =
    /^https:\/\/(?:open\.kuaishou\.com(?::443)?\/oauth2\/(?:authorize|web\/api\/(?:grant|redirect))|m\.4399api\.com(?::443)?\/openapi\/oauth-callback\.html|joint\.vivo\.com\.cn(?::443)?\/game-subaccount-login|service\.mkey\.163\.com(?::443)?\/mpay\/api\/users\/login\/qrcode\/exchange_token)(?:\?|$)/i;

// 全局 deadline：process() 起 26 秒（面板约 28 秒、看门狗 30 秒，
// 留出回填余量）。每次 process 都是全新上下文，顶层变量即本请求
// 的 deadline；anywhereHttp 的 timeout 一律按剩余时间封顶，串联
// 多次上游请求也不能把总时长拖过 deadline。剩余不足以发出一次
// 有意义的请求时直接抛 timeout，不再发注定被看门狗杀掉的请求
// （非幂等 POST 发出后被杀会留下未知结果）。
export const PROCESS_DEADLINE_MS = 26000;
export const MIN_HTTP_TIMEOUT_MS = 500;
let _processDeadlineAt = 0;
export function setProcessDeadline(at: unknown) {
    _processDeadlineAt = Number(at) || 0;
}
export function getProcessDeadline() {
    return _processDeadlineAt;
}
export async function anywhereHttp(
    method: unknown,
    url: string,
    headersObj: unknown,
    body: unknown,
    timeoutMs: unknown,
    reserveMs: unknown,
) {
    let timeout = Number(timeoutMs) || 15000;
    if (_processDeadlineAt > 0) {
        // reserveMs：响应回来后还要跑的本地处理预留（proxy 的
        // handleResponse + respond），从可用窗口里先扣掉。
        const remaining = _processDeadlineAt - Date.now() - (Number(reserveMs) || 0);
        if (remaining < MIN_HTTP_TIMEOUT_MS) throw new Error("timeout");
        if (timeout > remaining) timeout = remaining;
    }
    const headers = objToPairs(headersObj).filter((p) => !PROXY_STRIP_RE.test(p[0]));
    const upper = String(method || "GET").toUpperCase();
    const req: {
        url: string;
        method: string;
        headers: [string, string][];
        redirect: "manual";
        timeout: number;
        body?: string | Uint8Array;
    } = { url: String(url || ""), method: upper, headers, redirect: "manual", timeout };
    const hasBody =
        body !== undefined &&
        body !== null &&
        (typeof body !== "string" || body.length > 0) &&
        !(body instanceof Uint8Array && body.length === 0);
    if (hasBody && upper !== "GET" && upper !== "HEAD") req.body = body as string | Uint8Array;
    const r = await Anywhere.http.request(req);
    return {
        status: r.status,
        headers: pairsToObj(r.headers),
        headerPairs: r.headers || [],
        bodyBytes: r.body || new Uint8Array(0),
        body: bytesToText(r.body, r.headers),
        url: r.url || String(url || ""),
    };
}
