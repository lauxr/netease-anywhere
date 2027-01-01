import { page } from "@vitest/browser/context";
import { expect, test } from "vitest";
import panelJs from "../../dist/panel.js?raw";
import panelHtml from "../../src/panel/index.html?raw";
import panelCss from "../../src/panel/styles.css?raw";

function mode(id: unknown, auth = "x", extra = {}) {
    return {
        id,
        name: id,
        shortName: id,
        auth,
        active: false,
        loggedIn: false,
        accounts: [],
        nick: "",
        ...extra,
    };
}

const STATE = {
    ok: true,
    version: "t",
    gameId: "a",
    panelGame: "a",
    gameName: "光·遇",
    appScheme: "",
    qrRemember: true,
    activeMode: "ios",
    panelMode: "ios",
    games: [
        { id: "c", name: "第五人格", activeModeName: "x" },
        { id: "b", name: "蛋仔派对", activeModeName: "x" },
        { id: "a", name: "光·遇", activeModeName: "x" },
    ],
    modes: [
        mode("ios", "none", { active: true, name: "官服 iOS", shortName: "iOS" }),
        mode("official", "none", { name: "官服安卓", shortName: "官服" }),
        mode("huawei", "qr", {
            name: "华为",
            shortName: "华为",
            loggedIn: true,
            accounts: [{ id: "1", uid: "1" }],
        }),
        mode("oppo", "redirect", { name: "OPPO", shortName: "OPPO" }),
    ],
};

function mountPanel() {
    const parsed = new DOMParser().parseFromString(
        panelHtml
            .replace("/*__PANEL_STYLES_PLACEHOLDER__*/\n", panelCss)
            .replace("/*__PANEL_SCRIPT_PLACEHOLDER__*/\n", "")
            .replace("__PANEL_TOKEN_JSON__", '"t"'),
        "text/html",
    );
    document.head.innerHTML = parsed.head.innerHTML.replace(
        /<meta[^>]*Content-Security-Policy[^>]*>/i,
        "",
    );
    document.body.innerHTML = parsed.body.innerHTML;
}

test("panel interactions", async () => {
    const errors: string[] = [];
    const calls: [string, BodyInit | null | undefined][] = [];
    window.addEventListener("error", (event) => errors.push(String(event.error || event.message)));
    window.fetch = async (url, opt = {}) => {
        const href = String(url);
        calls.push([href, opt.body]);
        const payload = href.includes("/api/status") ? STATE : { ...STATE, ok: true };
        return new Response(JSON.stringify(payload), {
            status: 200,
            headers: { "Content-Type": "application/json" },
        });
    };
    mountPanel();
    const script = document.createElement("script");
    script.textContent = panelJs.replaceAll("__PANEL_TOKEN_JSON__", '"t"');
    document.body.appendChild(script);

    await expect.element(page.getByText("光·遇", { exact: true })).toBeVisible();
    const names = [...document.querySelectorAll("#gamesBar > *")].map(
        (el) => (el as HTMLElement).innerText || "",
    );
    expect(names.map((n) => n.split(/\s+/)[0])).toEqual(["光·遇", "蛋仔派对", "第五人格"]);

    calls.length = 0;
    document
        .querySelector("[data-ch=huawei]")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect
        .poll(() => calls.some(([url, data]) => (url + String(data)).includes("huawei")))
        .toBeTruthy();
    expect(document.querySelector("#mask")?.className || "").not.toMatch(/show/);

    document
        .querySelector("[data-manage=huawei]")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect.poll(() => document.querySelector("#mask")?.className || "").toMatch(/show/);
    history.back();
    await expect.poll(() => document.querySelector("#mask")?.className || "").not.toMatch(/show/);

    document.querySelector("#themeBtn")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(localStorage.getItem("panelTheme")).toBe("light");

    document
        .querySelector("#backupExportBtn")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const pw1 = document.querySelector("#bkPw1") as HTMLInputElement;
    const pw2 = document.querySelector("#bkPw2") as HTMLInputElement;
    pw1.value = "abc";
    pw1.dispatchEvent(new Event("input", { bubbles: true }));
    await expect.poll(() => document.querySelector("#bkHint")?.textContent || "").toContain("8");
    pw1.value = "abcdefgh";
    pw2.value = "abc";
    pw1.dispatchEvent(new Event("input", { bubbles: true }));
    pw2.dispatchEvent(new Event("input", { bubbles: true }));
    await expect
        .poll(() => document.querySelector("#bkHint")?.textContent || "")
        .toContain("不一致");
    document.querySelector(".pw-eye")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(pw1.getAttribute("type")).toBe("text");
    document
        .querySelector("#backupExportBtn")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector("#backupBox")?.innerHTML || "").toBe("");
    document
        .querySelector("#backupImportBtn")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect((document.querySelector("#bkDoImport") as HTMLButtonElement | null)?.disabled).toBe(
        true,
    );

    calls.length = 0;
    document.querySelector("#resetBtn")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect
        .poll(() => document.querySelector("#toast")?.textContent || "")
        .toContain("1 个账号");
    expect(calls).toEqual([]);
    expect(errors).toEqual([]);
});
