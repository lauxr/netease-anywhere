import { ui } from "../state/store";
import { closeVerifyOverlay } from "../views/login";
import { smsCooldowns } from "./dom";
import { $, must$ } from "./query";

export function clearCap() {
    ui.capGen++;
    if (ui.capTm) {
        clearTimeout(ui.capTm);
        ui.capTm = null;
    }
}

export function clearSmsTm() {
    if (ui.smsTm) {
        clearInterval(ui.smsTm);
        ui.smsTm = null;
    }
}

export function stopPoll() {
    ui.pollGen++;
    ui.activePollFn = null;
    if (ui.poll) {
        clearTimeout(ui.poll);
        ui.poll = null;
    }
    if (ui.pollCtl) {
        ui.pollCtl.abort();
        ui.pollCtl = null;
    }
}

export function pushSheetState() {
    try {
        if (!history.state?.sheet)
            history.pushState(
                {
                    sheet: 1,
                },
                "",
            );
    } catch (_) {}
}

export function sheetOpened() {
    globalThis.document?.documentElement?.classList?.add("locked");
    if (!ui.backPending) pushSheetState();
}

export function sheetClosed() {
    globalThis.document?.documentElement?.classList?.remove("locked");
    try {
        if (history.state?.sheet) {
            ui.backPending = true;
            history.back();
        }
    } catch (_) {}
}
globalThis.addEventListener?.("popstate", () => {
    const open = must$("mask").classList.contains("show");
    if (ui.backPending) {
        ui.backPending = false;
        if (open) pushSheetState();
    } else if (open) closeSheet();
});

export function closeSheet() {
    const wasOpen = must$("mask").classList.contains("show");
    ui.sheetGen++; // 在途异步操作凭此识别 sheet 已换代，不得关掉/重开新 sheet
    stopPoll();
    clearCap();
    clearSmsTm();
    clearDelArm();
    closeVerifyOverlay();
    ui.sheetCh = "";
    ui.cap = null;
    must$("mask").classList.remove("show");
    if (wasOpen) sheetClosed();
    must$("sheet").innerHTML = ""; // 清除手机号/验证码等 DOM 残留（短信冷却时间戳在 smsCooldowns 中保留）
    if (wasOpen && ui.lastFocused && ui.lastFocused.isConnected) ui.lastFocused.focus();
    ui.lastFocused = null;
}

export function clearDelArm() {
    ui.delArm = null;
    if (ui.delTm) {
        clearTimeout(ui.delTm);
        ui.delTm = null;
    }
}
must$("mask").onclick = (e) => {
    if (e.target === $("mask")) closeSheet();
};
document.addEventListener("keydown", (e) => {
    if (!must$("mask").classList.contains("show")) return;
    if (e.key === "Escape") {
        e.preventDefault();
        closeSheet();
        return;
    }
    if (e.key !== "Tab") return;
    const f = Array.from(
        must$("sheet").querySelectorAll(
            'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ),
    ).filter((el) => (el as HTMLElement).offsetParent !== null);
    if (!f.length) {
        e.preventDefault();
        must$("sheet").focus();
        return;
    }
    const first = f[0],
        last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === $("sheet"))) {
        e.preventDefault();
        (last as HTMLElement).focus();
    } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        (first as HTMLElement).focus();
    }
});
// 主题：跟随系统 → 浅色 → 深色
