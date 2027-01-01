export const WEB_HOSTS_BY_CHANNEL = {
    "4399com": {
        suffixes: ["4399.com", "4399api.com"],
    },
    huawei: {
        suffixes: ["huawei.com", "hicloud.com"],
    },
    honor_sdk: {
        suffixes: ["honorcloud.com", "huawei.com", "hicloud.com"],
    },
    nearme_vivo: {
        exact: ["passport.vivo.com.cn", "joint.vivo.com.cn"],
    },
    oppo: {
        exact: ["muc.heytap.com"],
    },
    kuaishou_new: {
        exact: ["open.kuaishou.com"],
    },
    myapp_qq: {
        qqScheme: true,
    },
};
// 二维码图片：OPPO 返回 heytap/heytapmobi，微信与滑块为 data:；与 CSP img-src 一致（含 apex）。
export const IMG_HOST_SUFFIXES = ["heytap.com", "heytapmobi.com"];

export function hostAllowed(host: string, suffixes: string[]) {
    host = String(host || "").toLowerCase();
    return suffixes.some((sfx: string) => host === sfx || host.endsWith("." + sfx));
}

export function safeWebUrl(u: unknown, ch: string) {
    const text = String(u ?? "").trim();
    if (!text || text.length > 4096 || /[\s"'<>\u0000-\u001f]/.test(text)) return "";
    const rule = WEB_HOSTS_BY_CHANNEL[ch as keyof typeof WEB_HOSTS_BY_CHANNEL] as
        | { suffixes?: string[]; exact?: string[]; qqScheme?: boolean }
        | undefined;
    if (!rule) return ""; // 未绑定渠道一律不放行
    if (/^wtloginmqq3:\/\/ptlogin\//i.test(text)) return rule.qqScheme ? text : ""; // QQ 一键授权，唯一允许的非 https scheme
    let url;
    try {
        url = new URL(text);
    } catch (_) {
        return "";
    }
    if (url.protocol !== "https:" || url.username || url.password) return "";
    if (url.port && url.port !== "443") return "";
    const host = url.hostname.toLowerCase();
    if (rule.exact && !rule.exact.includes(host)) return "";
    if (rule.suffixes && !hostAllowed(host, rule.suffixes)) return "";
    if (!rule.exact && !rule.suffixes) return "";
    return text;
}

export function safeImg(u: unknown) {
    const text = String(u ?? "").trim();
    if (!text || text.length > 4194304) return "";
    if (/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(text)) return text;
    if (/[\s"'<>\u0000-\u001f]/.test(text)) return "";
    let url;
    try {
        url = new URL(text);
    } catch (_) {
        return "";
    }
    if (url.protocol !== "https:" || url.username || url.password) return "";
    if (url.port && url.port !== "443") return "";
    if (!hostAllowed(url.hostname, IMG_HOST_SUFFIXES)) return "";
    return text;
}

export function safeGameHref(scheme: unknown) {
    // 游戏 scheme 形如 com.netease.xxx；其余一律拒绝（tel:/sms:/javascript: 等危险 scheme 不放行）
    const s = String(scheme ?? "")
        .trim()
        .replace(/:\/\/.*$/, "")
        .toLowerCase();
    if (/^com\.netease\.[a-z0-9][a-z0-9._-]*$/.test(s)) return s + "://";
    return "";
}
