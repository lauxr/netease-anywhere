import { api, guard, mustOk } from "../api/client";
import {
    CHECK_SVG,
    esc,
    humanErr,
    metaOf,
    qrCache,
    qrGenAt,
    smsCooldowns,
    toast,
} from "../components/dom";
import { $, must$ } from "../components/query";
import { closeSheet, stopPoll } from "../components/sheet";
import { showAlert } from "../components/theme";
import { safeGameHref } from "../components/urls";
import { ui } from "../state/store";
import type { PanelGame, PanelStatus } from "../types";
import { openSheet, SMS_CD_STORE } from "./login";

export const isStr = (v: unknown) => typeof v === "string";
// 状态字段上限：服务端异常/被篡改时不把无界数组与超长字符串带进 DOM。
// 上限远高于真实规模（6 游戏/十余渠道/每渠道少量账号），只截断不报错；
// 截断后的一致性校验（当前游戏/模式必须在列表内等）照常执行。
export const capStr = (v: unknown, max: number, fb = "") => (isStr(v) ? v.slice(0, max) : fb);

export function validateStatus(input: unknown): import("../types").PanelStatus {
    const r = input as import("../types").PanelApiResult & Record<string, unknown>;
    if (!r || typeof r !== "object" || Array.isArray(r)) throw new Error("服务返回异常");
    // ok 字段若出现必须为 true（主脚本补齐 ok:true 后即为硬校验；缺失时兼容旧版）
    if ("ok" in r && r.ok !== true)
        throw new Error(humanErr(r.error ?? r.msg ?? "服务返回异常：状态未确认"));
    if (!isStr(r.gameId) || !r.gameId) throw new Error("服务返回异常：缺少游戏标识");
    if (!Array.isArray(r.games) || !r.games.length) throw new Error("服务返回异常：游戏列表为空");
    if (!Array.isArray(r.modes) || !r.modes.length) throw new Error("服务返回异常：渠道列表为空");
    r.gameId = String(r.gameId).slice(0, 128);
    const games = (r.games as Array<Record<string, unknown>>)
        .slice(0, 64)
        .filter((g) => g && isStr(g.id) && g.id && isStr(g.name));
    const modes = (r.modes as Array<Record<string, unknown>>)
        .slice(0, 64)
        .filter((m) => m && isStr(m.id) && m.id && isStr(m.name) && isStr(m.auth));
    r.games = games;
    r.modes = modes;
    for (const g of games) {
        g.id = String(g.id).slice(0, 128);
        g.name = String(g.name).slice(0, 256);
    }
    for (const m of modes) {
        m.id = String(m.id).slice(0, 128);
        m.name = String(m.name).slice(0, 256);
        m.auth = String(m.auth).slice(0, 64);
    }
    if (!games.length || !modes.length) throw new Error("服务返回异常：列表字段不完整");
    if (new Set(games.map((g) => g.id)).size !== games.length)
        throw new Error("服务返回异常：游戏标识重复");
    if (new Set(modes.map((m) => m.id)).size !== modes.length)
        throw new Error("服务返回异常：渠道标识重复");
    if (!games.some((g) => g.id === r.gameId))
        throw new Error("服务返回异常：当前游戏不在游戏列表中");
    for (const g of games) {
        g.activeMode = capStr(g.activeMode, 128);
        g.activeModeName = capStr(g.activeModeName, 256);
        g.paramOverride = capStr(g.paramOverride, 128);
    }
    for (const m of modes) {
        m.shortName = capStr(m.shortName, 256) || m.name;
        m.desc = capStr(m.desc, 512);
        m.active = m.active === true;
        m.loggedIn = m.loggedIn === true;
        m.nick = capStr(m.nick, 256);
        m.activeAccountId = capStr(m.activeAccountId, 128);
        m.accounts = (Array.isArray(m.accounts) ? m.accounts : [])
            .slice(0, 128)
            .filter((a) => a && isStr(a.id) && a.id)
            .map((a) => ({
                id: a.id.slice(0, 128),
                nick: capStr(a.nick, 256, "未命名账号"),
                uid: isStr(a.uid) || typeof a.uid === "number" ? String(a.uid).slice(0, 128) : "",
                updatedAt: Number.isFinite(Number(a.updatedAt)) ? Number(a.updatedAt) : 0,
                subOpenId: capStr(a.subOpenId, 128),
                subAccounts: (Array.isArray(a.subAccounts) ? a.subAccounts : [])
                    .slice(0, 128)
                    .filter(
                        (x: Record<string, unknown>) => x && (isStr(x.subOpenId) || isStr(x.id)),
                    )
                    .map((x: Record<string, unknown>) => ({
                        subOpenId: capStr(isStr(x.subOpenId) ? x.subOpenId : x.id, 128),
                        nickName: capStr(isStr(x.nickName) ? x.nickName : x.nick, 256),
                    })),
            }));
    }
    r.gameName = capStr(r.gameName, 256) || r.gameId;
    r.version = capStr(r.version, 64);
    r.appScheme = capStr(r.appScheme, 256);
    r.paramOverride = capStr(r.paramOverride, 128);
    r.activeMode = capStr(r.activeMode, 128);
    r.panelMode = capStr(r.panelMode, 128);
    r.stateError = capStr(r.stateError, 1024);
    r.backupWarning = capStr(r.backupWarning, 1024);
    r.pruneWarning = capStr(r.pruneWarning, 1024);
    r.panelGame = capStr(r.panelGame, 128) || r.gameId;
    if (!games.some((g) => g.id === r.panelGame))
        throw new Error("服务返回异常：上次游戏不在游戏列表中");
    r.qrRemember = r.qrRemember === true;
    const actives = modes.filter((m) => m.active);
    if (actives.length !== 1) throw new Error("服务返回异常：当前模式不唯一");
    if (!r.activeMode || actives[0].id !== r.activeMode)
        throw new Error("服务返回异常：当前模式不一致");
    if (r.panelMode && !modes.some((m) => m.id === r.panelMode))
        throw new Error("服务返回异常：面板模式不在渠道列表中");
    if (r.paramOverride && !modes.some((m) => m.id === r.paramOverride))
        throw new Error("服务返回异常：参数模式不在渠道列表中");
    if (r.paramOverride && r.activeMode !== r.paramOverride)
        throw new Error("服务返回异常：参数模式未生效");
    if (!r.paramOverride && r.panelMode && r.activeMode !== r.panelMode)
        throw new Error("服务返回异常：面板模式未生效");
    return r as unknown as import("../types").PanelStatus;
}
// ── 回读成功判定（纯函数，报成功前必须过这里）─────────────────────────
// 登录确认：已登录且（当前模式就是该渠道，或参数接管了别的模式但面板偏好已切到该渠道）
export function loginConfirmState(statusObj: PanelStatus | null, ch: string) {
    const m =
        statusObj && Array.isArray(statusObj.modes)
            ? statusObj.modes.find((x) => x.id === ch)
            : null;
    if (!m || !m.loggedIn) return "unconfirmed";
    if (m.active && statusObj!.activeMode === ch) return "active";
    if (statusObj!.paramOverride && statusObj!.paramOverride !== ch && statusObj!.panelMode === ch)
        return "param-override";
    return "unconfirmed";
}

export function modeConfirmState(statusObj: PanelStatus | null, id: unknown) {
    if (!statusObj || statusObj.panelMode !== id) return "unconfirmed";
    if (statusObj.paramOverride && statusObj.paramOverride !== id) return "param-override";
    const m = Array.isArray(statusObj.modes) ? statusObj.modes.find((x) => x.id === id) : null;
    return m && m.active && statusObj.activeMode === id ? "active" : "unconfirmed";
}

export function accountConfirmState(statusObj: PanelStatus | null, ch: string, aid: unknown) {
    const m =
        statusObj && Array.isArray(statusObj.modes)
            ? statusObj.modes.find((x) => x.id === ch)
            : null;
    if (!m || !m.loggedIn || m.activeAccountId !== aid) return "unconfirmed";
    if (m.active && statusObj!.activeMode === ch) return "active";
    if (statusObj!.paramOverride && statusObj!.paramOverride !== ch && statusObj!.panelMode === ch)
        return "param-override";
    return "unconfirmed";
}

export function subConfirmState(statusObj: PanelStatus | null, ch: string, sub: unknown) {
    const m =
        statusObj && Array.isArray(statusObj.modes)
            ? statusObj.modes.find((x) => x.id === ch)
            : null;
    if (!m || !m.loggedIn || !sub) return "unconfirmed";
    const acc = (m.accounts || []).find((a) => a.id === m.activeAccountId);
    return acc && acc.subOpenId === sub ? "active" : "unconfirmed";
}
export async function load(silent?: boolean) {
    const gen = ++ui.loadGen,
        reqGame = ui.game;
    if (ui.loadCtl) ui.loadCtl.abort(); // 新 load 取消在途旧 load，不等它回来再丢弃
    const myCtl = new AbortController();
    ui.loadCtl = myCtl;
    const rb = must$("refreshBtn");
    rb.classList.add("spin");
    try {
        const r = validateStatus(await api("status", undefined, undefined, myCtl.signal));
        if (gen !== ui.loadGen) return "stale"; // 已被更新的 load 取代：旧结果不覆盖、不报成功、也不算失败
        if (reqGame && r.gameId !== reqGame) throw new Error("服务返回了其他游戏的状态，请重试");
        ui.st = r;
        ui.game = ui.st!.gameId;
        ui.lastLoadError = "";
        render();
        return "ok";
    } catch (e) {
        if (gen !== ui.loadGen) return "stale";
        const msg = humanErr(e);
        ui.lastLoadError = msg;
        if (!ui.st) {
            must$("metaLine").textContent = "Anywhere · 加载失败";
            must$("heroMode").textContent = "加载失败";
            must$("heroSub").textContent = msg;
            must$("heroSub").classList?.remove("acct");
            must$("heroPill").className = "pill bad";
            must$("heroPill").innerHTML = "<i></i>异常";
            must$("gamesBar").innerHTML = "";
            must$("officialGrid").innerHTML = "";
            must$("channelGrid").innerHTML =
                '<div class="empty">状态加载失败，请点右上角刷新重试</div>';
            must$("heroManage").style.display = "none";
            must$("heroVerify").style.display = "none";
            must$("openGame").style.display = "none";
        }
        showAlert(ui.st ? "状态刷新失败，当前显示的可能是旧状态：" + msg : msg, true);
        return "fail";
    } finally {
        if (ui.loadCtl === myCtl) ui.loadCtl = null;
        if (gen === ui.loadGen) rb.classList.remove("spin");
    }
}
// 成功回读用：被更新的 load 取代（stale）时循环重读拿到确定结果，
// 避免把 stale 当成功或失败误报；上限 5 次防刷新风暴下无限重读。
export async function loadConfirmed() {
    for (let i = 0; i < 5; i++) {
        const r = await load(true);
        if (r !== "stale") return r === "ok";
    }
    return false;
}
must$("refreshBtn").onclick = () =>
    guard($("refreshBtn"), async () => {
        const r = await load();
        if (r === "stale") return; // 更新的刷新会自己报告，这里不抢报
        toast(
            r === "ok" ? "状态已刷新" : ui.st ? "刷新失败，显示的可能是旧状态" : "加载失败，请重试",
        );
    });

export const _renderCache: Record<string, string> = {};

export function setHtmlIfChanged(id: string, html: string) {
    if (_renderCache[id] === html) return false;
    _renderCache[id] = html;
    must$(id).innerHTML = html;
    return true;
}

export function render() {
    if (!ui.st) return;
    must$("metaLine").textContent = "Anywhere" + (ui.st!.version ? " · v" + ui.st!.version : "");
    const poMeta = ui.st!.paramOverride
        ? ui.st!.modes.find((x) => x.id === ui.st!.paramOverride)
        : null;
    const poBanner = ui.st!.paramOverride
        ? "当前「" +
          ui.st!.gameName +
          "」已由模块参数固定为「" +
          (poMeta ? poMeta.shortName : ui.st!.paramOverride) +
          "」；如需在面板切换，请在 Anywhere 模块详情中将对应参数改回「跟随面板」。"
        : "";
    const warnText = [ui.st!.stateError, ui.st!.backupWarning, ui.st!.pruneWarning]
        .filter(Boolean)
        .join("；");
    showAlert(warnText || poBanner, Boolean(warnText));
    // 游戏栏顺序：常用的排前面，其余保持原顺序
    const TOP = ["光·遇", "蛋仔派对", "第五人格"],
        rank = (g: PanelGame) => {
            const i = TOP.indexOf(g.name);
            return i < 0 ? TOP.length : i;
        };
    const gamesHtml = [...ui.st!.games]
        .sort((a, b) => rank(a) - rank(b))
        .map((g) => {
            const on = g.id === ui.game;
            return (
                '<button class="gchip' +
                (on ? " on" : "") +
                '" data-g="' +
                esc(g.id) +
                '"><b>' +
                esc(g.name) +
                "</b><small>" +
                (g.paramOverride ? "参数 · " : "") +
                esc(g.activeModeName || g.activeMode) +
                "</small></button>"
            );
        })
        .join("");
    if (setHtmlIfChanged("gamesBar", gamesHtml))
        document.querySelectorAll("[data-g]").forEach((node) => {
            const b = node as HTMLButtonElement;
            b.onclick = () =>
                guard(b, async () => {
                    if (b.dataset.g === ui.game) return;
                    const prevGame = ui.game,
                        newGame = b.dataset.g;
                    stopPoll();
                    closeSheet();
                    try {
                        // 切游戏走 /api/game 把选择持久化到本地存储，并回读确认；
                        // 刷新或重开面板（不带 ?game=）时按上次游戏恢复。
                        const r = validateStatus(
                            mustOk(
                                await api("game", {
                                    game: newGame,
                                }),
                            ),
                        );
                        if (r.gameId !== newGame || r.panelGame !== newGame)
                            throw new Error("切换游戏未确认生效，请刷新后重试");
                        ui.st = r;
                        ui.game = String(newGame || "");
                        ui.lastLoadError = "";
                        history.replaceState(null, "", "?game=" + encodeURIComponent(ui.game));
                        render();
                    } catch (e) {
                        ui.game = prevGame;
                        render();
                        showAlert("切换游戏失败，已保持原游戏：" + humanErr(e), true);
                        toast("切换游戏失败，已保持原游戏");
                    }
                });
        });
    const cur = ui.st!.modes.find((m) => m.active) || ui.st!.modes[0];
    const cm = metaOf(cur.id);
    must$("heroIco").style.background = cm.bg;
    must$("heroIco").textContent = cm.label;
    must$("heroGlow").style.background = cm.c;
    must$("heroGame").textContent =
        ui.st!.gameName + " · " + (ui.st!.paramOverride ? "模块参数已接管" : "当前模式");
    must$("heroMode").textContent = cur.name;
    const pill = must$("heroPill"),
        hSub = must$("heroSub");
    hSub.classList?.remove("acct");
    if (cur.auth === "none") {
        pill.className = "pill acc";
        pill.innerHTML = "<i></i>" + (cur.id === "ios" ? "原生直连" : "官服安卓");
        hSub.textContent = cur.id === "ios" ? "使用原本的 iOS 登录" : "登录时走安卓官服";
    } else if (cur.loggedIn) {
        pill.className = "pill ok";
        pill.innerHTML = "<i></i>已就绪";
        const ac = cur.accounts && cur.accounts.find((a) => a.id === cur.activeAccountId);
        const uid = ac && ac.uid ? "\nUID " + ac.uid : "";
        hSub.textContent = (cur.nick || "已登录账号") + uid;
        hSub.classList?.add("acct");
    } else {
        pill.className = "pill warn";
        pill.innerHTML = "<i></i>待登录";
        hSub.textContent = "当前渠道尚未登录，请先完成授权";
    }
    const og = must$<HTMLAnchorElement>("openGame"),
        href = safeGameHref(ui.st!.appScheme);
    if (href) {
        og.href = href;
        og.style.display = "inline-flex";
    } else og.style.display = "none";
    const hm = must$("heroManage"),
        hv = must$("heroVerify");
    if (cur.auth !== "none") {
        hm.style.display = "inline-flex";
        hm.onclick = () => openSheet(cur.id);
        hm.textContent = cur.loggedIn ? "管理账号" : "去登录";
        hv.style.display = cur.loggedIn ? "inline-flex" : "none";
        hv.onclick = () =>
            guard(hv, async () => {
                hv.textContent = "检查中…";
                try {
                    const r = mustOk(
                        await api(
                            "verify",
                            {
                                ch: cur.id,
                            },
                            28000,
                        ),
                    );
                    if (!["valid", "expired", "network_error"].includes(String(r.status)))
                        throw new Error("服务返回未知校验状态，请重试");
                    const msg =
                        isStr(r.message) && r.message
                            ? r.message
                            : r.status === "valid"
                              ? "登录有效"
                              : "请重新登录";
                    const ok = await loadConfirmed();
                    if (!ok) {
                        toast(msg + "（状态刷新失败，显示的可能是旧状态）");
                        return;
                    }
                    const nm = ui.st!.modes.find((x) => x.id === cur.id);
                    if (r.status === "valid" && (!nm || !nm.loggedIn)) {
                        toast("校验结果与当前状态不一致，请刷新后查看");
                        return;
                    }
                    toast(msg);
                } finally {
                    if (hv.isConnected) hv.textContent = "检查登录状态";
                }
            });
    } else {
        hm.style.display = "none";
        hv.style.display = "none";
    }

    const officialHtml = ui
        .st!.modes.filter((m) => m.auth === "none")
        .map((m) => {
            const mt = metaOf(m.id);
            return (
                '<button class="off-card' +
                (m.active ? " on" : "") +
                '" data-mode="' +
                esc(m.id) +
                '" style="--ch:' +
                esc(metaOf(m.id).c) +
                '">' +
                '<div class="off-row"><div class="badge" style="background:' +
                mt.bg +
                '">' +
                esc(mt.label) +
                '</div><div class="chk">' +
                CHECK_SVG +
                "</div></div>" +
                "<b>" +
                esc(m.shortName) +
                "</b><small>" +
                esc(m.id === "ios" ? "保持默认 iOS" : "切换官服安卓") +
                "</small></button>"
            );
        })
        .join("");
    if (setHtmlIfChanged("officialGrid", officialHtml))
        document.querySelectorAll("[data-mode]").forEach((node) => {
            const b = node as HTMLButtonElement;
            b.onclick = () => setMode(b.dataset.mode, b);
        });

    const chs = ui.st!.modes.filter((m) => m.auth !== "none");
    const liCnt = chs.filter((m) => m.loggedIn).length;
    must$("chCount").textContent = liCnt ? "已登录 " + liCnt + " 个，点卡片切换" : "点卡片登录";
    const channelHtml = chs
        .map((m) => {
            const mt = metaOf(m.id),
                cnt = m.accounts ? m.accounts.length : 0;
            const tag = m.active
                ? "使用中"
                : m.loggedIn
                  ? cnt > 1
                      ? cnt + " 账号"
                      : "已登录"
                  : mt.kind;
            const sub = m.loggedIn ? m.nick || "已保存登录" : "点击登录";
            const quick = m.loggedIn && !m.active;
            return (
                '<div class="ch-cell' +
                (quick ? " quick" : "") +
                '"><button class="ch-card' +
                (m.active ? " on" : "") +
                (m.loggedIn ? " li" : "") +
                '" data-ch="' +
                esc(m.id) +
                '" style="--ch:' +
                esc(metaOf(m.id).c) +
                '">' +
                '<div class="ch-top"><div class="badge" style="background:' +
                mt.bg +
                '">' +
                esc(mt.label) +
                '</div><span class="ch-tag">' +
                esc(tag) +
                "</span></div>" +
                '<div class="ch-name">' +
                esc(m.shortName) +
                "</div>" +
                '<div class="ch-sub">' +
                esc(sub) +
                "</div></button>" +
                (quick
                    ? '<button class="ch-more" data-manage="' +
                      esc(m.id) +
                      '" aria-label="管理' +
                      esc(m.shortName) +
                      '账号">管理</button>'
                    : "") +
                "</div>"
            );
        })
        .join("");
    if (setHtmlIfChanged("channelGrid", channelHtml)) {
        document.querySelectorAll("[data-ch]").forEach((node) => {
            const b = node as HTMLButtonElement;
            b.onclick = () => {
                const m = ui.st!.modes.find((x) => x.id === b.dataset.ch);
                if (m && m.loggedIn && !m.active) setMode(m.id, b);
                else openSheet(b.dataset.ch);
            };
        });
        document.querySelectorAll("[data-manage]").forEach((node) => {
            const b = node as HTMLButtonElement;
            b.onclick = () => openSheet(b.dataset.manage);
        });
    }

    const sw = must$("rememberSw");
    sw.className = "sw" + (ui.st!.qrRemember ? " on" : "");
    sw.setAttribute("aria-checked", ui.st!.qrRemember ? "true" : "false");
}
export async function setMode(id: unknown, btn: unknown) {
    let ok = false;
    await guard(btn as HTMLElement | null, async () => {
        const reqGame = ui.game;
        mustOk(
            await api("mode", {
                id,
            }),
        );
        if (!(await loadConfirmed()) || ui.st!.gameId !== reqGame) {
            toast("切换已保存，但状态刷新失败，请手动刷新确认");
            return;
        }
        const conf = modeConfirmState(ui.st, id);
        if (conf === "unconfirmed") {
            toast("切换未确认生效，请刷新后重试");
            return;
        }
        const nm = (ui.st!.modes.find((x) => x.id === id) || {}).shortName || id;
        toast(
            conf === "param-override"
                ? "已保存面板偏好（当前由模块参数接管）"
                : "已切换到 " + nm + "。游戏若在后台，请划掉重开",
        );
        ok = true;
    });
    return ok;
}
must$("resetBtn").onclick = (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    if (!ui.resetArm) {
        ui.resetArm = true;
        btn.classList.add("arm");
        btn.textContent = "确认清除";
        const n = (ui.st?.modes || []).reduce((t, m) => t + (m.accounts?.length || 0), 0);
        toast(
            (n ? "当前游戏有 " + n + " 个账号。" : "") +
                "将清除所有游戏的账号，无法恢复，建议先导出备份。再点一次确认",
        );
        if (ui.resetTm) if (ui.resetTm) clearTimeout(ui.resetTm);
        ui.resetTm = setTimeout(() => {
            ui.resetArm = false;
            btn.classList.remove("arm");
            btn.textContent = "清除";
        }, 5000);
        return;
    }
    if (ui.resetTm) clearTimeout(ui.resetTm);
    ui.resetArm = false;
    btn.classList.remove("arm");
    btn.textContent = "清除";
    guard(btn, async () => {
        mustOk(
            await api("state/reset", {
                confirm: "1",
            }),
        );
        try {
            localStorage.removeItem(SMS_CD_STORE);
        } catch (_) {}
        smsCooldowns.clear();
        qrCache.clear();
        qrGenAt.clear();
        toast("已清除全部登录数据，正在重新加载");
        // 面板凭证也已清除，整页重载拿新凭证并回到默认游戏
        setTimeout(() => location.replace(location.pathname), 600);
    });
}; // 备份框代次：关闭/重开即换代，在途异步凭此识别，不得写新框/关新框/误报
