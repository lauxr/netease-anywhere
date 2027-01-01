import { ui } from "../state/store";
import { load } from "../views/status";
import { toast } from "./dom";
import { $, must$ } from "./query";

export const THEMES = {
    auto: [
        "跟随系统",
        '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" style="fill:currentColor"/>',
    ],
    light: [
        "浅色",
        '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19"/>',
    ],
    dark: ["深色", '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>'],
};
try {
    const t = localStorage.getItem("panelTheme");
    if (t === "light" || t === "dark") ui.theme = t;
} catch (_) {}

export function applyTheme() {
    const root = globalThis.document?.documentElement,
        btn = $("themeBtn");
    if (!root?.setAttribute || !btn) return;
    if (ui.theme === "auto") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", ui.theme);
    const theme = THEMES[ui.theme as keyof typeof THEMES] || THEMES.auto;
    btn.innerHTML = '<svg viewBox="0 0 24 24">' + theme[1] + "</svg>";
    btn.title = "主题：" + theme[0];
    document.querySelectorAll?.('meta[name="theme-color"]').forEach((node) => {
        const m = node as HTMLMetaElement;
        m.content =
            ui.theme === "dark" || (ui.theme === "auto" && m.media.includes("dark"))
                ? "#000000"
                : "#eef0f5";
    });
}
applyTheme();
if ($("themeBtn"))
    must$("themeBtn").onclick = () => {
        ui.theme = ui.theme === "auto" ? "light" : ui.theme === "light" ? "dark" : "auto";
        try {
            localStorage.setItem("panelTheme", ui.theme);
        } catch (_) {}
        applyTheme();
        toast("主题：" + (THEMES[ui.theme as keyof typeof THEMES] || THEMES.auto)[0]);
    };
document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (ui.activePollFn) ui.activePollFn();
    else if (ui.st && !ui.opBusy && !must$("mask").classList.contains("show")) load(true);
});

export function showAlert(msg: unknown, isBad: unknown) {
    const el = must$("alertBox");
    if (!msg) {
        el.className = "alert";
        el.textContent = "";
        return;
    }
    el.textContent = String(msg);
    el.className = "alert show" + (isBad ? " bad" : "");
}
