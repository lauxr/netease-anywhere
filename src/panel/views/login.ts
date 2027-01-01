import { api, guard, mustOk } from "../api/client";
import {
    esc,
    humanErr,
    metaOf,
    qrCache,
    qrGenAt,
    relTime,
    START_CHANNELS,
    smsCooldowns,
    toast,
} from "../components/dom";
import { QR } from "../components/qr";
import { $, must$ } from "../components/query";
import {
    clearCap,
    clearDelArm,
    clearSmsTm,
    closeSheet,
    sheetOpened,
    stopPoll,
} from "../components/sheet";
import { safeImg, safeWebUrl } from "../components/urls";
import { ui } from "../state/store";
import type { PanelMode, PanelStatus } from "../types";
import {
    accountConfirmState,
    isStr,
    load,
    loadConfirmed,
    loginConfirmState,
    setMode,
    subConfirmState,
} from "./status";

export function setSheetStatus(txt: unknown, cls?: unknown) {
    const b = $("shStatus");
    if (!b) return;
    if (!txt) {
        b.className = "status-box";
        b.textContent = "";
        return;
    }
    b.textContent = String(txt);
    b.className = "status-box show " + (cls || "mut");
}

export function webButtonHtml(r: unknown, cls: unknown, ch: string) {
    const view = (r || {}) as Record<string, unknown>;
    const label = isStr(view.webLabel) && view.webLabel ? view.webLabel : "网页登录";
    const m = /^\/netease-panel\/start\/([a-z0-9_]+)$/.exec(
        String(view.webUrl || "").split("?")[0],
    );
    // 面板内跳转也必须与当前渠道一致，不许借别的渠道的 start 入口
    if (m && START_CHANNELS.has(m[1]))
        return m[1] === ch
            ? '<button class="btn ' +
                  (cls || "soft") +
                  '" data-start="' +
                  esc(m[1]) +
                  '">' +
                  esc(label) +
                  "</button>"
            : "";
    const u = safeWebUrl(view.webUrl, ch);
    if (!u) return "";
    return (
        '<a class="btn ' +
        (cls || "soft") +
        '" style="text-decoration:none" rel="noopener noreferrer" referrerpolicy="no-referrer" href="' +
        esc(u) +
        '">' +
        esc(label) +
        "</a>"
    );
}
document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement | null)?.closest?.("[data-start]");
    if (b) startRedirect((b as HTMLElement).dataset.start, b as HTMLElement);
});

export function openSheet(id: unknown, showLoginOnly?: unknown) {
    const m = ui.st && ui.st!.modes.find((x) => x.id === id);
    if (!m) return;
    if (!must$("mask").classList.contains("show"))
        ui.lastFocused = document.activeElement as HTMLElement | null;
    ui.sheetGen++;
    const myGen = ui.sheetGen;
    stopPoll();
    clearCap();
    clearSmsTm();
    clearDelArm();
    ui.sheetCh = String(id);
    ui.cap = null;
    sheetOpened();
    const mt = metaOf(id);
    const autoLogin = !m.loggedIn || Boolean(showLoginOnly);
    let h =
        '<div class="grab"></div><div class="sh-hd"><div class="sh-id">' +
        '<div class="badge" style="width:40px;height:40px;font-size:15px;background:' +
        mt.bg +
        '">' +
        esc(mt.label) +
        "</div>" +
        "<div><h2>" +
        esc(m.name) +
        "</h2><p>" +
        esc(m.desc) +
        "</p></div></div>" +
        '<button class="xbtn" id="shClose" aria-label="关闭">×</button></div>';

    if (!autoLogin && m.accounts && m.accounts.length) {
        h +=
            '<div class="blk-t"><span>已保存账号 (' +
            m.accounts.length +
            ")</span>" +
            (m.active ? '<span style="color:var(--ok)">当前使用中</span>' : "") +
            "</div>";
        h += m.accounts
            .map((a) => {
                const isCur = a.id === m.activeAccountId;
                const info = [a.uid ? "UID " + a.uid : "", relTime(a.updatedAt)]
                    .filter(Boolean)
                    .join(" · ");
                return (
                    '<div class="acc' +
                    (isCur && m.active ? " on" : "") +
                    '">' +
                    '<div class="acc-info"><b>' +
                    esc(a.nick) +
                    "</b>" +
                    (info ? "<small>" + esc(info) + "</small>" : "") +
                    "</div>" +
                    '<div class="acc-btns">' +
                    (isCur && m.active
                        ? '<span style="font-size:12px;color:var(--ok);font-weight:700;padding:0 4px">使用中</span>'
                        : '<button class="mini use" data-acc="' + esc(a.id) + '">启用</button>') +
                    '<button class="mini del" data-del="' +
                    esc(a.id) +
                    '">删除</button></div></div>'
                );
            })
            .join("");
        const activeAcc = m.accounts.find((x) => x.id === m.activeAccountId) || m.accounts[0];
        if (activeAcc && Array.isArray(activeAcc.subAccounts) && activeAcc.subAccounts.length) {
            h +=
                '<div class="blk-t"><span>游戏小号 (' +
                activeAcc.subAccounts.length +
                ')</span><span>点「检查登录状态」可同步新小号</span></div><div class="subs">' +
                activeAcc.subAccounts
                    .map((s) => {
                        const sid = s.subOpenId || s.id || "",
                            nm = s.nickName || s.nick || sid;
                        return (
                            '<button class="subp' +
                            (sid === activeAcc.subOpenId ? " on" : "") +
                            '" data-sub="' +
                            esc(sid) +
                            '">' +
                            esc(nm) +
                            "</button>"
                        );
                    })
                    .join("") +
                "</div>";
        }
        h += '<div class="status-box" id="shStatus" role="status" aria-live="polite"></div>';
        if (!m.active) h += '<button class="btn pri" id="useChBtn">使用此渠道登录游戏</button>';
        h +=
            '<div class="btn-row"><button class="btn soft" id="addAccBtn">添加账号</button><button class="btn ghost" id="verifyBtn">检查登录状态</button></div>';
    } else {
        if (m.loggedIn) {
            h +=
                '<button class="mini" style="margin-bottom:4px" id="backAccBtn">← 返回账号列表</button>';
        }
        h +=
            '<div id="loginArea"></div><div class="status-box" id="shStatus" role="status" aria-live="polite"></div>';
    }
    must$("sheet").innerHTML = h;
    must$("mask").classList.add("show");
    must$("shClose").onclick = closeSheet;
    must$("sheet").focus();

    if (!autoLogin) {
        document.querySelectorAll("[data-acc]").forEach((node) => {
            const b = node as HTMLButtonElement;
            b.onclick = () =>
                guard(b, async () => {
                    const aid = b.dataset.acc,
                        reqGame = ui.game;
                    mustOk(
                        await api("account/select", {
                            ch: id,
                            aid,
                        }),
                    );
                    const ok = await loadConfirmed();
                    if (myGen === ui.sheetGen) closeSheet(); // sheet 已换代时不关新 sheet
                    if (!ok || ui.st!.gameId !== reqGame) {
                        toast("账号切换已保存，但状态刷新失败，请手动刷新确认");
                        return;
                    }
                    const conf = accountConfirmState(ui.st, String(id), aid);
                    toast(
                        conf === "active"
                            ? "已启用 " + m.shortName + "。游戏若在后台，请划掉重开"
                            : conf === "param-override"
                              ? "已切换账号（当前由模块参数接管）"
                              : "账号切换未确认生效，请刷新后重试",
                    );
                });
        });
        document.querySelectorAll("[data-del]").forEach((node) => {
            const b = node as HTMLButtonElement;
            b.onclick = () => {
                const aid = b.dataset.del;
                if (ui.delArm !== aid) {
                    document.querySelectorAll("[data-del]").forEach((x) => {
                        x.classList.remove("arm");
                        x.textContent = "删除";
                    });
                    clearDelArm();
                    ui.delArm = aid || null;
                    b.classList.add("arm");
                    b.textContent = "确认删除";
                    ui.delTm = setTimeout(() => {
                        clearDelArm();
                        if (b.isConnected) {
                            b.classList.remove("arm");
                            b.textContent = "删除";
                        }
                    }, 3200);
                    return;
                }
                clearDelArm();
                guard(b, async () => {
                    const reqGame = ui.game;
                    mustOk(
                        await api("account/remove", {
                            ch: id,
                            aid,
                        }),
                    );
                    if (!(await loadConfirmed()) || ui.st!.gameId !== reqGame) {
                        if (myGen === ui.sheetGen) closeSheet();
                        toast("账号已删除，但状态刷新失败，请手动刷新确认");
                        return;
                    }
                    const nm = ui.st!.modes.find((x) => x.id === id);
                    if (
                        !nm ||
                        nm.accounts.some((a) => a.id === aid) ||
                        nm.activeAccountId === aid
                    ) {
                        if (myGen === ui.sheetGen) closeSheet();
                        toast("删除未确认生效，请刷新后重试");
                        return;
                    }
                    if (myGen === ui.sheetGen) {
                        if (nm.loggedIn) openSheet(id);
                        else closeSheet();
                    }
                    toast("已删除账号");
                });
            };
        });
        document.querySelectorAll("[data-sub]").forEach((node) => {
            const b = node as HTMLButtonElement;
            b.onclick = () =>
                guard(b, async () => {
                    const ep =
                        id === "nearme_vivo" ? "vivo_sub" : id === "oppo" ? "oppo_sub" : "uc_sub";
                    const sub = b.dataset.sub,
                        reqGame = ui.game;
                    mustOk(
                        await api(ep, {
                            sub,
                        }),
                    );
                    if (!(await loadConfirmed()) || ui.st!.gameId !== reqGame) {
                        if (myGen === ui.sheetGen) closeSheet();
                        toast("小号切换已保存，但状态刷新失败，请手动刷新确认");
                        return;
                    }
                    if (subConfirmState(ui.st, String(id), sub) !== "active") {
                        if (myGen === ui.sheetGen) openSheet(id);
                        toast("小号切换未确认生效，请刷新后重试");
                        return;
                    }
                    if (myGen === ui.sheetGen) openSheet(id);
                    toast("已切换小号");
                });
        });
        const ub = $("useChBtn");
        if (ub)
            ub.onclick = async () => {
                if ((await setMode(id, ub)) && myGen === ui.sheetGen) closeSheet();
            };
        const ab = $("addAccBtn");
        if (ab) ab.onclick = () => openSheet(id, true);
        const vb = $("verifyBtn");
        if (vb)
            vb.onclick = () =>
                guard(vb, async () => {
                    setSheetStatus("正在向渠道校验并同步状态…", "mut");
                    let r: import("../types").PanelApiResult | null = null;
                    try {
                        r = mustOk(
                            await api(
                                "verify",
                                {
                                    ch: id,
                                },
                                28000,
                            ),
                        );
                        if (!["valid", "expired", "network_error"].includes(String(r!.status)))
                            throw new Error("服务返回未知校验状态，请重试");
                    } catch (err) {
                        if (myGen === ui.sheetGen) setSheetStatus(humanErr(err), "bad");
                        return;
                    }
                    const cls =
                        r!.status === "valid"
                            ? "ok"
                            : r!.status === "network_error"
                              ? "warn"
                              : "bad";
                    const msg =
                        isStr(r!.message) && r!.message
                            ? r!.message
                            : r!.status === "valid"
                              ? "登录有效"
                              : "登录已失效，请重新登录";
                    const ok = await loadConfirmed();
                    if (myGen !== ui.sheetGen) return; // sheet 已换代，不往新 sheet 写状态
                    if (!ok) {
                        setSheetStatus(msg + "（状态刷新失败，显示的可能是旧状态）", "warn");
                        return;
                    }
                    const nm = ui.st!.modes.find((x) => x.id === id);
                    if (r!.status === "valid" && (!nm || !nm.loggedIn)) {
                        setSheetStatus("校验结果与当前状态不一致，请刷新后查看", "warn");
                        return;
                    }
                    if (nm && nm.loggedIn && myGen === ui.sheetGen) openSheet(id); // 同步小号列表等最新状态
                    setSheetStatus(msg, cls);
                });
    } else {
        const bb = $("backAccBtn");
        if (bb) bb.onclick = () => openSheet(id, false);
        renderLoginArea(m);
    }
}

export function renderLoginArea(m: PanelMode) {
    const box = $("loginArea");
    if (!box) return;
    if (m.id === "nearme_vivo" || m.id === "oppo") {
        box.innerHTML =
            '<div class="tabs" role="tablist"><button class="tab on" id="tabQr" role="tab" aria-selected="true">扫码登录</button><button class="tab" id="tabWeb" role="tab" aria-selected="false">网页登录</button></div><div id="loginBody"></div>';
        const switchTab = (isQr: unknown) => {
            stopPoll();
            must$("tabQr").className = "tab" + (isQr ? " on" : "");
            must$("tabWeb").className = "tab" + (!isQr ? " on" : "");
            must$("tabQr").setAttribute("aria-selected", isQr ? "true" : "false");
            must$("tabWeb").setAttribute("aria-selected", isQr ? "false" : "true");
            if (isQr) startQr(m, $("loginBody"));
            else {
                must$("loginBody").innerHTML =
                    '<div class="empty" style="padding:14px 8px 6px">将跳转到 ' +
                    esc(m.shortName) +
                    " 官方网页完成登录，登录后会自动返回本面板并切换渠道。</div>" +
                    '<button class="btn pri" id="goWebBtn">前往 ' +
                    esc(m.shortName) +
                    " 网页登录</button>";
                must$("goWebBtn").onclick = (e) =>
                    startRedirect(m.id, e.currentTarget as HTMLElement);
            }
        };
        must$("tabQr").onclick = () => switchTab(true);
        must$("tabWeb").onclick = () => switchTab(false);
        switchTab(true);
        return;
    }
    if (m.auth === "redirect") {
        box.innerHTML =
            '<div class="empty" style="padding:12px 6px 6px">将跳转至 ' +
            esc(m.shortName) +
            " 官方授权页面，完成登录后自动返回本面板。</div>" +
            '<button class="btn pri" id="goWebBtn">前往 ' +
            esc(m.shortName) +
            " 授权登录</button>";
        must$("goWebBtn").onclick = (e) => startRedirect(m.id, e.currentTarget as HTMLElement);
        return;
    }
    if (m.auth === "sms") {
        renderSms(m, box);
        return;
    }
    if (m.auth === "qr" || m.auth === "qr_img" || m.auth === "qr_web") {
        startQr(m, box);
        return;
    }
    box.innerHTML = '<div class="status-box show bad">该渠道登录方式暂不受支持，请刷新后重试</div>';
}

export async function startRedirect(ch: unknown, btn: HTMLElement | null) {
    if (!START_CHANNELS.has(String(ch))) {
        toast("该渠道暂不支持网页授权");
        return;
    }
    const myGen = ui.sheetGen;
    await guard(btn, async () => {
        setSheetStatus("正在生成授权链接…", "mut");
        let r: import("../types").PanelApiResult | null = null;
        try {
            r = mustOk(await api("start/" + encodeURIComponent(String(ch)), {}, 28000));
        } catch (err) {
            if (myGen !== ui.sheetGen || ui.sheetCh !== ch) return; // sheet 已关闭/换代：静默，不误报
            throw err;
        }
        // 返回后复查代次：等待期间 sheet 已关闭/重开/切渠道/切 tab 时
        // 不得把用户强行跳走。
        if (myGen !== ui.sheetGen || ui.sheetCh !== ch || (btn && !btn.isConnected)) return;
        const u = isStr(r!.url) ? safeWebUrl(r!.url, ch) : "";
        if (!u) throw new Error("未获取到有效的授权链接");
        location.href = String(u);
    });
}

// ── QR 轮询状态机（纯函数）───────────────────────────────────────────
export const QR_TTL_MS = 10 * 60 * 1000;
export const QR_GRANT_TTL_MS = 5 * 60 * 1000; // 荣耀 grant 确认窗口（后端 grantAt 5 分钟）
export function qrPollDecision(o: {
    startedAt: number;
    ttl?: number;
    now: number;
    [key: string]: unknown;
}) {
    const deadline = o.startedAt + (o.ttl || QR_TTL_MS);
    // 过期检查必须在 waiting-grant 之前，否则 need_grant 后永不过期、永久卡住。
    // 但 network_error 不是过期证据：网络暂时失败时不按本地时钟判死，
    // 给一个 grant 窗口长度的宽限继续退避重试，由后端 expired 状态
    // 决定终止；宽限用完仍 network_error 才判过期，不无限重试。
    // waiting-grant（未点确认）不享宽限：grant 窗口是真实期限。
    const netGrace = o.lastStatus === "network_error" && (!o.needConfirm || o.confirm);
    if (o.now >= deadline && !(netGrace && o.now < deadline + QR_GRANT_TTL_MS)) return "expired";
    if (!o.confirm && o.needConfirm) return "waiting-grant";
    if (o.inFlight) return "busy";
    return "poll";
}

export function qrPollDelay(kind: unknown, streak: unknown, ch?: string) {
    // 正常等待 2s；华为/荣耀长轮询（服务端阻塞约 8~10s）返回后只等
    // 600ms 再查（上游 v2.1.6）；网络/未知/限流指数退避 4→8→16→30s
    if (kind === "pending" || kind === "scanned" || kind === "ok")
        return ch === "huawei" || ch === "honor_sdk" ? 600 : 2000;
    const cap = kind === "rate_limited" ? 60000 : 30000;
    return Math.min(cap, 2000 * 2 ** Math.max(1, Number(streak) || 1));
}

export function qrCacheKey(ch: string, gameId?: string) {
    return (gameId === undefined ? ui.game : gameId) + ":" + ch;
}
// 缓存条目上限：键为 游戏:渠道，正常有限，但仍封顶淘汰（先清过期，
// 再按最久未用淘汰），防异常状态下无界增长。qrGenAt 同理（只记 3 秒节流）。
export const QR_CACHE_MAX = 24;

export function qrCacheSet(key: unknown, val: unknown) {
    const now = Date.now();
    for (const [k, v] of qrCache)
        if (!v || now - v.startedAt >= (v.ttl || QR_TTL_MS)) qrCache.delete(k);
    qrCache.delete(key);
    qrCache.set(key, val); // 重插到末尾 = 最近使用
    while (qrCache.size > QR_CACHE_MAX) qrCache.delete(qrCache.keys().next().value);
}

export function qrGenMark(key: unknown) {
    const now = Date.now();
    for (const [k, t] of qrGenAt) if (now - t >= 3000) qrGenAt.delete(k);
    qrGenAt.delete(key);
    qrGenAt.set(key, now);
    while (qrGenAt.size > QR_CACHE_MAX) qrGenAt.delete(qrGenAt.keys().next().value);
}

export function qrThrottleLeft(ch: string, now: number) {
    const last = qrGenAt.get(qrCacheKey(ch)) || 0;
    return Math.max(0, 3000 - ((now || Date.now()) - last));
}
// QR 编码器上限 v14-L byte mode：数据码字 461，扣 mode+长度头 20 bit，
// 最多 458 字节。按 UTF-8 字节预检（多字节字符按字节算，不按字符数），
// 超限直接报内容过长，不等 renderSvg 抛错后笼统报渲染失败。
export const QR_TEXT_MAX_BYTES = 458;

export function qrTextFits(text: string) {
    return isStr(text) && new TextEncoder().encode(text).length <= QR_TEXT_MAX_BYTES;
}
// 过期回读的基线：生成二维码时该渠道是否已确认登录。已登录时回读到
// 「已登录」不能证明本次扫码成功（可能是旧账号），须账号变化或
// updatedAt 变新才算本次登录落盘。
export function qrLoginBaseline(statusObj: PanelStatus | null, ch: string) {
    const mode =
        statusObj && Array.isArray(statusObj.modes)
            ? statusObj.modes.find((x) => x.id === ch)
            : null;
    const acc = mode ? (mode.accounts || []).find((a) => a.id === mode.activeAccountId) : null;
    return {
        confirmed: loginConfirmState(statusObj, ch) !== "unconfirmed",
        accountId: mode ? mode.activeAccountId : "",
        updatedAt: acc ? acc.updatedAt : 0,
    };
}

export function qrExpiredLoginConfirmState(
    statusObj: PanelStatus | null,
    ch: string,
    baseline: Record<string, unknown>,
) {
    const conf = loginConfirmState(statusObj, ch);
    if (conf === "unconfirmed") return conf;
    if (!baseline || !baseline.confirmed) return conf;
    const mode = statusObj?.modes.find((x) => x.id === ch);
    if (!mode) return "unconfirmed";
    if (mode.activeAccountId !== baseline.accountId) return conf;
    const acc = (mode.accounts || []).find((a) => a.id === mode.activeAccountId);
    return acc && Number(acc.updatedAt) > Number(baseline.updatedAt) ? conf : "unconfirmed";
}

export function closeVerifyOverlay() {
    if (ui.verifyCleanup) {
        try {
            ui.verifyCleanup();
        } catch (_) {}
        ui.verifyCleanup = null;
    }
    if (ui.verifyOv && ui.verifyOv.parentNode) ui.verifyOv.parentNode.removeChild(ui.verifyOv);
    ui.verifyOv = null;
}

export function openVerifyOverlay(title: unknown, tip: unknown, onCancel: unknown) {
    closeVerifyOverlay();
    const ov = document.createElement("div");
    ov.style.cssText =
        "position:fixed;inset:0;z-index:2147483647;background:#fff;display:flex;flex-direction:column;";
    const bar = document.createElement("div");
    bar.style.cssText =
        "height:46px;padding:0 14px;background:#111827;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px;flex-shrink:0;";
    const t = document.createElement("span");
    t.textContent = String(title ?? "");
    const right = document.createElement("div");
    right.style.cssText = "display:flex;gap:8px;";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "取消";
    cancelBtn.style.cssText =
        "background:rgba(255,255,255,.16);color:#fff;border:0;border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;";
    cancelBtn.onclick = () => {
        closeVerifyOverlay();
        if (typeof onCancel === "function") onCancel();
    };
    right.appendChild(cancelBtn);
    bar.appendChild(t);
    bar.appendChild(right);
    ov.appendChild(bar);
    if (tip) {
        const tipEl = document.createElement("div");
        tipEl.style.cssText =
            "padding:6px 12px;background:#eff6ff;color:#1e40af;font-size:12px;text-align:center;flex-shrink:0;";
        tipEl.textContent = String(tip);
        ov.appendChild(tipEl);
    }
    document.body.appendChild(ov);
    ui.verifyOv = ov;
    return {
        ov,
        right,
    };
}

export function loadOppoDxSdk() {
    const d = "https://captcha-sec.heytapmobi.com";
    if (
        (window as Window & { _dx?: { Captcha?: unknown } })._dx &&
        typeof (window as Window & { _dx?: { Captcha?: unknown } })._dx?.Captcha === "function"
    )
        return Promise.resolve(d);
    if (ui.oppoDxPromise) return ui.oppoDxPromise;
    ui.oppoDxPromise = new Promise((resolve, reject) => {
        const sc = document.createElement("script");
        sc.src = d + "/dx-captcha/index.js";
        sc.crossOrigin = "anonymous";
        let settled = false;
        const tm = setTimeout(() => {
            if (!settled) {
                settled = true;
                ui.oppoDxPromise = null;
                reject(new Error("滑块组件加载超时"));
            }
        }, 12000);
        sc.onload = () => {
            if (!settled) {
                settled = true;
                clearTimeout(tm);
                if (
                    (window as Window & { _dx?: { Captcha?: unknown } })._dx &&
                    typeof (window as Window & { _dx?: { Captcha?: unknown } })._dx?.Captcha ===
                        "function"
                )
                    resolve(d);
                else {
                    ui.oppoDxPromise = null;
                    reject(new Error("滑块组件初始化失败"));
                }
            }
        };
        sc.onerror = () => {
            if (!settled) {
                settled = true;
                clearTimeout(tm);
                ui.oppoDxPromise = null;
                reject(new Error("滑块组件加载失败"));
            }
        };
        document.body.appendChild(sc);
    });
    return ui.oppoDxPromise;
}

export async function startQr(
    m: PanelMode,
    box: HTMLElement | null,
    opts?: Record<string, unknown>,
) {
    if (!box) return;
    const force = Boolean(opts && opts.force);
    stopPoll();
    const gen = ui.pollGen,
        mySheetGen = ui.sheetGen,
        reqGame = ui.game;
    const myPollCtl = new AbortController();
    ui.pollCtl = myPollCtl; // stopPoll 取消在途 qr/start、qr/poll
    const baseline = qrLoginBaseline(ui.st, m.id);
    setSheetStatus("", "");
    const failBox = (msg: unknown, r?: unknown) => {
        if (!box || gen !== ui.pollGen || !box.isConnected) return;
        box.innerHTML =
            '<div class="status-box show bad">' +
            esc(msg) +
            "</div>" +
            webButtonHtml(r || {}, "pri", m.id) +
            '<button class="btn soft" id="qrRetry">重新生成二维码</button>';
        const rt = $("qrRetry");
        if (rt)
            rt.onclick = () =>
                guard(rt, () =>
                    startQr(m, box, {
                        force: true,
                    }),
                );
    };
    // 节流与复用：重开 sheet/切 tab 复用未过期二维码；强制刷新 3 秒内只生成一次
    const ckey = qrCacheKey(m.id, ui.game);
    let r: import("../types").PanelApiResult | null = null,
        startedAt = Date.now(),
        pollTtl = QR_TTL_MS;
    const cached = qrCache.get(ckey);
    const cachedTtl = cached && (cached.ttl || QR_TTL_MS);
    // grant 阶段缓存复用不留 30 秒余量：重开 sheet 应恢复确认窗口，
    // 哪怕只剩几秒，也比生成新码顶掉 grant 好。
    const cachedFresh =
        Boolean(cached) &&
        Date.now() - cached.startedAt <
            (cachedTtl === QR_GRANT_TTL_MS ? cachedTtl : cachedTtl - 30000);
    if (!force && cachedFresh) {
        r = cached.r;
        startedAt = cached.startedAt;
        pollTtl = cachedTtl;
        qrCacheSet(ckey, cached); // 命中刷新最近使用顺序
    } else {
        const waitMs = qrThrottleLeft(m.id, Date.now());
        if (waitMs > 0 && cachedFresh) {
            r = cached.r;
            startedAt = cached.startedAt;
            pollTtl = cachedTtl;
            qrCacheSet(ckey, cached);
            toast("二维码刚生成，请 " + Math.ceil(waitMs / 1000) + " 秒后再刷新");
        } else if (waitMs > 0) {
            failBox(
                "二维码生成太频繁，请 " + Math.ceil(waitMs / 1000) + " 秒后再试",
                cached && cached.r,
            );
            return;
        } else {
            qrGenMark(ckey);
            box.innerHTML =
                '<div class="qr-wrap"><div class="qr-frame"><div class="skel" style="width:168px;height:168px;border-radius:14px"></div></div><div class="qr-state" role="status" aria-live="polite">正在获取二维码…</div></div>';
            try {
                r = await api(
                    "qr/start",
                    {
                        ch: m.id,
                    },
                    28000,
                    myPollCtl.signal,
                );
            } catch (e) {
                failBox(humanErr(e), null);
                return;
            }
            if (gen !== ui.pollGen || !box.isConnected) return;
            if (!r || r!.ok !== true) {
                qrCache.delete(ckey);
                failBox(humanErr((r && (r!.error ?? r!.msg)) || "二维码生成失败"), r);
                return;
            }
            if (!isStr(r!.sid) || !r!.sid) {
                qrCache.delete(ckey);
                failBox("二维码状态异常，请重新生成", r);
                return;
            }
            startedAt = Date.now();
            pollTtl = QR_TTL_MS;
            qrCacheSet(ckey, {
                r,
                startedAt,
                ttl: pollTtl,
            });
        }
    }
    // 无内容不生成假码：图片须过白名单，文本须为非空字符串且可渲染
    let inner = "";
    if (r!.kind === "img") {
        const src = safeImg(r!.qrImg);
        if (!src) {
            qrCache.delete(ckey);
            failBox("二维码图片地址不合法，请重新生成", r);
            return;
        }
        inner =
            '<img id="qrImg" src="' + esc(src) + '" alt="登录二维码" referrerpolicy="no-referrer">';
    } else if (r!.kind === "text" || r!.kind === undefined) {
        if (!isStr(r!.qrText) || !r!.qrText.trim()) {
            qrCache.delete(ckey);
            failBox("二维码内容为空，请重新生成", r);
            return;
        }
        if (!qrTextFits(r!.qrText)) {
            qrCache.delete(ckey);
            failBox("二维码内容过长，无法生成，请重新生成", r);
            return;
        }
        try {
            inner = QR.renderSvg(r!.qrText);
        } catch (_) {
            qrCache.delete(ckey);
            failBox("二维码渲染失败，请重新生成", r);
            return;
        }
    } else {
        qrCache.delete(ckey);
        failBox("服务返回了未知的二维码类型，请重新生成", r);
        return;
    }
    box.innerHTML =
        '<div class="qr-wrap"><div class="qr-frame">' +
        inner +
        "</div><br>" +
        '<div class="qr-state" id="qrState" role="status" aria-live="polite"><span class="pulse"></span><span id="qrTxt">等待扫码…</span></div>' +
        '<p class="qr-tip">' +
        esc(isStr(r!.tip) && r!.tip ? r!.tip : "请使用对应 App 扫码登录") +
        "</p></div>" +
        '<div id="grantBox"></div>' +
        webButtonHtml(r, "pri", m.id) +
        '<button class="btn ghost" id="qrRetry">刷新二维码</button>';
    must$("qrRetry").onclick = () =>
        guard($("qrRetry"), () =>
            startQr(m, box, {
                force: true,
            }),
        );
    const qrImgEl = $("qrImg");
    if (qrImgEl)
        qrImgEl.addEventListener("error", () => {
            if (gen !== ui.pollGen) return;
            stopPoll();
            qrCache.delete(ckey);
            failBox("二维码图片加载失败，请重新生成", r);
        });

    let inFlight = false,
        needConfirm = false,
        unknownStreak = 0,
        errStreak = 0,
        terminal = false,
        lastStatus = "";
    let lastQrState = "";
    const setQrState = (txt: string, cls: string, pulse: unknown) => {
        const key = txt + "|" + (cls || "") + "|" + (pulse ? 1 : 0);
        if (key === lastQrState) return;
        const s = $("qrState");
        if (!s) return;
        lastQrState = key;
        s.className = "qr-state" + (cls ? " " + cls : "");
        s.innerHTML =
            (pulse ? '<span class="pulse"></span>' : "") + "<span>" + esc(txt) + "</span>";
    };
    const schedule = (delay: unknown) => {
        if (gen !== ui.pollGen || terminal) return;
        if (ui.poll) clearTimeout(ui.poll);
        // 不晚于过期时刻醒来检查过期（waiting-grant 时也一样）；
        // network_error 宽限期内按宽限截止算，避免 250ms 忙轮询打后端。
        const deadline =
            startedAt + pollTtl + (lastStatus === "network_error" ? QR_GRANT_TTL_MS : 0);
        const untilExpiry = Math.max(250, deadline - Date.now());
        ui.poll = setTimeout(
            () => {
                ui.poll = null;
                pollOnce(false);
            },
            Math.min(Number(delay), untilExpiry),
        );
    };
    const finishTerminal = (txt: string, cls: string) => {
        terminal = true;
        stopPoll();
        qrCache.delete(ckey);
        setQrState(String(txt), String(cls), false);
        const gb = $("grantBox");
        if (gb) gb.innerHTML = "";
    };
    const showGrantBtn = (label: unknown) => {
        const gb = $("grantBox");
        if (!gb) return null;
        gb.innerHTML = '<button class="btn ok" id="grantBtn">' + esc(label) + "</button>";
        const gbtn = must$<HTMLButtonElement>("grantBtn");
        gbtn.onclick = () =>
            guard(gbtn, async () => {
                gbtn.disabled = true;
                gbtn.textContent = "正在完成授权…";
                setQrState("正在完成授权…", "", true);
                // 若普通轮询正在进行，等它结束再发确认，避免确认请求被 inFlight 吞掉、按钮消失
                for (let i = 0; i < 40 && gen === ui.pollGen && !terminal; i++) {
                    const res = await pollOnce(true);
                    if (res !== "busy") return;
                    await new Promise((res2) => setTimeout(res2, 500));
                }
                if (gen === ui.pollGen && !terminal && gbtn.isConnected) {
                    gbtn.disabled = false;
                    gbtn.textContent = "重新确认授权";
                    setQrState("授权确认未发出，请点「重新确认授权」重试", "warn", false);
                }
            });
        return gbtn;
    };
    let oppoStepBusy = false;
    const oppoSuccess = async (p: Record<string, unknown>) => {
        terminal = true;
        stopPoll();
        qrCache.delete(ckey);
        closeVerifyOverlay();
        setQrState("扫码完成，正在确认登录结果…", "", true);
        const ok = await loadConfirmed();
        if (gen !== ui.pollGen && ui.sheetCh !== m.id) return;
        if (!ok || ui.st!.gameId !== reqGame) {
            setQrState("登录已完成，但状态刷新失败，请手动刷新确认", "warn", false);
            toast("登录已完成，但状态刷新失败，请手动刷新确认");
            return;
        }
        const conf = loginConfirmState(ui.st, m.id);
        if (conf === "unconfirmed") {
            setQrState("登录结果未确认，请刷新后查看渠道状态", "warn", false);
            toast("登录结果未确认，请刷新后查看渠道状态");
            return;
        }
        setQrState("登录成功" + (isStr(p.nick) && p.nick ? " · " + p.nick : ""), "ok", false);
        setTimeout(() => {
            if (mySheetGen === ui.sheetGen && ui.sheetCh === m.id) closeSheet();
            toast(
                conf === "param-override"
                    ? "登录成功（当前由模块参数接管，未自动切换）"
                    : "登录成功，已切换到 " + m.shortName,
            );
        }, 480);
    };
    const submitOppoStep = async (extra: unknown, busyMsg: unknown) => {
        if (oppoStepBusy || gen !== ui.pollGen || terminal) return;
        oppoStepBusy = true;
        setQrState(String(busyMsg), "", true);
        try {
            const p = await api(
                "qr/poll",
                Object.assign(
                    {
                        ch: m.id,
                        sid: r!.sid,
                        confirm: "0",
                    },
                    extra,
                ),
                25000,
                myPollCtl.signal,
            );
            if (gen !== ui.pollGen || terminal) return;
            oppoStepBusy = false;
            const status = isStr(p.status) ? p.status : "";
            lastStatus = status;
            if (status === "ok") {
                await oppoSuccess(p);
                return;
            }
            if (status === "need_captcha") {
                showOppoCaptcha(p);
                return;
            }
            if (status === "need_verify") {
                openOppoVerify(p);
                return;
            }
            if (status === "expired") {
                await confirmExpired(isStr(p.msg) && p.msg ? p.msg : "二维码已失效，请重新生成");
                return;
            }
            if (status === "pending" || status === "scanned" || status === "network_error") {
                needConfirm = false;
                setQrState(isStr(p.msg) && p.msg ? p.msg : "等待扫码…", "warn", true);
                schedule(
                    qrPollDelay(status === "network_error" ? "network_error" : "pending", 1, m.id),
                );
                return;
            }
            finishTerminal(
                isStr(p.msg) && p.msg ? p.msg : "OPPO 登录失败，请改用「网页登录」",
                "bad",
            );
        } catch (e) {
            oppoStepBusy = false;
            if (
                gen !== ui.pollGen ||
                terminal ||
                (e && (e as import("../types").PanelError).code === "aborted")
            )
                return;
            setQrState(humanErr(e) + "，请刷新二维码重试", "warn", false);
        }
    };
    const showOppoCaptcha = async (p: Record<string, unknown>) => {
        needConfirm = true; // waiting-grant 语义：停轮询等用户验证，过期检查照常
        setQrState(
            isStr(p.msg) && p.msg ? p.msg : "OPPO 触发安全校验，请完成下方滑块验证",
            "warn",
            false,
        );
        const gb = $("grantBox");
        if (!gb) return;
        gb.innerHTML =
            '<div id="qrCapBox" style="width:300px;max-width:100%;margin:10px auto;padding:10px;border-radius:12px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.08)"><div style="padding:48px 0;color:#6b7280;font-size:13px;text-align:center">正在加载 OPPO 安全滑块...</div></div>';
        schedule(5000);
        try {
            const d = await loadOppoDxSdk();
            if (gen !== ui.pollGen || terminal) return;
            const cb = $("qrCapBox");
            if (!cb) return;
            cb.innerHTML = "";
            const host = document.createElement("div");
            cb.appendChild(host);
            const aid =
                isStr(p.captchaAppId) && /^[a-zA-Z0-9_-]{8,128}$/.test(p.captchaAppId)
                    ? p.captchaAppId
                    : "4060aaa7cc8011b8664cb83cf655c3c0";
            (
                window as unknown as { _dx: { Captcha: (host: unknown, opt: unknown) => void } }
            )._dx.Captcha(host, {
                appId: aid,
                language: "zh_CN",
                width: Math.min(280, Math.max(220, (cb.clientWidth || 300) - 20)),
                isSaaS: false,
                apiServer: d,
                constIDServer: d + "/udid/c1",
                constID_js: d + "/dx-captcha/libs/const-id.js",
                ua_js: d + "/dx-captcha/libs/greenseer.js",
                publicPath: d + "/dx-captcha/",
                style: "embed",
                constID_options: {
                    iframeUrl: false,
                },
                success: (token: string) => {
                    const code = JSON.stringify({
                        success: true,
                        provider: "DINGXIANG",
                        result: JSON.stringify({
                            ret: 0,
                            ticket: String(token || ""),
                        }),
                    });
                    submitOppoStep(
                        {
                            captcha: code,
                        },
                        "滑块已通过，正在完成 OPPO 登录...",
                    );
                },
                fail: () => {
                    if (gen === ui.pollGen && !terminal)
                        setQrState("滑块验证未通过，请重试", "warn", false);
                },
            });
        } catch (e) {
            if (gen !== ui.pollGen || terminal) return;
            const gb2 = $("grantBox");
            if (gb2) gb2.innerHTML = "";
            setQrState(
                ((e as Error) && (e as Error).message ? (e as Error).message : "滑块加载失败") +
                    "，请改用下方「网页登录」",
                "bad",
                false,
            );
        }
    };
    const openOppoVerify = (p: Record<string, unknown>) => {
        needConfirm = true;
        setQrState(
            isStr(p.msg) && p.msg ? p.msg : "OPPO 触发二次安全校验，请在弹出的验证页中完成验证",
            "warn",
            false,
        );
        schedule(5000);
        let verifyUrl = "";
        try {
            const u = new URL(String(p.verifyUrl || ""));
            if (u.protocol === "https:" && u.hostname === "id.heytap.com") verifyUrl = u.href;
        } catch (_) {}
        if (!verifyUrl) {
            setQrState("OPPO 验证地址不合法，请改用「网页登录」", "bad", false);
            return;
        }
        const origin = "https://id.heytap.com";
        const { ov } = openVerifyOverlay("OPPO 二次安全校验", "", () => {
            if (gen === ui.pollGen && !terminal) {
                setQrState("已取消二次安全校验，可重新打开验证页或改用「网页登录」", "warn", false);
                const gb = $("grantBox");
                if (gb) {
                    gb.innerHTML =
                        '<button class="btn ok" id="oppoVerifyReopen">重新打开验证页</button>';
                    const b = $("oppoVerifyReopen");
                    if (b) b.onclick = () => openOppoVerify(p);
                }
            }
        });
        const fr = document.createElement("iframe");
        fr.style.cssText = "flex:1;width:100%;border:0;background:#fff;";
        fr.setAttribute("allow", "clipboard-read; clipboard-write");
        let port: MessagePort | null = null,
            msgFn: ((ev: MessageEvent) => void) | null = null;
        const bindChannel = () => {
            if (msgFn) {
                if (msgFn) window.removeEventListener("message", msgFn);
                msgFn = null;
            }
            if (port) {
                try {
                    port.onmessage = null;
                    port.close();
                } catch (_) {}
                port = null;
            }
            const mc = new MessageChannel();
            port = mc.port1;
            mc.port1.onmessage = (ev) => {
                const d = ev && ev.data;
                if (!d || typeof d !== "object") return;
                if (d.type === "validate_success" && d.ticket) {
                    closeVerifyOverlay();
                    submitOppoStep(
                        {
                            verifyTicket: String(d.ticket),
                            processToken: d.processToken ? String(d.processToken) : "",
                        },
                        "二次验证已通过，正在完成 OPPO 登录...",
                    );
                } else if (d.type === "close") {
                    closeVerifyOverlay();
                    if (gen === ui.pollGen && !terminal)
                        setQrState(
                            "已取消二次安全校验，可重新扫码或改用「网页登录」",
                            "warn",
                            false,
                        );
                }
            };
            msgFn = (ev) => {
                if (ev.origin !== origin) return;
                if (ev.data === "[MessageChannelDelegator-name]: identify$$channel_loaded$$") {
                    if (fr.contentWindow) {
                        try {
                            fr.contentWindow.postMessage(
                                "[MessageChannelDelegator-name]: identify$$message_channel_port_passed$$",
                                origin,
                                [mc.port2],
                            );
                        } catch (_) {}
                    }
                    if (msgFn) window.removeEventListener("message", msgFn);
                    msgFn = null;
                }
            };
            if (msgFn) window.addEventListener("message", msgFn);
        };
        ui.verifyCleanup = () => {
            if (msgFn) {
                if (msgFn) window.removeEventListener("message", msgFn);
                msgFn = null;
            }
            if (port) {
                try {
                    port.onmessage = null;
                    port.close();
                } catch (_) {}
                port = null;
            }
        };
        bindChannel();
        let firstLoad = true;
        fr.addEventListener("load", () => {
            if (firstLoad) {
                firstLoad = false;
                return;
            }
            bindChannel();
        });
        fr.src = verifyUrl;
        ov.appendChild(fr);
    };
    // 判过期前先回读：扫码确认与过期竞速时登录可能已落盘，只看 poll 的
    // expired 会误报失效。回读确认已登录（且非生成前旧账号，见 baseline）
    // 才报成功；确认不了才报过期。terminal 先置位防重入/重复回读。
    const confirmExpired = async (msg: unknown) => {
        if (terminal) return "expired";
        terminal = true;
        if (ui.poll) {
            clearTimeout(ui.poll);
            ui.poll = null;
        }
        setQrState("二维码已过期，正在确认登录结果…", "", true);
        const ok = await loadConfirmed();
        if (gen !== ui.pollGen) return "stale"; // 已被新二维码/sheet 取代，不动新状态
        const conf =
            ok && ui.st && ui.st!.gameId === reqGame
                ? qrExpiredLoginConfirmState(ui.st, m.id, baseline)
                : "unconfirmed";
        if (conf === "unconfirmed") {
            finishTerminal(msg + (ok ? "" : "（登录状态确认失败，请刷新后查看渠道状态）"), "bad");
            return "expired";
        }
        stopPoll();
        qrCache.delete(ckey);
        setQrState("登录成功", "ok", false);
        setTimeout(() => {
            if (mySheetGen === ui.sheetGen && ui.sheetCh === m.id) closeSheet();
            toast(
                conf === "param-override"
                    ? "登录成功（当前由模块参数接管，未自动切换）"
                    : "登录成功，已切换到 " + m.shortName,
            );
        }, 480);
        return "ok";
    };
    // 返回 "busy"/"waiting-grant"/"expired"/"stale" 表示本次未发请求；其余为已处理的状态
    const pollOnce = async (confirmFlag: unknown) => {
        if (gen !== ui.pollGen || terminal) return "stale";
        const decision = qrPollDecision({
            now: Date.now(),
            startedAt,
            ttl: pollTtl,
            lastStatus,
            needConfirm,
            confirm: confirmFlag,
            inFlight,
        });
        if (decision === "expired") {
            return confirmExpired(
                needConfirm
                    ? "授权确认已过期，请刷新二维码重新扫码"
                    : "二维码已过期，请刷新二维码重新扫码",
            );
        }
        if (decision === "waiting-grant") {
            schedule(5000);
            return "waiting-grant";
        }
        if (decision === "busy") return "busy";
        inFlight = true;
        try {
            const p = await api(
                "qr/poll",
                {
                    ch: m.id,
                    confirm: confirmFlag ? "1" : "0",
                    sid: r!.sid,
                },
                25000,
                myPollCtl.signal,
            );
            if (gen !== ui.pollGen || terminal) return "stale"; // 过期回读已接管终局时，在途结果不重复处理
            const status = isStr(p.status) ? p.status : "";
            lastStatus = status;
            const pmsg = isStr(p.msg) && p.msg ? p.msg : "";
            if (
                [
                    "ok",
                    "pending",
                    "scanned",
                    "need_grant",
                    "need_captcha",
                    "need_verify",
                    "network_error",
                    "expired",
                    "error",
                    "stale",
                ].includes(status)
            )
                unknownStreak = 0;
            if (status === "ok") {
                // 先回读确认（已登录且为当前模式/参数接管），确认后才报成功
                terminal = true;
                stopPoll();
                qrCache.delete(ckey);
                setQrState("扫码完成，正在确认登录结果…", "", true);
                const ok = await loadConfirmed();
                if (gen !== ui.pollGen && ui.sheetCh !== m.id) return "ok";
                if (!ok || ui.st!.gameId !== reqGame) {
                    setQrState("登录已完成，但状态刷新失败，请手动刷新确认", "warn", false);
                    toast("登录已完成，但状态刷新失败，请手动刷新确认");
                    return "ok";
                }
                const conf = loginConfirmState(ui.st, m.id);
                if (conf === "unconfirmed") {
                    setQrState("登录结果未确认，请刷新后查看渠道状态", "warn", false);
                    toast("登录结果未确认，请刷新后查看渠道状态");
                    return "ok";
                }
                setQrState(
                    "登录成功" + (isStr(p.nick) && p.nick ? " · " + p.nick : ""),
                    "ok",
                    false,
                );
                setTimeout(() => {
                    if (mySheetGen === ui.sheetGen && ui.sheetCh === m.id) closeSheet();
                    toast(
                        conf === "param-override"
                            ? "登录成功（当前由模块参数接管，未自动切换）"
                            : "登录成功，已切换到 " + m.shortName,
                    );
                }, 480);
            } else if (status === "pending") {
                errStreak = 0;
                if (!needConfirm) setQrState("等待扫码…", "", true);
                schedule(qrPollDelay("pending", 0, m.id));
            } else if (status === "scanned") {
                errStreak = 0;
                setQrState("已扫码，请在手机上确认", "warn", true);
                schedule(qrPollDelay("scanned", 0, m.id));
            } else if (status === "need_captcha" && m.id === "oppo") {
                errStreak = 0;
                showOppoCaptcha(p);
            } else if (status === "need_verify" && m.id === "oppo") {
                errStreak = 0;
                openOppoVerify(p);
            } else if (status === "need_grant") {
                errStreak = 0;
                if (!needConfirm) {
                    // grant 窗口独立计时：后端已把 pending createdAt 重置到
                    // grant 时刻、grantAt 5 分钟把关，本地过期基准同步重置，
                    // grant 在第 9 分钟出现也有完整 5 分钟，不被二维码
                    // 生成+10 分钟截断。重复 need_grant 不再重置，防续命。
                    startedAt = Date.now();
                    pollTtl = QR_GRANT_TTL_MS;
                    qrCacheSet(ckey, {
                        r,
                        startedAt,
                        ttl: pollTtl,
                    });
                }
                needConfirm = true;
                setQrState(pmsg || "首次登录需要确认授权", "warn", false);
                showGrantBtn(confirmFlag ? "重新确认授权" : "确认授权并完成登录");
                schedule(5000); // 只为过期检查醒来，不发请求（waiting-grant）
            } else if (status === "network_error") {
                errStreak++;
                setQrState(pmsg || "网络异常，正在重试…", "warn", true);
                if (confirmFlag) showGrantBtn("重新确认授权");
                schedule(qrPollDelay("network_error", errStreak));
            } else if (status === "expired") {
                return confirmExpired(pmsg || "二维码已失效，请重新生成");
            } else if (status === "error" || status === "stale") {
                finishTerminal(pmsg || "二维码已失效，请重新生成", "bad");
            } else {
                // 未知状态明确提示并有限重试，不静默等到 10 分钟过期
                unknownStreak++;
                errStreak++;
                if (unknownStreak >= 5) {
                    finishTerminal(
                        "服务返回未知状态" +
                            (status ? "（" + status + "）" : "") +
                            "，请刷新二维码重试",
                        "bad",
                    );
                } else {
                    setQrState(
                        "服务返回未知状态" +
                            (status ? "（" + status + "）" : "") +
                            "，正在重试（" +
                            unknownStreak +
                            "/5）…",
                        "warn",
                        true,
                    );
                    if (confirmFlag) showGrantBtn("重新确认授权");
                    schedule(qrPollDelay("unknown", errStreak));
                }
            }
            return status || "unknown";
        } catch (e) {
            if (
                gen !== ui.pollGen ||
                terminal ||
                (e && (e as import("../types").PanelError).code === "aborted")
            )
                return "stale";
            if (
                e &&
                ((e as import("../types").PanelError).status === 401 ||
                    (e as import("../types").PanelError).status === 403 ||
                    (e as import("../types").PanelError).code === "unauthorized" ||
                    (e as import("../types").PanelError).code === "bad_origin")
            ) {
                // 凭证/来源失效时继续轮询只会一直失败：停轮询，明确提示重开
                finishTerminal("页面凭证已过期，请刷新本页后重新生成二维码", "bad");
                return "unauthorized";
            }
            errStreak++;
            lastStatus = "network_error";
            const rateLimited =
                e &&
                ((e as import("../types").PanelError).status === 429 ||
                    (e as import("../types").PanelError).code === "rate_limited" ||
                    (e as import("../types").PanelError).code === "too_many_requests");
            setQrState(
                humanErr(e) + (confirmFlag ? "，请重新确认授权" : "，正在重试…"),
                "warn",
                confirmFlag ? false : true,
            );
            if (confirmFlag) showGrantBtn("重新确认授权"); // 确认失败保留重试入口
            schedule(qrPollDelay(rateLimited ? "rate_limited" : "network_error", errStreak));
            return "error";
        } finally {
            inFlight = false;
        } // 必释放，含超时/异常/提前返回路径
    };
    ui.activePollFn = () => {
        if (ui.poll) {
            clearTimeout(ui.poll);
            ui.poll = null;
        }
        pollOnce(false);
    };
    pollOnce(false);
}

// ── 短信冷却 ──────────────────────────────────────────────────────────
// 区号/号码先归一（86/+86/0086、+86 前缀、空格横线等价），键只存 hash，
// 截止时间戳持久化到 localStorage：刷新页面、关 sheet 都不清零。
export function normalizeSmsTarget(countryCode: unknown, mobile: string) {
    let cc = String(countryCode ?? "")
        .trim()
        .replace(/[\s()-]/g, "");
    let mob = String(mobile ?? "")
        .trim()
        .replace(/[\s()-]/g, "");
    if (cc.startsWith("+")) cc = cc.slice(1);
    if (cc.startsWith("00")) cc = cc.slice(2);
    cc = cc.replace(/^0+/, "") || "86";
    if (mob.startsWith("+")) mob = mob.slice(1);
    if (mob.startsWith("00" + cc)) mob = mob.slice(2 + cc.length);
    else if (
        mob.startsWith(cc) &&
        mob.length - cc.length >= 7 &&
        (cc === "86" ? mob.length === 13 : mob.length > 10)
    )
        mob = mob.slice(cc.length);
    if (!/^\d{1,4}$/.test(cc) || !/^\d{5,15}$/.test(mob)) return null;
    if (cc === "86" && !/^1\d{10}$/.test(mob)) return null;
    return {
        countryCode: cc,
        mobile: mob,
    };
}

export function hashStr(str: string) {
    // cyrb53 双路 hash：仅为不在 localStorage 明文存手机号，非安全用途
    let h1 = 0xdeadbeef,
        h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 2654435761);
        h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

export function smsKey(ch: string, countryCode: unknown, mobile: string, gameId?: string) {
    const n = normalizeSmsTarget(countryCode, mobile);
    if (!n) return "";
    return (
        "smscd:v1:" +
        hashStr(
            (gameId === undefined ? ui.game : gameId) +
                "|" +
                ch +
                "|" +
                n.countryCode +
                "|" +
                n.mobile,
        )
    );
}
export const SMS_CD_STORE = "netease_panel_sms_cooldowns_v1";

export function smsCdReadAll(): Record<string, number> {
    try {
        const raw = localStorage.getItem(SMS_CD_STORE);
        const obj = raw ? JSON.parse(raw) : null;
        if (obj && typeof obj === "object" && !Array.isArray(obj))
            return obj as Record<string, number>;
    } catch (_) {}
    return {};
}

export function smsCdWriteAll(obj: unknown) {
    try {
        localStorage.setItem(SMS_CD_STORE, JSON.stringify(obj));
    } catch (_) {}
}

export function setSmsCooldown(key: unknown, ms: unknown, now?: unknown) {
    if (!key) return;
    const until = (Number(now) || Date.now()) + (Number(ms) || 60000);
    smsCooldowns.set(key, until);
    const all = smsCdReadAll(),
        t = Number(now) || Date.now();
    for (const k of Object.keys(all)) if (!(Number(all[k]) > t)) delete all[k]; // 顺手清过期
    all[String(key)] = until;
    const keys = Object.keys(all);
    if (keys.length > 50) for (const k of keys.slice(0, keys.length - 50)) delete all[k];
    smsCdWriteAll(all);
}

export function smsCooldownLeft(key: unknown, now?: unknown) {
    if (!key) return 0;
    const t = Number(now) || Date.now();
    let until = Number(smsCooldowns.get(key) || 0);
    const stored = Number(smsCdReadAll()[String(key)] || 0);
    if (stored > until) {
        until = stored;
        smsCooldowns.set(key, until);
    }
    const left = Math.ceil((until - t) / 1000);
    if (left <= 0) {
        smsCooldowns.delete(key);
        const all = smsCdReadAll();
        if (String(key) in all) {
            delete all[String(key)];
            smsCdWriteAll(all);
        }
        return 0;
    }
    return left;
}

export function smsFailureNeedsCooldown(f: unknown) {
    const err = (f || {}) as Record<string, unknown>;
    // 已发出请求后的失败一律冷却（超时/频控时短信可能已发出）；
    // 例外仅限明确未发出的：滑块未过（needCaptcha）、面板鉴权/来源/参数被拒。
    if (!f) return true;
    if (err.needCaptcha === true || err.needRecheck === true) return false;
    if (err.status === 401 || err.status === 403) return false;
    if (
        [
            "unauthorized",
            "bad_origin",
            "unknown_game",
            "unknown_channel",
            "unknown_mode",
            "invalid_json",
        ].includes(String(err.code))
    )
        return false;
    return true;
}

export function renderSms(m: PanelMode, box: HTMLElement | null) {
    if (!box) return;
    ui.cap = null;
    const is233 = m.id === "m233";
    box.innerHTML =
        '<div class="inp-grp">' +
        (is233
            ? ""
            : '<input class="inp cc" id="cc" value="86" inputmode="numeric" autocomplete="tel-country-code" aria-label="国家区号" title="国家区号">') +
        '<input class="inp" id="mobile" type="tel" inputmode="tel" autocomplete="tel" aria-label="手机号" placeholder="请输入手机号"></div>' +
        (is233 ? '<div id="capArea"></div>' : "") +
        '<div class="inp-grp"><input class="inp" id="smsCode" inputmode="numeric" autocomplete="one-time-code" aria-label="短信验证码" placeholder="短信验证码">' +
        '<button class="send-btn" id="sendSms">获取验证码</button></div>' +
        '<button class="btn pri" id="smsSubmit">登录并切换</button>';
    if (is233) loadCaptcha();
    const curTarget = () => {
        const mobile = ($("mobile") ? must$<HTMLInputElement>("mobile").value : "").trim();
        const cc = is233
            ? "86"
            : (($("cc") && must$<HTMLInputElement>("cc").value) || "86").trim() || "86";
        return normalizeSmsTarget(cc, mobile);
    };
    const curKey = () => {
        const t = curTarget();
        return t ? smsKey(m.id, t.countryCode, t.mobile) : "";
    };
    // 冷却按 手机号+渠道（+游戏/区号）记截止时间戳；关 sheet 重开、guard 的 finally 都不解除
    const applyCooldown = () => {
        const btn = $<HTMLButtonElement>("sendSms");
        if (!btn) return;
        clearSmsTm();
        const key = curKey(),
            left = key ? smsCooldownLeft(key) : 0;
        if (left > 0) {
            btn.dataset.locked = "1";
            btn.disabled = true;
            btn.textContent = left + "s";
            ui.smsTm = setInterval(() => {
                if (!btn.isConnected) {
                    clearSmsTm();
                    return;
                }
                const l = smsCooldownLeft(key);
                if (l > 0) {
                    btn.textContent = l + "s";
                    return;
                }
                clearSmsTm();
                delete btn.dataset.locked;
                if (curKey() === key) {
                    btn.disabled = false;
                    btn.textContent = "重新发送";
                } else applyCooldown();
            }, 500);
        } else {
            delete btn.dataset.locked;
            if (!ui.opBusy) btn.disabled = false;
            if (btn.textContent.endsWith("s")) btn.textContent = "获取验证码";
        }
    };
    must$("mobile").addEventListener("input", applyCooldown);
    if ($("cc")) must$("cc").addEventListener("input", applyCooldown);
    applyCooldown();
    const mySheetGen0 = ui.sheetGen;
    const openUcRecheck = (r: Record<string, unknown> | null, retry: (code: string) => void) => {
        let authUrl = "";
        try {
            const u = new URL(String(r!.authUrl || ""));
            if (u.protocol === "https:") authUrl = u.href;
        } catch (_) {}
        if (!authUrl) {
            setSheetStatus("九游验证地址不合法，请稍后重试", "bad");
            return;
        }
        const rid = isStr(r!.rid) ? r!.rid : "";
        setSheetStatus("触发九游安全验证，请在弹出的页面中完成验证...", "warn");
        let done = false,
            pollTm: ReturnType<typeof setInterval> | null = null,
            msgFn: ((ev: MessageEvent) => void) | null = null;
        const finish = (code: unknown) => {
            if (done || !code) return;
            done = true;
            closeVerifyOverlay();
            if (mySheetGen0 !== ui.sheetGen) return;
            setSheetStatus("安全验证已通过，正在继续...", "warn");
            retry(String(code));
        };
        const { ov, right } = openVerifyOverlay(
            "九游安全验证",
            "如验证页未显示或点击无响应，请点右上角「新窗口打开」完成验证后切回本页",
            () => {
                done = true;
                setSheetStatus("已取消九游安全验证", "warn");
            },
        );
        const extBtn = document.createElement("button");
        extBtn.type = "button";
        extBtn.textContent = "新窗口打开";
        extBtn.style.cssText =
            "background:#2563eb;color:#fff;border:0;border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer;";
        extBtn.onclick = () => {
            window.open(authUrl, "_blank");
        };
        right.insertBefore(extBtn, right.firstChild);
        const fr = document.createElement("iframe");
        fr.style.cssText = "flex:1;width:100%;border:0;background:#fff;";
        fr.setAttribute("allow", "clipboard-read; clipboard-write");
        fr.src = authUrl;
        ov.appendChild(fr);
        msgFn = (ev) => {
            const d = ev && ev.data;
            if (
                d &&
                d.type === "uc_recheck_ok" &&
                d.authCode &&
                (!rid || !d.rid || String(d.rid) === rid)
            )
                finish(String(d.authCode));
        };
        if (msgFn) window.addEventListener("message", msgFn);
        ui.verifyCleanup = () => {
            if (pollTm) {
                clearInterval(pollTm);
                pollTm = null;
            }
            if (msgFn) {
                if (msgFn) window.removeEventListener("message", msgFn);
                msgFn = null;
            }
        };
        if (rid) {
            pollTm = setInterval(async () => {
                if (done) return;
                try {
                    const p = await api(
                        "uc/recheck_poll",
                        {
                            rid,
                        },
                        10000,
                    );
                    if (p && p.done && p.authCode) finish(String(p.authCode));
                } catch (_) {}
            }, 600);
        }
    };
    const doSend = async (authCode: unknown) => {
        const target = curTarget();
        if (!target) {
            setSheetStatus("请填写正确的手机号（中国大陆号码为 11 位）", "warn");
            return;
        }
        const { countryCode, mobile } = target;
        const key = smsKey(m.id, countryCode, mobile);
        const left = authCode ? 0 : smsCooldownLeft(key);
        if (left > 0) {
            // 冷却中不发请求
            setSheetStatus("验证码发送太频繁，请 " + left + " 秒后再试", "warn");
            applyCooldown();
            return;
        }
        if (is233 && (!ui.cap || !ui.cap!.vt)) {
            setSheetStatus("请先拖动滑块完成拼图验证", "warn");
            return;
        }
        let r: import("../types").PanelApiResult | null = null;
        try {
            if (is233)
                r = await api(
                    "m233/send_sms",
                    {
                        game: ui.game,
                        mobile,
                        verificationToken: ui.cap!.vt,
                    },
                    28000,
                );
            else
                r = await api(
                    "uc/send_sms",
                    authCode
                        ? {
                              game: ui.game,
                              mobile,
                              countryCode,
                              authCode,
                          }
                        : {
                              game: ui.game,
                              mobile,
                              countryCode,
                          },
                    28000,
                );
        } catch (err) {
            // 超时/网络/频控等失败也设冷却：短信可能已发出，立刻重发只会触发频控
            if (smsFailureNeedsCooldown(err)) setSmsCooldown(key, 60000);
            setSheetStatus(humanErr(err) + (smsCooldownLeft(key) > 0 ? "，请稍候再试" : ""), "bad");
            applyCooldown();
            return;
        }
        if (r && r!.needCaptcha === true) {
            setSheetStatus(isStr(r!.error) && r!.error ? r!.error : "请重新完成滑块验证", "warn");
            loadCaptcha();
            return;
        }
        if (!is233 && r && r!.needRecheck === true && r!.authUrl) {
            openUcRecheck(r, (ac: unknown) => doSend(ac));
            return;
        }
        if (!r || r!.ok !== true) {
            if (smsFailureNeedsCooldown(r)) setSmsCooldown(key, 60000);
            setSheetStatus(humanErr((r && (r!.error ?? r!.msg)) || "验证码发送失败"), "bad");
            applyCooldown();
            return;
        }
        setSmsCooldown(key, 60000);
        setSheetStatus("验证码已发送，请注意查收", "ok");
        applyCooldown(); // 置 locked，guard finally 不会重新启用
    };
    must$("sendSms").onclick = (e) => guard(e.currentTarget as HTMLElement, () => doSend(""));
    const mySheetGen = ui.sheetGen;
    const doSubmit = async (authCode: unknown) => {
        const target = curTarget(),
            smsCode = must$<HTMLInputElement>("smsCode").value.trim();
        if (!target || !smsCode) {
            setSheetStatus("请填写正确的手机号和验证码", "warn");
            return;
        }
        const { countryCode, mobile } = target,
            reqGame = ui.game;
        let r: import("../types").PanelApiResult | null = null;
        try {
            if (is233)
                r = await api(
                    "m233/login",
                    {
                        game: ui.game,
                        mobile,
                        smsCode,
                    },
                    28000,
                );
            else
                r = await api(
                    "uc/login",
                    authCode
                        ? {
                              game: ui.game,
                              mobile,
                              smsCode,
                              countryCode,
                              authCode,
                          }
                        : {
                              game: ui.game,
                              mobile,
                              smsCode,
                              countryCode,
                          },
                    28000,
                );
        } catch (err) {
            setSheetStatus(humanErr(err), "bad");
            return;
        }
        if (!is233 && r && r!.needRecheck === true && r!.authUrl) {
            openUcRecheck(r, (ac: unknown) => doSubmit(ac));
            return;
        }
        if (!r || r!.ok !== true) {
            setSheetStatus(
                humanErr((r && (r!.error ?? r!.msg)) || "登录失败，请检查验证码"),
                "bad",
            );
            return;
        }
        if (!(await loadConfirmed()) || ui.st!.gameId !== reqGame) {
            setSheetStatus("登录已完成，但状态刷新失败，请手动刷新确认", "warn");
            return;
        }
        const conf = loginConfirmState(ui.st, m.id);
        if (conf === "unconfirmed") {
            setSheetStatus("登录结果未确认，请刷新后查看渠道状态", "warn");
            return;
        }
        if (mySheetGen === ui.sheetGen) closeSheet();
        toast(
            r!.subAccountsTruncated === true
                ? "登录成功（小号较多仅加载部分）"
                : conf === "param-override"
                  ? "登录成功（当前由模块参数接管，未自动切换）"
                  : "登录成功，已切换到 " + m.shortName,
        );
    };
    must$("smsSubmit").onclick = (e) => guard(e.currentTarget as HTMLElement, () => doSubmit(""));
}

export async function loadCaptcha() {
    clearCap();
    ui.cap = null; // 旧 verificationToken 不得在新滑块加载期间被复用
    const gen = ui.capGen;
    const area = $("capArea");
    if (!area) return;
    area.innerHTML =
        '<div class="cap-wrap"><div class="skel" style="height:130px;border-radius:12px"></div><div class="empty">加载安全验证…</div></div>';
    let r: import("../types").PanelApiResult | null = null;
    try {
        r = await api(
            "m233/captcha/create",
            {
                game: ui.game,
            },
            28000,
        );
    } catch (e) {
        if (gen !== ui.capGen || !area.isConnected) return;
        area.innerHTML =
            '<div class="cap-wrap"><div class="empty">' +
            esc(humanErr(e)) +
            '</div><button class="btn ghost" id="capRe">重试加载</button></div>';
        const b = $("capRe");
        if (b) b.onclick = () => loadCaptcha();
        return;
    }
    if (gen !== ui.capGen || !area.isConnected) return;
    const bgSrc = r && safeImg(r!.bg),
        pieceSrc = r && safeImg(r!.piece);
    const dim = (v: unknown, dflt: unknown) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 && n <= 4096 ? n : dflt;
    };
    if (!r || r!.ok !== true || !isStr(r!.token) || !r!.token || !bgSrc || !pieceSrc) {
        area.innerHTML =
            '<div class="cap-wrap"><div class="empty">' +
            esc(humanErr((r && (r!.error ?? r!.msg)) || "滑块加载失败")) +
            '</div><button class="btn ghost" id="capRe">重试加载</button></div>';
        const b = $("capRe");
        if (b) b.onclick = () => loadCaptcha();
        return;
    }
    r!.bgWidth = dim(r!.bgWidth, 310);
    r!.bgHeight = dim(r!.bgHeight, 155);
    r!.pieceWidth = dim(r!.pieceWidth, 47);
    r!.pieceHeight = dim(r!.pieceHeight, 155);
    ui.cap = {
        token: r!.token,
        vt: "",
    };
    area.innerHTML =
        '<div class="cap-wrap" id="capWrap"><div class="cap"><img class="bg" id="capBg" src="' +
        esc(bgSrc) +
        '" alt="bg"><img class="piece" id="capPiece" src="' +
        esc(pieceSrc) +
        '" alt="piece"></div>' +
        '<div class="cap-track"><div class="cap-fill" id="capFill"></div><span id="capTxt">向右拖动对齐缺口</span><div class="cap-thumb" id="capThumb">›</div>' +
        '<input class="cap-range" id="capRange" type="range" min="0" max="100" value="0" aria-label="滑块验证"></div></div>';
    const rng = must$<HTMLInputElement>("capRange"),
        piece = must$("capPiece"),
        fill = must$("capFill"),
        thumb = must$("capThumb"),
        txt = must$("capTxt"),
        wrap = must$("capWrap");
    const capImgFail = () => {
        if (gen !== ui.capGen || !area.isConnected) return;
        ui.cap = null;
        area.innerHTML =
            '<div class="cap-wrap"><div class="empty">滑块图片加载失败</div><button class="btn ghost" id="capRe">重试加载</button></div>';
        const b = $("capRe");
        if (b) b.onclick = () => loadCaptcha();
    };
    const capBg = $("capBg");
    if (capBg) capBg.addEventListener("error", capImgFail);
    if (piece) piece.addEventListener("error", capImgFail);
    const maxPct = Math.max(0, 100 - (Number(r!.pieceWidth) / Number(r!.bgWidth)) * 100);
    const syncVisual = (v: number) => {
        piece.style.left = (v / 100) * maxPct + "%";
        fill.style.width = (v === 0 ? 0 : Math.max(12, v)) + "%";
        thumb.style.left = "calc(" + v + "% - " + ((v / 100) * 40 - 3) + "px)";
    };
    const retrySoon = () => {
        if (ui.capTm) clearTimeout(ui.capTm);
        ui.capTm = setTimeout(() => {
            ui.capTm = null;
            if (gen === ui.capGen && $("capArea")) loadCaptcha();
        }, 700);
    };
    rng.oninput = () => syncVisual(Number(rng.value));
    rng.onchange = async () => {
        const v = Number(rng.value);
        if (v <= 0) return;
        rng.disabled = true;
        txt.textContent = "校验中…";
        try {
            const x = (v / 100) * (Number(r!.bgWidth) - Number(r!.pieceWidth));
            const vr = await api(
                "m233/captcha/verify",
                {
                    game: ui.game,
                    token: ui.cap!.token,
                    x,
                },
                28000,
            );
            if (gen !== ui.capGen || !wrap.isConnected) return;
            if (vr && vr.ok === true && isStr(vr.verificationToken) && vr.verificationToken) {
                ui.cap!.vt = vr.verificationToken;
                wrap.classList.add("ok");
                thumb.textContent = "✓";
                txt.textContent = "验证通过";
            } else {
                txt.textContent = "未对齐，请重试";
                rng.value = "0";
                syncVisual(0);
                retrySoon();
            }
        } catch (_) {
            if (gen !== ui.capGen || !txt.isConnected) return;
            txt.textContent = "校验失败，正在刷新";
            retrySoon();
        }
    };
}
