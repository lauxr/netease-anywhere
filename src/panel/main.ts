import { $ } from "./components/query";
import "./api/client";
import "./components/dom";
import "./components/urls";
import "./components/sheet";
import "./components/theme";
import "./views/status";
import "./components/backup";
import "./views/login";
import { syncBackupForm } from "./components/backup";
import { MSG_CHANNEL, toast } from "./components/dom";
import { ui } from "./state/store";
import { load, loginConfirmState } from "./views/status";

(async () => {
    const sp = new URLSearchParams(location.search),
        m = sp.get("msg");
    const msgCh =
        m && Object.hasOwn(MSG_CHANNEL, m) ? MSG_CHANNEL[m as keyof typeof MSG_CHANNEL] : "";
    if (m) {
        sp.delete("msg");
        const qs = sp.toString();
        history.replaceState(null, "", location.pathname + (qs ? "?" + qs : ""));
    }
    let lr = await load();
    if (lr === "stale") lr = await load(); // 被更新的刷新取代时重新读一次，不拿旧状态报成功
    if (lr !== "ok" && ui.game && ui.lastLoadError === "未知的游戏配置") {
        ui.game = "";
        history.replaceState(null, "", location.pathname);
        lr = await load();
        if (lr === "stale") lr = await load();
    }
    if (!msgCh) return;
    // 仅凭 URL 参数不报成功：须本次新鲜回读确认已登录且为当前模式（或参数接管）
    if (lr !== "ok" || !ui.st) {
        toast("未能确认登录结果，请刷新后查看渠道状态");
        return;
    }
    const mode = ui.st.modes.find((x) => x.id === msgCh);
    const conf = loginConfirmState(ui.st, msgCh);
    if (conf === "active") toast(mode!.shortName + " 登录成功，已自动切换");
    else if (conf === "param-override")
        toast(mode!.shortName + " 登录成功（当前由模块参数接管，未自动切换）");
    else toast("未能确认登录成功，请查看当前渠道状态");
})();
$("backupBox")?.addEventListener?.("input", syncBackupForm);
$("backupBox")?.addEventListener?.("change", (e) => {
    syncBackupForm();
});
