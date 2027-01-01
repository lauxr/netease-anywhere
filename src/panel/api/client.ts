import { humanErr, toast } from "../components/dom";
import { ui } from "../state/store";
import type { PanelApiResult, PanelError } from "../types";

declare const __PANEL_TOKEN_JSON__: string;

export const TOKEN = __PANEL_TOKEN_JSON__;

export const API_TIMEOUT_MS = 28000; // Anywhere 脚本看门狗约 30 秒，客户端先于看门狗超时报错
export function abortedError() {
    const err = new Error("aborted") as PanelError;
    err.code = "aborted";
    return err;
}
// externalSignal：调用方取消（如 stopPoll/新 load 取代旧请求）；与内部超时
// 区分报错——外部取消是 aborted（调用方凭代次静默丢弃），超时才是
// request_timeout（要提示用户查网络）。
export async function api(
    path: string,
    body?: Record<string, unknown> | null,
    timeoutMs?: number,
    externalSignal?: AbortSignal | null,
): Promise<PanelApiResult> {
    if (externalSignal && externalSignal.aborted) throw abortedError();
    const payload = Object.assign({}, body || {});
    if (ui.game && payload.game === undefined) payload.game = ui.game;
    const ctl = new AbortController();
    let timedOut = false;
    const tm = setTimeout(
        () => {
            timedOut = true;
            ctl.abort();
        },
        Math.min(timeoutMs || API_TIMEOUT_MS, API_TIMEOUT_MS),
    );
    const onExternalAbort = () => ctl.abort();
    if (externalSignal)
        externalSignal.addEventListener("abort", onExternalAbort, {
            once: true,
        });
    const opt = {
        method: "POST",
        headers: {
            "X-Panel-Token": TOKEN,
            "Content-Type": "application/json",
        },
        signal: ctl.signal,
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        body: JSON.stringify(payload),
    } as RequestInit;
    try {
        const r = await fetch("/netease-panel/api/" + path, opt);
        const txt = await r.text();
        let j: PanelApiResult | null = null;
        try {
            j = JSON.parse(txt) as PanelApiResult;
        } catch (_) {}
        if (!r.ok) {
            const code = (j && (j.error ?? j.msg)) ?? "HTTP " + r.status;
            const err = new Error(humanErr(code)) as PanelError;
            err.status = r.status;
            err.code = String(code);
            throw err;
        }
        if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("服务返回格式异常");
        return j;
    } catch (e) {
        const errObj = e as PanelError;
        if (errObj && errObj.name === "AbortError") {
            if (timedOut) {
                const err = new Error("request_timeout") as PanelError;
                err.code = "request_timeout";
                throw err;
            }
            throw abortedError();
        }
        throw e;
    } finally {
        clearTimeout(tm);
        if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
    }
}

export function mustOk(r: PanelApiResult | null | undefined) {
    if (!r || typeof r !== "object" || r.ok !== true)
        throw new Error(humanErr((r && (r.error ?? r.msg)) ?? "操作失败：服务未确认成功"));
    return r;
}
export async function guard(btn: HTMLElement | null | undefined, fn: () => Promise<unknown>) {
    if (ui.opBusy) {
        toast("正在处理上一项操作，请稍候");
        return false;
    }
    if (btn && (btn as HTMLButtonElement).disabled) return false;
    ui.opBusy = true;
    if (btn) {
        (btn as HTMLButtonElement).disabled = true;
        btn.classList?.add("busy");
    }
    try {
        await fn();
        return true;
    } catch (e) {
        toast(humanErr(e));
        return false;
    } finally {
        ui.opBusy = false;
        btn?.classList?.remove("busy");
        if (btn && btn.isConnected && btn.dataset.locked !== "1")
            (btn as HTMLButtonElement).disabled = false;
    }
}
// 网页跳转按渠道绑定：固定目标只放行确切 host；仅上游返回可变 host 的渠道
// （4399 登录链接、华为/荣耀扫码 content）保留该渠道自己的后缀树。
