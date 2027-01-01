import { api, guard, mustOk } from "../api/client";
import { ui } from "../state/store";
import { isStr, loadConfirmed } from "../views/status";
import { esc, qrCache, qrGenAt, toast } from "./dom";
import { $, must$ } from "./query";

export function closeBackupBox() {
    ui.backupGen++;
    const box = must$("backupBox");
    box.className = "bk-box";
    box.innerHTML = "";
    markBackup("");
}

export function markBackup(mode: unknown) {
    ui.bkMode = String(mode || "");
    $("backupExportBtn")?.classList?.toggle("sel", mode === "exp");
    $("backupImportBtn")?.classList?.toggle("sel", mode === "imp");
}
// 备份框：再点收起、滚到可见、显示口令、即时提示、条件齐全才能导入
export const EYE =
    '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>';

export function addEye(id: string) {
    const input = $(id) as HTMLInputElement | null;
    if (!input?.parentNode?.insertBefore) return;
    const wrap = document.createElement("div"),
        eye = document.createElement("button");
    wrap.className = "pw-wrap";
    eye.type = "button";
    eye.className = "pw-eye";
    const paint = () => {
        const shown = input.type === "text";
        eye.innerHTML =
            '<svg viewBox="0 0 24 24">' + EYE + (shown ? "" : '<path d="M4 4l16 16"/>') + "</svg>";
        eye.setAttribute("aria-label", shown ? "隐藏口令" : "显示口令");
    };
    eye.onclick = () => {
        input.type = input.type === "text" ? "password" : "text";
        paint();
    };
    input.parentNode.insertBefore(wrap, input);
    wrap.append(input, eye);
    paint();
}

export function syncBackupForm() {
    const a = $<HTMLInputElement>("bkPw1"),
        b = $<HTMLInputElement>("bkPw2"),
        hint = $("bkHint");
    if (ui.bkMode === "exp" && a && b && hint)
        hint.textContent =
            a.value && a.value.length < 8
                ? "口令至少 8 位"
                : b.value && a.value !== b.value
                  ? "两次口令不一致"
                  : "";
    const go = $<HTMLButtonElement>("bkDoImport");
    if (ui.bkMode === "imp" && go)
        go.disabled = !(
            $<HTMLInputElement>("bkFile")?.files?.length && $<HTMLInputElement>("bkInPw")?.value
        );
}

export function openedBackup(mode: unknown) {
    markBackup(mode);
    $(mode === "exp" ? "bkPw2" : "bkInPw")?.insertAdjacentHTML?.(
        "afterend",
        '<p class="bk-hint" id="bkHint"></p>',
    );
    (mode === "exp" ? ["bkPw1", "bkPw2"] : ["bkInPw"]).forEach(addEye);
    syncBackupForm();
    $("backupBox")?.scrollIntoView?.({
        block: "nearest",
        behavior: "smooth",
    });
}

export function backupNoteHtml() {
    return '<p class="bk-note">备份文件包含全部账号（已用口令加密），口令忘记无法恢复，不要与口令一起分享。</p>';
}
// 与服务端 importBackup 的 BACKUP_MAX_TEXT_CHARS 对齐：备份 JSON 为纯
// ASCII，文件字节数即文本长度，超限文件读进来也导入不了，选文件时就拦。
export const BACKUP_FILE_MAX_BYTES = 1100000;

export function backupFileSizeOk(size: number) {
    return Number.isFinite(size) && size > 0 && size <= BACKUP_FILE_MAX_BYTES;
}

export function backupFileName(ts: unknown) {
    const d = new Date(Number.isFinite(Number(ts)) ? Number(ts) : Date.now());
    const pad = (n: unknown) => String(n).padStart(2, "0");
    return (
        "netease-backup-" +
        d.getFullYear() +
        pad(d.getMonth() + 1) +
        pad(d.getDate()) +
        "-" +
        pad(d.getHours()) +
        pad(d.getMinutes()) +
        pad(d.getSeconds()) +
        ".json"
    );
}

export function downloadBackupFile(text: string, filename: string) {
    const blob = new Blob([text], {
        type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000); // 立即 revoke 可能取消 iOS 下载
}
export async function readBackupFile(file: File | null) {
    if (!file) throw new Error("请先选择备份文件");
    if (!backupFileSizeOk(file.size))
        throw new Error(
            file.size > BACKUP_FILE_MAX_BYTES
                ? "备份文件过大（超过约 1 MB），无法导入"
                : "备份文件为空，请重新选择",
        );
    let text;
    if (typeof file.text === "function") text = await file.text();
    else
        text = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result || ""));
            fr.onerror = () => reject(new Error("读取备份文件失败，请重新选择"));
            fr.readAsText(file!);
        });
    text = String(text || "").trim();
    if (!text) throw new Error("备份文件为空，请重新选择");
    if (text.length > BACKUP_FILE_MAX_BYTES)
        throw new Error("备份文件过大（超过约 1 MB），无法导入");
    return text;
}
must$("backupExportBtn").onclick = () => {
    if (ui.bkMode === "exp") {
        closeBackupBox();
        return;
    } // 再点一次收起
    const myGen = ++ui.backupGen;
    const box = must$("backupBox");
    box.className = "bk-box show";
    box.innerHTML =
        '<input class="inp" id="bkPw1" type="password" autocomplete="new-password" placeholder="设置备份口令（至少 8 位）" aria-label="备份口令">' +
        '<input class="inp" id="bkPw2" type="password" autocomplete="new-password" placeholder="再输入一次口令" aria-label="确认备份口令">' +
        '<button class="btn pri" id="bkDoExport">生成并下载备份文件</button>' +
        backupNoteHtml() +
        '<div id="bkOut"></div>' +
        '<button class="btn ghost" id="bkClose">关闭并清除输入</button>';
    must$("bkClose").onclick = closeBackupBox;
    openedBackup("exp");
    must$("bkPw1").focus();
    must$("bkDoExport").onclick = (e) =>
        guard(e.currentTarget as HTMLElement, async () => {
            const btn = e.currentTarget as HTMLButtonElement;
            const pw = must$<HTMLInputElement>("bkPw1").value,
                pw2 = must$<HTMLInputElement>("bkPw2").value;
            if (pw.length < 8) throw new Error("备份口令至少 8 位");
            if (pw !== pw2) throw new Error("两次口令不一致，请重新输入");
            btn.textContent = "正在生成备份…";
            toast("正在生成备份，请稍候");
            let r;
            try {
                r = mustOk(
                    await api(
                        "backup/export",
                        {
                            password: pw,
                        },
                        28000,
                    ),
                );
            } catch (err) {
                if (myGen !== ui.backupGen) return;
                throw err;
            } finally {
                // 已关闭/重开：静默，不误报
                if (myGen === ui.backupGen && btn.isConnected)
                    btn.textContent = "生成并下载备份文件";
            }
            if (myGen !== ui.backupGen) return; // 框已关闭/重开：不下载、不清新框输入、不往新框写结果
            if (!isStr(r.backup) || !r.backup) throw new Error("服务未返回备份内容，请重试");
            const cnt = Number.isFinite(Number(r.accountCount)) ? Number(r.accountCount) : 0;
            const filename = backupFileName(r.exportedAt);
            try {
                downloadBackupFile(r.backup, filename);
            } catch (_) {
                throw new Error("备份已生成但下载失败，请重试");
            }
            must$<HTMLInputElement>("bkPw1").value = "";
            must$<HTMLInputElement>("bkPw2").value = "";
            must$("bkOut").innerHTML =
                '<p class="bk-note">已生成备份文件 ' +
                esc(filename) +
                "（包含 " +
                cnt +
                " 个账号）并开始下载。" +
                (isStr(r.warning) && r.warning ? esc(r.warning) + " " : "") +
                "请确认文件已存到「文件」App 或其他安全位置，再删模块/换机；导入时选择该文件并输入口令即可。</p>" +
                '<button class="btn soft" id="bkDownloadAgain">分享或存到「文件」</button>';
            must$("bkDownloadAgain").onclick = () => {
                const fallback = () => {
                    try {
                        downloadBackupFile(String(r.backup), filename);
                        toast("已再次下载备份文件");
                    } catch (_) {
                        toast("下载失败，请重新生成备份");
                    }
                };
                let file: File | null = null;
                try {
                    file = new File([String(r.backup)], filename, {
                        type: "application/json",
                    });
                } catch (_) {}
                if (
                    file &&
                    globalThis.navigator?.canShare?.({
                        files: [file],
                    })
                )
                    navigator
                        .share({
                            files: [file],
                        })
                        .catch((err) => {
                            if (err?.name !== "AbortError") fallback();
                        });
                else fallback();
            };
            toast("备份文件已生成并开始下载");
        });
};
must$("backupImportBtn").onclick = () => {
    if (ui.bkMode === "imp") {
        closeBackupBox();
        return;
    } // 再点一次收起
    const myGen = ++ui.backupGen;
    const box = must$("backupBox");
    box.className = "bk-box show";
    box.innerHTML =
        '<button class="btn soft" id="bkPick">选择备份文件（.json）</button>' +
        '<input type="file" id="bkFile" accept=".json,application/json" hidden aria-label="备份文件">' +
        '<p class="bk-note" id="bkFileName">未选择文件</p>' +
        '<input class="inp" id="bkInPw" type="password" autocomplete="current-password" placeholder="备份口令" aria-label="备份口令">' +
        '<button class="btn pri" id="bkDoImport">导入并覆盖现有数据</button>' +
        backupNoteHtml() +
        '<p class="bk-note">导入会覆盖当前全部登录数据，无法撤销。只导入你自己导出的备份文件。</p>' +
        '<button class="btn ghost" id="bkClose">关闭并清除输入</button>';
    must$("bkClose").onclick = closeBackupBox;
    openedBackup("imp");
    let selectedFile: File | null = null,
        importArm = false,
        importTm: ReturnType<typeof setTimeout> | null = null;
    const resetArm = () => {
        if (importTm) clearTimeout(importTm);
        importArm = false;
        if (myGen !== ui.backupGen) return; // 旧框的确认计时器不得改新框按钮文案
        const b = $("bkDoImport");
        if (b) b.textContent = "导入并覆盖现有数据";
    };
    must$("bkPick").onclick = () => must$("bkFile").click();
    must$("bkFile").onchange = (e) => {
        if (myGen !== ui.backupGen) return;
        selectedFile =
            ((e.target as HTMLInputElement).files && (e.target as HTMLInputElement).files![0]) ||
            null;
        resetArm(); // 换了文件，之前的覆盖确认作废
        const nameEl = must$("bkFileName");
        if (!selectedFile) {
            nameEl.textContent = "未选择文件";
            return;
        }
        if (!backupFileSizeOk(selectedFile!.size)) {
            const msg =
                selectedFile!.size > BACKUP_FILE_MAX_BYTES
                    ? "备份文件过大（超过约 1 MB），无法导入"
                    : "备份文件为空，请重新选择";
            nameEl.textContent = selectedFile!.name + "（无法导入）";
            toast(msg);
            selectedFile = null;
            (e.target as HTMLInputElement).value = "";
            return;
        }
        nameEl.textContent = "已选择：" + selectedFile!.name;
    };
    must$("bkDoImport").onclick = (e) => {
        if (myGen !== ui.backupGen) return;
        const btn = e.currentTarget as HTMLButtonElement;
        if (!importArm) {
            if (!selectedFile) {
                toast("请先选择备份文件");
                return;
            }
            if (!backupFileSizeOk(selectedFile!.size)) {
                toast("备份文件过大（超过约 1 MB），无法导入");
                return;
            }
            if (!must$<HTMLInputElement>("bkInPw").value) {
                toast("请输入备份口令");
                return;
            }
            importArm = true;
            btn.textContent = "确认覆盖并导入";
            toast("将覆盖当前全部登录数据，再点一次确认");
            if (importTm) clearTimeout(importTm);
            importTm = setTimeout(resetArm, 5000);
            return;
        }
        resetArm();
        guard(btn, async () => {
            const pw = must$<HTMLInputElement>("bkInPw").value;
            if (!pw) throw new Error("请输入备份口令");
            let backup;
            try {
                backup = await readBackupFile(selectedFile);
            } catch (err) {
                // 读取前再预检大小
                if (myGen !== ui.backupGen) return;
                throw err;
            }
            if (myGen !== ui.backupGen) return; // 发送导入前框已关闭/重开：视为取消，不覆盖数据
            btn.textContent = "正在导入备份…";
            toast("正在导入备份，请稍候");
            let r;
            try {
                r = mustOk(
                    await api(
                        "backup/import",
                        {
                            backup,
                            password: pw,
                            confirm: "1",
                        },
                        28000,
                    ),
                );
            } finally {
                if (myGen === ui.backupGen && btn.isConnected)
                    btn.textContent = "导入并覆盖现有数据";
            }
            const cnt = Number.isFinite(Number(r.accountCount)) ? Number(r.accountCount) : 0;
            const importWarning =
                isStr(r.backupWarning) && r.backupWarning
                    ? r.backupWarning
                    : isStr(r.warning)
                      ? r.warning
                      : "";
            // 导入已落盘：即使框已关闭/重开也要刷新状态并如实提示，
            // 但绝不关掉重开的新框。
            if (myGen === ui.backupGen) closeBackupBox();
            qrCache.clear();
            qrGenAt.clear();
            const ok = await loadConfirmed();
            if (!ok) {
                toast(
                    "已导入 " +
                        cnt +
                        " 个账号，但状态刷新失败，请手动刷新确认" +
                        (importWarning ? "；" + importWarning : ""),
                );
                return;
            }
            toast("已导入备份（" + cnt + " 个账号）" + (importWarning ? "；" + importWarning : ""));
        });
    };
};
must$("rememberSw").onclick = (e) =>
    guard(e.currentTarget as HTMLElement, async () => {
        if (!ui.st) return;
        const want = !ui.st.qrRemember;
        const r = mustOk(
            await api("qr_remember", {
                on: want ? "1" : "0",
            }),
        );
        if (r.qrRemember !== want) throw new Error("设置未确认生效，请刷新后重试");
        if (!(await loadConfirmed()) || ui.st.qrRemember !== want)
            throw new Error("设置已保存，但状态回读未确认，请手动刷新确认");
        toast(ui.st.qrRemember ? "已开启记住扫码账号" : "已关闭记住扫码账号");
    });
