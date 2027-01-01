import { ui } from "../state/store";
import { $, must$ } from "./query";

export const META = {
    ios: {
        label: "iOS",
        bg: "linear-gradient(135deg,#3b82f6,#1d4ed8)",
        c: "#2563eb",
        kind: "原生",
    },
    official: {
        label: "安",
        bg: "linear-gradient(135deg,#ef4444,#b91c1c)",
        c: "#dc2626",
        kind: "官服",
    },
    "4399com": {
        label: "43",
        bg: "linear-gradient(135deg,#fb923c,#ea580c)",
        c: "#ea580c",
        kind: "授权",
    },
    bilibili_sdk: {
        label: "B",
        bg: "linear-gradient(135deg,#fb7185,#ec4899)",
        c: "#ec4899",
        kind: "扫码",
    },
    huawei: {
        label: "华",
        bg: "linear-gradient(135deg,#f43f5e,#be123c)",
        c: "#e11d48",
        kind: "扫码/网页",
    },
    honor_sdk: {
        label: "荣",
        bg: "linear-gradient(135deg,#38bdf8,#0284c7)",
        c: "#0284c7",
        kind: "扫码/网页",
    },
    nearme_vivo: {
        label: "V",
        bg: "linear-gradient(135deg,#60a5fa,#2563eb)",
        c: "#2563eb",
        kind: "扫码/网页",
    },
    oppo: {
        label: "O",
        bg: "linear-gradient(135deg,#34d399,#059669)",
        c: "#059669",
        kind: "扫码/网页",
    },
    myapp: {
        label: "微",
        bg: "linear-gradient(135deg,#22c55e,#15803d)",
        c: "#16a34a",
        kind: "扫码",
    },
    myapp_qq: {
        label: "Q",
        bg: "linear-gradient(135deg,#0ea5e9,#0369a1)",
        c: "#0284c7",
        kind: "扫码/一键",
    },
    uc_platform: {
        label: "九",
        bg: "linear-gradient(135deg,#f59e0b,#d97706)",
        c: "#d97706",
        kind: "短信",
    },
    kuaishou_new: {
        label: "快",
        bg: "linear-gradient(135deg,#fb7185,#f97316)",
        c: "#f97316",
        kind: "授权",
    },
    m233: {
        label: "23",
        bg: "linear-gradient(135deg,#a855f7,#7c3aed)",
        c: "#7c3aed",
        kind: "短信",
    },
};
export const MSG_CHANNEL = {
    "4399_ok": "4399com",
    vivo_ok: "nearme_vivo",
    oppo_ok: "oppo",
    kuaishou_ok: "kuaishou_new",
};
export const START_CHANNELS = new Set(["4399com", "nearme_vivo", "oppo", "kuaishou_new"]);
export const CHECK_SVG = '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';
export const esc = (s: unknown) =>
    String(s == null ? "" : s).replace(
        /[&<>"']/g,
        (c) =>
            (
                ({
                    "&": "&amp;",
                    "<": "&lt;",
                    ">": "&gt;",
                    '"': "&quot;",
                    "'": "&#39;",
                }) as Record<string, string>
            )[c],
    );
export const smsCooldowns = new Map();
export const qrCache = new Map(); // game:channel -> {r,startedAt}，重开 sheet 复用未过期二维码，不重复生成
export const qrGenAt = new Map(); // game:channel -> 上次真正生成二维码的时间戳（节流）

export function metaOf(id: unknown) {
    return (
        (Object.hasOwn(META, String(id)) ? META[String(id) as keyof typeof META] : null) || {
            label: String(id || "?")
                .slice(0, 2)
                .toUpperCase(),
            bg: "linear-gradient(135deg,#64748b,#334155)",
            c: "#475569",
            kind: "渠道",
        }
    );
}

export function relTime(ts: unknown) {
    if (!ts || !isFinite(Number(ts))) return "";
    const d = Math.floor((Date.now() - Number(ts)) / 1000);
    if (d < 0) return "刚刚更新";
    if (d < 60) return "刚刚更新";
    if (d < 3600) return Math.floor(d / 60) + " 分钟前";
    if (d < 86400) return Math.floor(d / 3600) + " 小时前";
    if (d < 86400 * 30) return Math.floor(d / 86400) + " 天前";
    const dt = new Date(Number(ts));
    return dt.getMonth() + 1 + "/" + dt.getDate();
}

export function toast(m: string) {
    const t = must$("toast");
    t.textContent = m;
    t.classList.add("show");
    if (ui.toastTm) clearTimeout(ui.toastTm);
    ui.toastTm = setTimeout(() => t.classList.remove("show"), m.length > 16 ? 4200 : 2600);
}

export function humanErr(e: unknown) {
    const message =
        e && typeof e === "object" && "message" in e ? (e as { message?: unknown }).message : e;
    const m = String(message ?? "").trim();
    if (!m) return "操作失败，请重试";
    if (m === "unauthorized") return "页面凭证已过期，请下拉刷新本页";
    if (m === "bad_origin") return "来源校验失败，请从控制面板访问";
    if (m === "unknown_game") return "未知的游戏配置";
    if (m === "unknown_mode" || m === "unknown_channel") return "该游戏暂不支持此渠道";
    if (m === "account_not_found") return "账号不存在，可能已被删除";
    if (m === "duplicate_request") return "相同操作正在进行中，请稍候重试";
    if (m === "channel_prepare_busy") return "渠道登录正在进行中，请稍候再试";
    if (m === "confirm_required") return "请再次点击确认";
    if (m === "state_reset_failed") return "清除未完全成功，请重试";
    if (m === "backup_password_too_short") return "备份口令至少 8 位";
    if (m === "backup_password_too_long") return "备份口令太长（最多 256 位）";
    if (m === "backup_password_invalid") return "请输入备份口令";
    if (m === "backup_password_or_corrupt") return "口令不正确，或备份已损坏";
    if (m === "backup_invalid") return "备份文件不完整或不是本模块的备份，请重新选择备份文件";
    if (m === "backup_too_large") return "备份数据过大，无法导入";
    if (m === "backup_state_corrupt") return "本地数据已损坏，无法导出；可导入之前的备份恢复";
    if (m === "backup_crypto_unavailable")
        return "当前 Anywhere 不支持备份加密，请更新 Anywhere 后重试";
    if (m === "backup_export_failed") return "导出失败，请重试";
    if (m === "backup_import_failed") return "导入失败，现有数据未被覆盖，请重试";
    if (m === "backup_import_rollback_failed")
        return "导入失败且旧数据回滚未确认，请先导出备份或清除后重新登录";
    if (m === "invalid_body_encoding") return "请求内容编码不合法，请刷新页面后重试";
    if (m === "body_too_large") return "请求内容过大，请刷新页面后重试";
    if (m === "method_not_allowed") return "请求方式不被接受，请刷新页面后重试";
    if (m === "aborted") return "操作已取消";
    if (m === "request_timeout" || /abort/i.test(m)) return "请求超时，请检查网络后重试";
    if (/failed to fetch|networkerror|load failed/i.test(m))
        return "网络请求失败，请确认 Anywhere 已连接并启用 MITM";
    return m;
}
