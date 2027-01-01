import type { EngineCore } from "./types";
export function createCoreUtils(core: EngineCore) {
    let settled = false;

    function doneOnce(payload: unknown) {
        if (settled) return;
        settled = true;
        core.env.complete(payload);
    }

    function log(tag: string, detail: unknown) {
        if (!core.DEBUG) return;
        const msg = "[netease-all] " + tag + (detail ? " | " + String(detail) : "");
        try {
            if (
                typeof Anywhere === "object" &&
                Anywhere &&
                Anywhere.log &&
                typeof Anywhere.log.info === "function"
            ) {
                Anywhere.log.info(msg);
                return;
            }
        } catch (_) {}
        if (typeof console === "object" && console && typeof console.log === "function") {
            console.log(msg);
        }
    }

    function notify(title: unknown, sub: unknown, detail: unknown) {
        log(String(title) + " " + String(sub), detail);
    }

    function isPlainObject(v: unknown) {
        return v !== null && typeof v === "object" && !Array.isArray(v);
    }

    function findHeaderKey(headers: unknown, name: string) {
        const lower = name.toLowerCase();
        return Object.keys(headers || {}).find((k) => k.toLowerCase() === lower);
    }

    function getHeader(headers: Record<string, unknown>, name: string) {
        const k = findHeaderKey(headers, name);
        if (!k) return "";
        const v = headers[k];
        // 多值头在适配层保留为数组；Set-Cookie 返回数组供 cookie 合并，
        // 其余单值语义的头取第一个，避免 String(array) 拼逗号污染。
        if (Array.isArray(v))
            return name.toLowerCase() === "set-cookie" ? v : String(v[0] == null ? "" : v[0]);
        return v;
    }

    // JSON 解析：失败/空文本返回 fallback（默认 null），不把非 JSON 响应
    // 伪装成空对象掩盖上游错误；调用方须显式处理 null 走失败分支。
    function safeJsonParse(text: string, fallback: unknown) {
        const fb = fallback === undefined ? null : fallback;
        const t = typeof text === "string" ? text : String(text == null ? "" : text);
        if (!t.trim()) return fb;
        try {
            const v = JSON.parse(t);
            return v === undefined ? fb : v;
        } catch (_) {
            return fb;
        }
    }
    function jsonObj(text: string) {
        const v = safeJsonParse(text, null);
        return isPlainObject(v) ? v : {};
    }

    function hex2(b: number) {
        const v = b & 0xff;
        return (v < 16 ? "0" : "") + v.toString(16);
    }

    // 编解码优先原生 Anywhere.codec（state 密文/明文动辄数百 KB，
    // 纯 JS 逐字节编解码是 status/save 的主要耗时）；原生不可用或
    // 抛错时回退原 JS 实现，输出字节/字符串保持一致。
    function nativeCodecPart(name: string, method: string) {
        try {
            const part =
                typeof Anywhere === "object" && Anywhere && Anywhere.codec
                    ? (Anywhere.codec as unknown as Record<string, Record<string, unknown>>)[name]
                    : null;
            return part && typeof part[method] === "function" ? part : null;
        } catch (_) {
            return null;
        }
    }

    function utf8Bytes(str: string) {
        const codec = nativeCodecPart("utf8", "encode");
        if (codec) {
            try {
                const b = (codec.encode as (text: string) => Uint8Array)(String(str));
                if (b && typeof b.length === "number") {
                    return b instanceof Uint8Array ? b : new Uint8Array(b);
                }
            } catch (_) {}
        }
        return new Uint8Array(utf8ToBytesJs(str));
    }

    function utf8ToBytesJs(str: string) {
        const encoded = encodeURIComponent(String(str));
        const out: number[] = [];
        for (let i = 0; i < encoded.length; i++) {
            if (encoded[i] === "%") {
                out.push(parseInt(encoded.slice(i + 1, i + 3), 16));
                i += 2;
            } else {
                out.push(encoded.charCodeAt(i));
            }
        }
        return out;
    }

    // 返回普通 Array（md5/sha256/hmac 调用方要 push/concat）。
    function utf8ToBytes(str: string) {
        return Array.from(utf8Bytes(str));
    }

    function bytesToUtf8(bytes: ArrayLike<number> | null | undefined) {
        if (!bytes || !bytes.length) return "";
        const codec = nativeCodecPart("utf8", "decode");
        if (codec) {
            try {
                return String(
                    (codec.decode as (bytes: Uint8Array) => string)(
                        bytes instanceof Uint8Array
                            ? bytes
                            : new Uint8Array(bytes as ArrayLike<number>),
                    ),
                );
            } catch (_) {}
        }
        if (typeof TextDecoder === "function") {
            try {
                return new TextDecoder("utf-8").decode(bytes as unknown as BufferSource);
            } catch (_) {}
        }
        let esc = "";
        for (let i = 0; i < bytes.length; i++) esc += "%" + hex2(bytes[i]);
        try {
            return decodeURIComponent(esc);
        } catch (_) {
            let s = "";
            for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
            return s;
        }
    }

    function md5Hex(str: string) {
        const bytes = utf8ToBytes(str);
        const origLen = bytes.length;
        bytes.push(0x80);
        while (bytes.length % 64 !== 56) bytes.push(0);
        const lo = (origLen * 8) >>> 0;
        const hi = Math.floor((origLen * 8) / 0x100000000) >>> 0;
        for (let i = 0; i < 4; i++) bytes.push((lo >>> (i * 8)) & 0xff);
        for (let i = 0; i < 4; i++) bytes.push((hi >>> (i * 8)) & 0xff);

        let a0 = 0x67452301,
            b0 = 0xefcdab89,
            c0 = 0x98badcfe,
            d0 = 0x10325476;
        const m = new Array(16);
        for (let off = 0; off < bytes.length; off += 64) {
            for (let i = 0; i < 16; i++) {
                const j = off + i * 4;
                m[i] = bytes[j] | (bytes[j + 1] << 8) | (bytes[j + 2] << 16) | (bytes[j + 3] << 24);
            }
            let a = a0,
                b = b0,
                c = c0,
                d = d0;
            for (let i = 0; i < 64; i++) {
                let f, g;
                if (i < 16) {
                    f = (b & c) | (~b & d);
                    g = i;
                } else if (i < 32) {
                    f = (d & b) | (~d & c);
                    g = (5 * i + 1) & 15;
                } else if (i < 48) {
                    f = b ^ c ^ d;
                    g = (3 * i + 5) & 15;
                } else {
                    f = c ^ (b | ~d);
                    g = (7 * i) & 15;
                }
                const tmp = (a + f + core.MD5_K[i] + m[g]) | 0;
                const s = core.MD5_S[i];
                const rot = (tmp << s) | (tmp >>> (32 - s));
                a = d;
                d = c;
                c = b;
                b = (b + rot) | 0;
            }
            a0 = (a0 + a) | 0;
            b0 = (b0 + b) | 0;
            c0 = (c0 + c) | 0;
            d0 = (d0 + d) | 0;
        }
        let out = "";
        for (const w of [a0, b0, c0, d0]) {
            out += hex2(w) + hex2(w >>> 8) + hex2(w >>> 16) + hex2(w >>> 24);
        }
        return out;
    }

    function rotr32(v: number, s: number) {
        return (v >>> s) | (v << (32 - s));
    }

    function sha256Bytes(messageBytes: number[]) {
        const padded = messageBytes.slice();
        const bitLen = padded.length * 8;
        padded.push(0x80);
        while (padded.length % 64 !== 56) padded.push(0);
        const hi = Math.floor(bitLen / 0x100000000);
        const lo = bitLen >>> 0;
        for (let i = 3; i >= 0; i--) padded.push((hi >>> (i * 8)) & 0xff);
        for (let i = 3; i >= 0; i--) padded.push((lo >>> (i * 8)) & 0xff);

        const state = core.SHA256_INIT.slice();
        const w = new Array(64);
        for (let off = 0; off < padded.length; off += 64) {
            for (let i = 0; i < 16; i++) {
                const j = off + i * 4;
                w[i] =
                    (padded[j] << 24) |
                    (padded[j + 1] << 16) |
                    (padded[j + 2] << 8) |
                    padded[j + 3];
            }
            for (let i = 16; i < 64; i++) {
                const w15 = w[i - 15],
                    w2 = w[i - 2];
                const s0 = rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3);
                const s1 = rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10);
                w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
            }
            let [a, b, c, d, e, f, g, h] = state;
            for (let i = 0; i < 64; i++) {
                const sum1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
                const ch = (e & f) ^ (~e & g);
                const t1 = (h + sum1 + ch + core.SHA256_K[i] + w[i]) | 0;
                const sum0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
                const maj = (a & b) ^ (a & c) ^ (b & c);
                const t2 = (sum0 + maj) | 0;
                h = g;
                g = f;
                f = e;
                e = (d + t1) | 0;
                d = c;
                c = b;
                b = a;
                a = (t1 + t2) | 0;
            }
            state[0] = (state[0] + a) | 0;
            state[1] = (state[1] + b) | 0;
            state[2] = (state[2] + c) | 0;
            state[3] = (state[3] + d) | 0;
            state[4] = (state[4] + e) | 0;
            state[5] = (state[5] + f) | 0;
            state[6] = (state[6] + g) | 0;
            state[7] = (state[7] + h) | 0;
        }
        const out: number[] = [];
        for (let i = 0; i < 8; i++) {
            const x = state[i];
            out.push((x >>> 24) & 0xff, (x >>> 16) & 0xff, (x >>> 8) & 0xff, x & 0xff);
        }
        return out;
    }

    function sha256Hex(str: string) {
        return sha256Bytes(utf8ToBytes(str)).map(hex2).join("");
    }

    function hmacSha256Bytes(keyStr: string, msgStr: string) {
        let kb = utf8ToBytes(keyStr);
        if (kb.length > 64) kb = sha256Bytes(kb);
        while (kb.length < 64) kb.push(0);
        const ipad = kb.map((x) => x ^ 0x36);
        const opad = kb.map((x) => x ^ 0x5c);
        return sha256Bytes(opad.concat(sha256Bytes(ipad.concat(utf8ToBytes(msgStr)))));
    }

    function hmacSha256Hex(keyStr: string, msgStr: string) {
        return hmacSha256Bytes(keyStr, msgStr).map(hex2).join("");
    }

    function hmacSha256Base64(keyStr: string, msgStr: string) {
        return base64EncodeBytes(hmacSha256Bytes(keyStr, msgStr));
    }

    function base64EncodeBytes(bytes: ArrayLike<number>) {
        const codec = nativeCodecPart("base64", "encode");
        if (codec) {
            try {
                return String(
                    (codec.encode as (bytes: Uint8Array) => string)(
                        bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []),
                    ),
                );
            } catch (_) {}
        }
        let out = "";
        for (let i = 0; i < bytes.length; i += 3) {
            const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
            out +=
                core.B64_ALPHABET[(n >>> 18) & 63] +
                core.B64_ALPHABET[(n >>> 12) & 63] +
                (i + 1 < bytes.length ? core.B64_ALPHABET[(n >>> 6) & 63] : "=") +
                (i + 2 < bytes.length ? core.B64_ALPHABET[n & 63] : "=");
        }
        return out;
    }

    function base64DecodeBytes(b64: string) {
        const clean = String(b64 || "").replace(/\s+/g, "");
        if (!clean || !core.BASE64_RE.test(clean)) throw new Error("invalid_base64");
        // 严格校验在前（原生 decode 多为宽容解析，不能放宽输入面），
        // 校验通过后原生解码与 JS 实现逐字节一致。
        const codec = nativeCodecPart("base64", "decode");
        if (codec) {
            try {
                const b = (codec.decode as (text: string) => Uint8Array)(clean);
                if (b && typeof b.length === "number") {
                    return b instanceof Uint8Array ? b : new Uint8Array(b);
                }
            } catch (_) {}
        }
        const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
        const out = new Uint8Array((clean.length / 4) * 3 - pad);
        let p = 0;
        for (let i = 0; i < clean.length; i += 4) {
            const a = core.B64_ALPHABET.indexOf(clean[i]);
            const b = core.B64_ALPHABET.indexOf(clean[i + 1]);
            const c = clean[i + 2] === "=" ? 0 : core.B64_ALPHABET.indexOf(clean[i + 2]);
            const d = clean[i + 3] === "=" ? 0 : core.B64_ALPHABET.indexOf(clean[i + 3]);
            const n = (a << 18) | (b << 12) | (c << 6) | d;
            out[p++] = (n >>> 16) & 0xff;
            if (clean[i + 2] !== "=") out[p++] = (n >>> 8) & 0xff;
            if (clean[i + 3] !== "=") out[p++] = n & 0xff;
        }
        return out;
    }

    function base64EncodeUtf8(str: string) {
        return base64EncodeBytes(utf8Bytes(str));
    }

    function decodeSauthJsonFlexible(raw: string) {
        if (isPlainObject(raw)) return { obj: raw, fmt: "obj" };
        if (typeof raw !== "string") return { obj: null, fmt: typeof raw };
        let s = raw.trim();
        if (!s) return { obj: null, fmt: "empty" };
        if (s.startsWith("{")) {
            const o = safeJsonParse(s, null);
            return { obj: isPlainObject(o) ? o : null, fmt: o ? "json" : "parse_err" };
        }
        if (s.startsWith('"') && s.endsWith('"')) {
            try {
                const unq = safeJsonParse(s, null);
                if (typeof unq === "string") s = unq.trim();
                if (s.startsWith("{")) {
                    const o = safeJsonParse(s, null);
                    return {
                        obj: isPlainObject(o) ? o : null,
                        fmt: o ? "quoted_json" : "parse_err",
                    };
                }
            } catch (_) {}
        }
        if (s.indexOf("%") !== -1) {
            try {
                const dec = decodeURIComponent(s).trim();
                if (dec.startsWith("{")) {
                    const o = safeJsonParse(dec, null);
                    return { obj: isPlainObject(o) ? o : null, fmt: o ? "url_json" : "parse_err" };
                }
                s = dec;
            } catch (_) {}
        }
        // Try flexible base64 (strip whitespace & escaped slashes, URL-safe, auto-pad)
        const b64Candidate = s
            .replace(/\\\//g, "/")
            .replace(/\s+/g, "")
            .replace(/-/g, "+")
            .replace(/_/g, "/");
        let padded = b64Candidate;
        while (padded.length % 4 !== 0) padded += "=";
        if (core.BASE64_RE.test(padded)) {
            const txt = base64DecodeUtf8(padded).trim();
            if (txt.startsWith("{")) {
                const o = safeJsonParse(txt, null);
                return { obj: isPlainObject(o) ? o : null, fmt: o ? "b64_json" : "parse_err" };
            }
            return { obj: null, fmt: "b64_nonjson(len=" + txt.length + ")" };
        }
        const bad = Array.from(new Set(b64Candidate.replace(/[A-Za-z0-9+/=]/g, "").split("")))
            .slice(0, 8)
            .join("");
        return { obj: null, fmt: "unknown(len=" + s.length + ",bad=" + bad + ")" };
    }

    function base64DecodeUtf8(b64: string) {
        if (
            typeof b64 !== "string" ||
            b64.length === 0 ||
            b64.length > 524288 ||
            !core.BASE64_RE.test(b64)
        ) {
            throw new Error("invalid_base64");
        }
        let esc = "";
        for (let i = 0; i < b64.length; i += 4) {
            const a = core.B64_ALPHABET.indexOf(b64[i]);
            const b = core.B64_ALPHABET.indexOf(b64[i + 1]);
            const c = b64[i + 2] === "=" ? 0 : core.B64_ALPHABET.indexOf(b64[i + 2]);
            const d = b64[i + 3] === "=" ? 0 : core.B64_ALPHABET.indexOf(b64[i + 3]);
            const n = (a << 18) | (b << 12) | (c << 6) | d;
            const cnt = b64[i + 2] === "=" ? 1 : b64[i + 3] === "=" ? 2 : 3;
            for (let j = 0; j < cnt; j++) esc += "%" + hex2((n >>> (16 - j * 8)) & 0xff);
        }
        return decodeURIComponent(esc);
    }

    function quoteStrict(v: unknown) {
        return encodeURIComponent(String(v === undefined || v === null ? "" : v)).replace(
            /[!'()*]/g,
            (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
        );
    }

    function encodeForm(obj: Record<string, unknown>) {
        return Object.keys(obj)
            .filter((k) => obj[k] !== undefined && obj[k] !== null)
            .map((k) => quoteStrict(k) + "=" + quoteStrict(obj[k]))
            .join("&");
    }

    function parseQuery(qs: string) {
        const out = Object.create(null);
        if (!qs) return out;
        for (const pair of qs.split("&")) {
            if (!pair) continue;
            const eq = pair.indexOf("=");
            const k = eq >= 0 ? pair.slice(0, eq) : pair;
            const v = eq >= 0 ? pair.slice(eq + 1) : "";
            // 键与值各自独立解码：一方是非法 % 序列时只保留该方原文，
            // 另一方仍正常解码，避免键坏连带值不解码（或反之）的不一致。
            let dk = k,
                dv = v;
            try {
                dk = decodeURIComponent(k.replace(/\+/g, " "));
            } catch (_) {}
            try {
                dv = decodeURIComponent(v.replace(/\+/g, " "));
            } catch (_) {}
            if (dk === "__proto__" || dk === "constructor" || dk === "prototype") continue;
            out[dk] = dv;
        }
        return out;
    }

    // 强随机源：Anywhere.crypto.randomBytes 优先，其次 WebCrypto。
    // 两者皆不可用时 fail-closed 抛错，绝不用弱随机生成
    // token/nonce/设备标识等安全相关随机数。
    function secureRandomBytes(n: number) {
        const out = new Uint8Array(n);
        try {
            if (
                typeof Anywhere === "object" &&
                Anywhere &&
                Anywhere.crypto &&
                typeof Anywhere.crypto.randomBytes === "function"
            ) {
                const b = Anywhere.crypto.randomBytes(n);
                if (b && b.length === n) {
                    out.set(b);
                    return out;
                }
            }
        } catch (_) {}
        try {
            const c = typeof crypto === "object" && crypto ? crypto : null;
            if (c && typeof c.getRandomValues === "function") {
                c.getRandomValues(out);
                return out;
            }
        } catch (_) {}
        throw new Error("secure_random_unavailable");
    }

    function secureRandomInt(maxExclusive: unknown) {
        // 拒绝采样避免取模偏差；按范围取足够字节数（旧实现只取 1 字节，
        // max>256 时 limit=0 死循环，OPPO/QQ/VIVO 调用都会挂死）。
        const max = Math.floor(Number(maxExclusive));
        if (!(max > 1)) return 0;
        let bytes = 1,
            range = 256;
        while (range < max) {
            bytes++;
            range *= 256;
        }
        const limit = Math.floor(range / max) * max;
        for (;;) {
            const b = secureRandomBytes(bytes);
            let v = 0;
            for (let i = 0; i < bytes; i++) v = v * 256 + b[i];
            if (v < limit) return v % max;
        }
    }

    function randomChars(chars: string, len: unknown) {
        // 批量取随机：一次 secureRandomBytes 供全部字符（旧实现每
        // 字符一次原生桥调用，64 字符 token 就是 64 次）。拒绝采样
        // 保持无偏；多取约 1/4 余量吸收拒绝，仍不够再补一批。
        const n = Math.floor(Number(len) || 0);
        if (n <= 0 || !chars) return "";
        if (chars.length === 1) return chars.repeat(n);
        let bytesPer = 1,
            range = 256;
        while (range < chars.length) {
            bytesPer++;
            range *= 256;
        }
        const limit = Math.floor(range / chars.length) * chars.length;
        let s = "";
        while (s.length < n) {
            const need = n - s.length;
            const batch = secureRandomBytes((need + Math.ceil(need / 4) + 4) * bytesPer);
            for (let i = 0; i + bytesPer <= batch.length && s.length < n; i += bytesPer) {
                let v = 0;
                for (let j = 0; j < bytesPer; j++) v = v * 256 + batch[i + j];
                if (v < limit) s += chars[v % chars.length];
            }
        }
        return s;
    }

    function randomHex(len: unknown) {
        return randomChars("0123456789abcdef", len);
    }

    function randomDigits(len: unknown) {
        return randomChars("0123456789", len);
    }

    function randomUuid() {
        const h = randomHex(32);
        return (
            h.slice(0, 8) +
            "-" +
            h.slice(8, 12) +
            "-4" +
            h.slice(13, 16) +
            "-a" +
            h.slice(17, 20) +
            "-" +
            h.slice(20, 32)
        );
    }

    function escapeXml(str: string) {
        return String(str === undefined || str === null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&apos;");
    }

    function timingSafeEqual(a: unknown, b: unknown) {
        const x = String(a || ""),
            y = String(b || "");
        let diff = x.length ^ y.length;
        const n = Math.max(x.length, y.length);
        for (let i = 0; i < n; i++) {
            diff |=
                (x.charCodeAt(i % Math.max(x.length, 1)) || 0) ^
                (y.charCodeAt(i % Math.max(y.length, 1)) || 0);
        }
        return diff === 0 && x.length > 0;
    }

    function urlHostOf(url: string) {
        const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#:@]+)(?::443)?(?:[/?#]|$)/i.exec(
            String(url || "").trim(),
        );
        return m ? m[1].toLowerCase() : "";
    }

    function isHostOrSubdomain(host: string, domain: string) {
        return host === domain || host.endsWith("." + domain);
    }

    // 上游 URL scheme 白名单：仅 https（http 仅九游 SDK 协议强制，见 ucCallApi 注释）
    function isHttpsUrl(url: string) {
        return /^https:\/\/[^\s"'<>]+$/i.test(String(url || "").trim());
    }

    function isValidChannelId(channelId: string) {
        return typeof channelId === "string" && core.MODES.some((m) => m.id === channelId);
    }

    function parseXmlTag(xml: unknown, tag: string) {
        if (typeof xml !== "string") return "";
        const re = new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i");
        const m = re.exec(xml);
        if (!m) return "";
        return m[1]
            .trim()
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&amp;/g, "&");
    }

    function parseCookieString(cookieStr: string) {
        const jar = Object.create(null);
        if (typeof cookieStr !== "string" || !cookieStr) return jar;
        for (const part of cookieStr.split(";")) {
            const eq = part.indexOf("=");
            if (eq <= 0) continue;
            const k = part.slice(0, eq).trim();
            const v = part.slice(eq + 1).trim();
            if (k && k !== "__proto__" && k !== "constructor" && k !== "prototype") jar[k] = v;
        }
        return jar;
    }

    function mergeSetCookies(jar: unknown, headers: Record<string, unknown>) {
        const out = Object.assign(Object.create(null), jar || {});
        if (!headers) return out;
        for (const k of Object.keys(headers)) {
            if (k.toLowerCase() !== "set-cookie") continue;
            const raw = headers[k];
            const rawList = Array.isArray(raw) ? raw : [raw];
            for (const entry of rawList) {
                const items = String(entry).split(/,\s*(?=[^;,=\s]+=)/);
                for (const item of items) {
                    const first = String(item).split(";")[0];
                    const eq = first.indexOf("=");
                    if (eq <= 0) continue;
                    const name = first.slice(0, eq).trim();
                    const val = first.slice(eq + 1).trim();
                    if (name === "__proto__" || name === "constructor" || name === "prototype")
                        continue;
                    if (name && val) out[name] = val;
                    else if (name) delete out[name]; // 空值 Set-Cookie 为删除
                }
            }
        }
        return out;
    }

    function serializeCookies(jar: Record<string, unknown>) {
        return Object.keys(jar || {})
            .filter((k) => jar[k] !== undefined && jar[k] !== "")
            .map((k) => k + "=" + jar[k])
            .join("; ");
    }

    function encodeUrlQueryAllowed(str: string) {
        const bytes = utf8ToBytes(String(str));
        let out = "";
        for (let i = 0; i < bytes.length; i++) {
            const b = bytes[i];
            const ok =
                (b >= 0x41 && b <= 0x5a) ||
                (b >= 0x61 && b <= 0x7a) ||
                (b >= 0x30 && b <= 0x39) ||
                b === 0x2d ||
                b === 0x2e ||
                b === 0x5f ||
                b === 0x7e ||
                b === 0x21 ||
                b === 0x24 ||
                b === 0x26 ||
                b === 0x27 ||
                b === 0x28 ||
                b === 0x29 ||
                b === 0x2a ||
                b === 0x2b ||
                b === 0x2c ||
                b === 0x3b ||
                b === 0x3d ||
                b === 0x3a ||
                b === 0x40 ||
                b === 0x2f ||
                b === 0x3f;
            out += ok ? String.fromCharCode(b) : "%" + hex2(b).toUpperCase();
        }
        return out;
    }

    return {
        base64DecodeBytes,
        base64DecodeUtf8,
        base64EncodeBytes,
        base64EncodeUtf8,
        bytesToUtf8,
        decodeSauthJsonFlexible,
        doneOnce,
        encodeForm,
        encodeUrlQueryAllowed,
        escapeXml,
        findHeaderKey,
        getHeader,
        hex2,
        hmacSha256Base64,
        hmacSha256Bytes,
        hmacSha256Hex,
        isHostOrSubdomain,
        isHttpsUrl,
        isPlainObject,
        isValidChannelId,
        jsonObj,
        log,
        md5Hex,
        mergeSetCookies,
        nativeCodecPart,
        notify,
        parseCookieString,
        parseQuery,
        parseXmlTag,
        quoteStrict,
        randomChars,
        randomDigits,
        randomHex,
        randomUuid,
        rotr32,
        safeJsonParse,
        secureRandomBytes,
        secureRandomInt,
        serializeCookies,
        settled,
        sha256Bytes,
        sha256Hex,
        timingSafeEqual,
        urlHostOf,
        utf8Bytes,
        utf8ToBytes,
        utf8ToBytesJs,
    };
}
