import { asJson, type ChannelCtx, type JsonView } from "../types";
import {
    asUcSubAccountList,
    emptyUcSubAccountList,
    type UcSubAccount,
    type UcSubAccountList,
    ucSubAccountList,
} from "./sub-accounts";
// Channel section installed onto the shared factory context.
export function installUcLogin(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        PANEL_BASE,
        UC_RECHECK_CB_RE,
        aes128CbcDecrypt,
        aes128CbcEncrypt,
        base64DecodeBytes,
        base64EncodeBytes,
        bytesToUtf8,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        htmlReply,
        isHttpsUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        loadState,
        localRateLimit,
        log,
        markPrepareTransient,
        md5Hex,
        notify,
        parseDerRsaSpki,
        parseQuery,
        randomBytes,
        randomHex,
        randomUuid,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaPkcs1v15Encrypt,
        saveChannelCred,
        saveState,
        sha256Hex,
        utf8ToBytes,
    } = ctx;
    const {
        ucBuildRecheckReply,
        ucCallApi,
        ucCallWithSiReinit,
        ucForceReinitSi,
        ucInitConfig,
        ucIsRecheckCode,
        ucMergeSubAccounts,
        ucSmsNeedsReinit,
    } = ctx;
    async function ucSendSms(
        state: unknown,
        gameId: string,
        mobile: string,
        countryCode: unknown,
        authCode: unknown,
    ) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "uc_platform");
        if (!cfg) return { ok: false, error: "当前游戏未配置九游渠道" };
        const m = String(mobile || "").trim();
        const cc = String(countryCode || "86").trim() || "86";
        const ac = String(authCode || "")
            .trim()
            .slice(0, 4096);
        if (!m) return { ok: false, error: "请输入手机号" };
        if (
            !ac &&
            !localRateLimit("uc_sms:" + gid + ":" + sha256Hex(m).slice(0, 16), 5, 3600000, 60000)
        ) {
            return { ok: false, error: "短信发送太频繁，请稍后再试" };
        }
        const dev = await ucInitConfig(state, gid, false);
        const reqData: Record<string, unknown> = { mobile: m, countryCode: cc };
        if (ac) reqData.authCode = ac;
        const res = await ucCallApi(cfg, dev, "unifiedAccount.sendSmsCode", reqData);
        const st = (res && res.state) || {};
        const sc1 = Number(asJson(st).code);
        if (sc1 === 1) return { ok: true };
        if (ucIsRecheckCode(sc1))
            return ucBuildRecheckReply(state, gid, "send_sms", sc1, res, asJson(st).msg);
        // 仅 SI/密钥明确失效才 re-init 一次重试；其余错误原样返回
        if (sc1 !== 1 && dev.si && !ac && ucSmsNeedsReinit(st)) {
            await ucForceReinitSi(state, gid, dev);
            const retry = await ucCallApi(cfg, dev, "unifiedAccount.sendSmsCode", reqData);
            const st2 = (retry && retry.state) || {};
            const sc2 = Number(asJson(st2).code);
            if (sc2 === 1) return { ok: true };
            if (ucIsRecheckCode(sc2))
                return ucBuildRecheckReply(state, gid, "send_sms", sc2, retry, asJson(st2).msg);
            return {
                ok: false,
                error: String(asJson(st2).msg || "发送失败 code=" + asJson(st2).code),
            };
        }
        return { ok: false, error: String(asJson(st).msg || "发送失败 code=" + asJson(st).code) };
    }

    function ucFormatAidLabel(a: unknown, idx: unknown) {
        if (!isPlainObject(a)) return "小号 " + ((Number(idx) || 0) + 1);
        const rem = String(a.accountRemark || "").trim();
        const desc = String(a.description || "").trim();
        const sub = String(a.subDescription || "").trim();
        const alias = String(a.accountAlias || "").trim();
        let rolePart = "";
        if (typeof a.accountRoleInfo === "string" && a.accountRoleInfo.trim().charAt(0) === "{") {
            try {
                const ri = jsonObj(a.accountRoleInfo);
                const rParts = [
                    ri.zoneName,
                    ri.roleName,
                    ri.roleLevel ? "Lv." + ri.roleLevel : "",
                ].filter(Boolean);
                if (rParts.length) rolePart = rParts.join(" ");
            } catch (_) {}
        }
        const parts: string[] = [];
        for (const p of [rem, desc, sub, rolePart, alias]) {
            if (p && parts.indexOf(p) === -1) parts.push(p);
        }
        if (parts.length === 0) return String(a.accountId || "小号 " + ((Number(idx) || 0) + 1));
        return parts.slice(0, 2).join(" · ");
    }

    function ucNormalizeAidList(rawList: unknown) {
        const out: UcSubAccount[] = [];
        const seen: Record<string, number> = {};
        const list = Array.isArray(rawList) ? rawList : [];
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            const id = String((a && a.accountId) || "").trim();
            if (!id || seen[id]) continue;
            seen[id] = 1;
            out.push({
                subOpenId: id,
                nickName: ucFormatAidLabel(a, out.length),
            });
        }
        return out;
    }

    async function ucFetchAllSubAccounts(
        cfg: unknown,
        dev: unknown,
        serviceTicket: unknown,
        initialList: unknown,
        initialTotal: unknown,
    ) {
        const st = String(serviceTicket || "").trim();
        // 分页预算：最多 20 页（含第一页，200 个小号）且总耗时
        // 15 秒封顶，避免逐页串行请求把登录拖到分钟级；超预算
        // 标记 truncated 明确提示，已选小号由调用方保留不丢。
        const UC_SUB_MAX_PAGES = 20;
        const UC_SUB_MAX_RAW = UC_SUB_MAX_PAGES * 10;
        const deadline = Date.now() + 15000;
        let budgetExceeded = false;
        let allRaw: unknown[] = Array.isArray(initialList) ? initialList.slice() : [];
        if (allRaw.length > UC_SUB_MAX_RAW) {
            allRaw = allRaw.slice(0, UC_SUB_MAX_RAW);
            budgetExceeded = true;
        }
        let total = Number(initialTotal || 0);
        if (!st) return ucSubAccountList(ucNormalizeAidList(allRaw));

        if (allRaw.length === 0) {
            try {
                const r1 = await ucCallApi(cfg, dev, "unifiedAccount.loginAccountSwitch", {
                    serviceTicket: st,
                });
                if (r1 && Number(asJson(r1.state || {}).code) === 1 && isPlainObject(r1.data)) {
                    if (Array.isArray(r1.data.accountList)) allRaw = r1.data.accountList.slice();
                    total = Number(r1.data.totalCount || allRaw.length);
                }
            } catch (_) {}
        }
        if (allRaw.length === 0) {
            try {
                const rp1 = await ucCallApi(cfg, dev, "unifiedAccount.pageQueryGameAccount", {
                    serviceTicket: st,
                    page: 1,
                    size: 10,
                });
                if (rp1 && Number(asJson(rp1.state || {}).code) === 1 && isPlainObject(rp1.data)) {
                    if (Array.isArray(rp1.data.accountList)) allRaw = rp1.data.accountList.slice();
                    total = Number(rp1.data.totalCount || allRaw.length);
                }
            } catch (_) {}
        }
        // 分页拉取受上方页数/时间预算约束；上游中途失败或超预算
        // 时标记 truncated，调用方明确提示且不丢已选小号。
        let fetchFailed = false;
        for (
            let page = 2;
            page <= UC_SUB_MAX_PAGES &&
            (total > allRaw.length || (total === 0 && allRaw.length >= (page - 1) * 10));
            page++
        ) {
            if (Date.now() >= deadline) {
                budgetExceeded = true;
                break;
            }
            try {
                const rp = await ucCallApi(cfg, dev, "unifiedAccount.pageQueryGameAccount", {
                    serviceTicket: st,
                    page,
                    size: 10,
                });
                if (!rp || Number(asJson(rp.state || {}).code) !== 1 || !isPlainObject(rp.data)) {
                    fetchFailed = true;
                    break;
                }
                const more = Array.isArray(rp.data.accountList) ? rp.data.accountList : [];
                if (rp.data.totalCount) total = Number(rp.data.totalCount);
                if (more.length === 0) break;
                // 上游不守 size 时也封顶原始条数，防单页巨量列表拖慢归一化
                if (allRaw.length + more.length > UC_SUB_MAX_RAW) {
                    allRaw = allRaw.concat(more.slice(0, UC_SUB_MAX_RAW - allRaw.length));
                    budgetExceeded = true;
                    break;
                }
                allRaw = allRaw.concat(more);
                if (more.length < 10) break;
            } catch (_) {
                fetchFailed = true;
                break;
            }
        }
        const items = ucNormalizeAidList(allRaw);
        const truncated =
            fetchFailed ||
            budgetExceeded ||
            (total === 0 && allRaw.length >= UC_SUB_MAX_RAW) ||
            (total > 0 && items.length < total);
        return ucSubAccountList(items, truncated, truncated ? total : 0);
    }

    async function ucLoginByServiceTicket(
        cfg: unknown,
        dev: unknown,
        serviceTicket: unknown,
        accountId: unknown,
        refreshToken: unknown,
    ) {
        const req: Record<string, unknown> = {
            clusterCode: "",
            serviceTicket: String(serviceTicket || ""),
            accountId: String(accountId || ""),
            silent: false,
        };
        if (refreshToken) req.refreshToken = String(refreshToken);
        return ucCallApi(cfg, dev, "unifiedAccount.loginByServiceTicket", req);
    }

    async function ucSwitchSubAccount(state: unknown, gameId: string, targetAid: unknown) {
        const gid = resolveGameId(gameId);
        const cfg = getChannelCfg(gid, "uc_platform");
        const gs = getGameState(state, gid);
        const c = getChannelCred(gs, "uc_platform");
        const sub = String(targetAid || "").trim();
        if (!cfg || !c || !sub) return { ok: false, error: "参数无效" };
        if (!c.serviceTicket)
            return {
                ok: false,
                error: "当前账号缺少 serviceTicket，请重新短信登录一次以启用切小号",
            };
        const dev = await ucInitConfig(state, gid, false);
        const res = await ucCallWithSiReinit(state, gid, dev, (d: unknown) =>
            ucLoginByServiceTicket(cfg, d, c.serviceTicket, sub, c.refreshToken || ""),
        );
        const st = (res && res.state) || {};
        const d = isPlainObject(res && res.data) ? res.data : {};
        if (Number(asJson(st).code) !== 1 || !asJson(d).sid) {
            return {
                ok: false,
                error: String(asJson(st).msg || "切小号失败 code=" + asJson(st).code),
            };
        }
        const now = Math.floor(Date.now() / 1000);
        const aid = String(asJson(d).accountId || asJson(d).ucid || sub).trim();
        if (aid !== sub) {
            // L3：返回小号与所选不一致不静默串号、不覆盖当前选择
            return { ok: false, error: "九游切小号返回账号不一致，请重试" };
        }
        const found = ((c.subAccounts || []) as JsonView[]).find(
            (s) => s.subOpenId === aid || s.subOpenId === sub,
        );
        const baseNick = String(c.mobile || asJson(d).mobile || c.passportKey || "").trim();
        const subLabel = found
            ? found.nickName
            : isPlainObject(asJson(d).accountInfo)
              ? ucFormatAidLabel(asJson(d).accountInfo, 0)
              : aid;
        const cred = Object.assign({}, c, {
            sid: String(asJson(d).sid),
            accountId: aid,
            refreshToken: String(asJson(d).refreshToken || c.refreshToken || ""),
            serviceTicket: String(asJson(d).serviceTicket || c.serviceTicket || ""),
            sidExpireTime: now + Number(asJson(d).timeout || 86400),
            nick: baseNick && baseNick !== subLabel ? baseNick + "-" + subLabel : subLabel,
            updatedAt: Date.now(),
        });
        saveChannelCred(gs, "uc_platform", cred);
        if (!saveState(state)) return { ok: false, error: "九游小号保存失败，请重试" };
        return { ok: true, nick: cred.nick };
    }

    async function ucLoginBySms(
        state: unknown,
        gameId: string,
        mobile: string,
        smsCode: unknown,
        countryCode: unknown,
        authCode: unknown,
    ) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "uc_platform");
        if (!cfg) return { ok: false, error: "当前游戏未配置九游渠道" };
        const m = String(mobile || "").trim();
        const code = String(smsCode || "").trim();
        const cc = String(countryCode || "86").trim() || "86";
        const ac = String(authCode || "")
            .trim()
            .slice(0, 4096);
        if (!m || !code) return { ok: false, error: "请输入手机号和验证码" };
        if (
            !ac &&
            !localRateLimit("uc_login:" + gid + ":" + sha256Hex(m).slice(0, 16), 10, 600000, 0)
        ) {
            return { ok: false, error: "登录尝试太频繁，请稍后再试" };
        }
        const dev = await ucInitConfig(state, gid, false);
        const gs = getGameState(state, gid);
        const loginReqData: Record<string, unknown> = {
            mobile: m,
            countryCode: cc,
            smsCode: code,
            loginType: 1,
        };
        if (ac) loginReqData.authCode = ac;
        let res = await ucCallWithSiReinit(state, gid, dev, (d: unknown) =>
            ucCallApi(cfg, d, "unifiedAccount.loginBySmsCode", loginReqData),
        );
        let st = (res && res.state) || {};
        let sc = Number(asJson(st).code);
        let preSubs: UcSubAccountList = emptyUcSubAccountList();
        let chosenAid214 = "";
        let st214 = "";
        let mob214 = m;
        let fetchSubsAfter214 = false;

        if (sc === 214) {
            const d214 = isPlainObject(res.data) ? res.data : {};
            st214 = String(d214.serviceTicket || "");
            mob214 = String(d214.mobile || m);
            const rawList = Array.isArray(d214.accountList) ? d214.accountList : [];
            const prevCred =
                findChannelCredById(gs, "uc_platform", mob214) ||
                findChannelCredById(gs, "uc_platform", m) ||
                {};
            // 超时链低风险优化：214 首屏列表已能定目标（无已选取
            // 首个 / 已选在首屏）时，先二次登录再分页拉全量，避免
            // 分页串行耗时让短信码/serviceTicket 先过期；定不了
            // 目标（首屏空/已选不在首屏）才走原先分页后登录。
            const rawSubs = ucNormalizeAidList(rawList);
            const rawTarget = prevCred.accountId
                ? rawSubs.find((s) => s.subOpenId === String(prevCred.accountId))
                : rawSubs[0];
            let target: UcSubAccount | undefined = rawTarget;
            if (rawTarget) {
                preSubs = ucSubAccountList(rawSubs);
                fetchSubsAfter214 = true;
            } else {
                preSubs = asUcSubAccountList(
                    await ucFetchAllSubAccounts(cfg, dev, st214, rawList, d214.totalCount),
                );
                if (preSubs.items.length === 0) {
                    return { ok: false, error: "未获取到可用的九游小号列表" };
                }
                target = prevCred.accountId
                    ? preSubs.items.find((s) => s.subOpenId === String(prevCred.accountId))
                    : preSubs.items[0];
                if (!target) {
                    // 已选小号不在列表：不静默切第一个（L3）
                    return {
                        ok: false,
                        error: "此前选择的九游小号不在列表中，请重新登录后在面板选择",
                    };
                }
            }
            chosenAid214 = String(asJson(target).subOpenId);
            const login214Data: Record<string, unknown> = {
                mobile: m,
                countryCode: cc,
                smsCode: code,
                loginType: 1,
                serviceTicket: st214,
                accountId: asJson(target).subOpenId,
            };
            if (ac) login214Data.authCode = ac;
            res = await ucCallWithSiReinit(state, gid, dev, (d: unknown) =>
                ucCallApi(cfg, d, "unifiedAccount.loginBySmsCode", login214Data),
            );
            st = (res && res.state) || {};
            sc = Number(asJson(st).code);
        }

        if (sc === 1) {
            const d = isPlainObject(res.data) ? res.data : {};
            const sid = String(asJson(d).sid || "").trim();
            const aid = String(asJson(d).accountId || asJson(d).ucid || "").trim();
            if (!sid || !aid) return { ok: false, error: "九游未返回 sid 或 accountId" };
            if (chosenAid214 && aid !== chosenAid214) {
                // 214 选号后返回账号与所选不一致：疑似串号，拒绝保存
                return { ok: false, error: "九游登录返回账号与所选小号不一致，请重试" };
            }
            const timeout = Number(asJson(d).timeout || 86400);
            const savedSt = String(asJson(d).serviceTicket || st214 || "").trim();
            const mob = String(asJson(d).mobile || mob214 || m || "").trim();
            const passportKey = mob || String(asJson(d).localId || "") || aid;
            // 214 路径已在选号前拉过全量小号（preSubs），登录成功后
            // 不再第二次 fetchAll 复查；非 214 直登没有 preSubs，
            // 才做唯一一次拉取。
            let subAccounts = preSubs;
            if (savedSt && (subAccounts.items.length === 0 || fetchSubsAfter214)) {
                const fetched = asUcSubAccountList(
                    await ucFetchAllSubAccounts(cfg, dev, savedSt, [], 0),
                );
                if (fetched.items.length > 0) {
                    subAccounts = fetched.truncated
                        ? asUcSubAccountList(ucMergeSubAccounts(fetched, subAccounts))
                        : fetched;
                }
            }
            if (
                subAccounts.items.length === 0 &&
                isPlainObject(asJson(d).accountInfo) &&
                asJson(asJson(d).accountInfo).accountId
            ) {
                subAccounts = ucSubAccountList(ucNormalizeAidList([asJson(d).accountInfo]));
            }
            if (!subAccounts.items.some((s) => s.subOpenId === aid)) {
                // 已选小号绝不因分页/截断丢失
                subAccounts.items.unshift({
                    subOpenId: aid,
                    nickName: isPlainObject(asJson(d).accountInfo)
                        ? ucFormatAidLabel(asJson(d).accountInfo, 0)
                        : aid,
                });
            }
            const curSub = subAccounts.items.find((s) => s.subOpenId === aid);
            const subLabel = curSub
                ? curSub.nickName
                : isPlainObject(asJson(d).accountInfo)
                  ? ucFormatAidLabel(asJson(d).accountInfo, 0)
                  : "";
            const baseNick = mob || String(asJson(d).nickName || asJson(d).userName || aid);
            const nick = subLabel && subLabel !== baseNick ? baseNick + "-" + subLabel : baseNick;
            saveChannelCred(gs, "uc_platform", {
                sid,
                accountId: aid,
                passportKey,
                mobile: mob,
                refreshToken: String(asJson(d).refreshToken || ""),
                serviceTicket: savedSt,
                subAccounts: subAccounts.items,
                sidExpireTime: Math.floor(Date.now() / 1000) + timeout,
                nick,
                updatedAt: Date.now(),
            });
            gs.activeMode = "uc_platform";
            if (!saveState(state)) return { ok: false, error: "九游登录保存失败，请重试" };
            const truncated = subAccounts.truncated;
            const tip = truncated
                ? "小号较多未全部加载（已加载 " + subAccounts.items.length + " 个），已选小号已保留"
                : subAccounts.items.length > 1
                  ? "共 " + subAccounts.items.length + " 个小号，可在面板切换"
                  : "已切换当前模式为九游";
            notify((game ? game.name : gid) + " 九游 登录成功", nick, tip);
            return {
                ok: true,
                nick,
                subAccountsTruncated: truncated,
                subAccountsTotal: Number(subAccounts.totalCount || 0),
            };
        }
        if (ucIsRecheckCode(sc))
            return ucBuildRecheckReply(state, gid, "login", sc, res, asJson(st).msg);
        return { ok: false, error: String(asJson(st).msg || "登录失败 code=" + asJson(st).code) };
    }
    Object.assign(ctx, {
        ucFetchAllSubAccounts,
        ucFormatAidLabel,
        ucLoginByServiceTicket,
        ucLoginBySms,
        ucNormalizeAidList,
        ucSendSms,
        ucSwitchSubAccount,
    });
}
