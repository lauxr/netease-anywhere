import type { EngineCore } from "../types";
export function createCoreStateGuard(core: EngineCore) {
    // ── Aux 键索引（rate/once/claim/transient 的过期清理与 reset）──
    // Anywhere.store 无枚举 API，哈希命名的 rate/once/claim 键与
    // bridge transient 键若不登记就只增不删，最终撑爆 1 MiB scope。
    // 索引记录 {kind: [[storeKey, expMs], ...]}，每次登记顺带清理
    // 过期键；rate/once 超条数上限时淘汰过期时间最早的（淘汰 rate
    // 只是该号码计数清零、淘汰 once 只是该 token 可再用一次，都好过
    // 无界累积）。claim/transient 活键不淘汰（破坏互斥/在途登录），
    // 只靠过期清理，活键数受并发与游戏数约束。登记时不再逐条查
    // 活键存在性（旧实现每次登记对全部条目各一次 store 读，条目
    // 上限合计 232 条就是 232 次桥调用）：已被带外删除的残留条目
    // 留到过期时一并回收，条数上限与下方 300 条总截断保证索引
    // 本身有界。索引是尽力而为的
    // 清理机制而非正确性依赖：并发登记靠写前合并重读缩小丢失窗口。
    // aux 索引只能登记/删除本模块自己的键：索引被污染时绝不按任意
    // 键名删除 store 里的其它数据（state/密钥/token 都不在白名单）。
    function isAuxKeyAllowed(kind: unknown, key: unknown) {
        const k = String(key || "");
        if (kind === "rate") return /^netease_rate_[a-f0-9]{40}$/.test(k);
        if (kind === "once") return /^netease_once_[a-f0-9]{40}$/.test(k);
        if (kind === "claim") return /^netease_claim_[a-f0-9]{40}$/.test(k);
        if (kind === "transient") {
            return (
                (k.indexOf(core.SAUTH_PLAN_PREFIX) === 0 &&
                    Boolean(core.getGame(k.slice(core.SAUTH_PLAN_PREFIX.length)))) ||
                k === core.BRIDGE_EXCHANGE_KEY ||
                new RegExp("^" + core.BRIDGE_EXCHANGE_KEY + "_[a-f0-9]{16}$").test(k)
            );
        }
        return false;
    }
    core._auxIndexReadFailed = false;
    function readAuxIndex() {
        const empty: Record<string, [string, number][]> = {
            rate: [],
            once: [],
            claim: [],
            transient: [],
        };
        core._auxIndexReadFailed = false;
        if (!core.hasPersistentStore()) return empty;
        const rawResult = core.storeReadResult(core.AUX_INDEX_KEY);
        if (!rawResult.ok) {
            core._auxIndexReadFailed = true;
            return empty;
        }
        const parsed = core.safeJsonParse(rawResult.value || "", null);
        if (!core.isPlainObject(parsed)) return empty;
        for (const kind of Object.keys(empty)) {
            // 索引截断 300：单 kind 正常上限 ≤96，超出的只可能是
            // 污染/残留，先截断再校验，不为无界列表付过滤成本。
            const list = Array.isArray(parsed[kind]) ? parsed[kind].slice(0, 300) : [];
            empty[kind] = list
                .filter(
                    (e) =>
                        Array.isArray(e) &&
                        typeof e[0] === "string" &&
                        e[0] &&
                        Number(e[1]) > 0 &&
                        isAuxKeyAllowed(kind, e[0]),
                )
                .map((e) => [e[0], Number(e[1])]);
        }
        return empty;
    }
    function writeAuxIndex(
        idx: Record<string, [string, number][]>,
        keep: Record<string, unknown>,
        deletedKeys: unknown,
    ) {
        const now = Date.now();
        const deleted = Object.create(null);
        for (const k of (deletedKeys as string[]) || []) deleted[k] = 1;
        // 合并写前重读：并发上下文刚登记的键不被本次旧快照覆盖；
        // 索引读失败时拒绝覆盖写，避免把已有登记整表抹掉。
        const cur = readAuxIndex();
        if (core._auxIndexReadFailed) return false;
        for (const kind of Object.keys(idx)) {
            const byKey = Object.create(null);
            for (const e of cur[kind])
                if (!deleted[e[0]]) byKey[e[0]] = Math.max(byKey[e[0]] || 0, e[1]);
            for (const e of idx[kind])
                if (!deleted[e[0]]) byKey[e[0]] = Math.max(byKey[e[0]] || 0, e[1]);
            idx[kind] = Object.keys(byKey).map((k) => [k, byKey[k]]);
        }
        const toDelete: string[] = [];
        for (const kind of Object.keys(idx)) {
            const seen = Object.create(null);
            let list: [string, number][] = [];
            for (const e of idx[kind]) {
                if (seen[e[0]]) continue;
                seen[e[0]] = 1;
                const isKeep = keep && keep.kind === kind && keep.key === e[0];
                // 只处理过期条目：过期即删键回收；未过期条目不查
                // 存在性（见上方索引注释），残留条目到期自清。
                if (!isKeep && e[1] <= now) {
                    if (kind === "claim") {
                        // 索引过期 != claim 过期：登记跳写/并发合并都
                        // 可能让索引 exp 早于 claim 本身的 exp。删键前
                        // 复读 claim 的 exp，仍活着就按真实 exp 保留
                        // 登记，绝不删活 claim 破坏互斥；读失败同样
                        // 不删（下次登记再重试回收）。
                        const claimRead = core.storeReadResult(e[0]);
                        if (!claimRead.ok) {
                            list.push(e);
                            continue;
                        }
                        const claimRec = core.safeJsonParse(claimRead.value || "", null);
                        const claimExp = core.isPlainObject(claimRec)
                            ? Number(claimRec.exp || 0)
                            : 0;
                        if (claimExp > now) {
                            // 保留登记的 exp 封顶 claim TTL+60 秒，
                            // 伪造的远未来 exp 不把登记永久钉住。
                            list.push([
                                e[0],
                                Math.min(claimExp, now + claimTtlForKey(e[0]) + 60000),
                            ]);
                            continue;
                        }
                    }
                    toDelete.push(e[0]);
                    continue;
                }
                list.push(e);
            }
            const cap = core.AUX_INDEX_MAX[kind] || 0;
            if (cap && list.length > cap && kind === "transient") {
                // transient 超 cap：删最旧的 bridge exchange 槽键
                // （连登记一起），否则总截断只丢登记、槽键成孤儿
                // 永不清。plan 槽（每游戏一条、在途登录依赖）与
                // 本次 keep 不淘汰；exchange 实际 TTL 仅 15 秒，
                // 最旧者基本已失效。
                const exchRe = new RegExp("^" + core.BRIDGE_EXCHANGE_KEY + "_[a-f0-9]{16}$");
                list.sort((a, b) => a[1] - b[1]);
                while (list.length > cap) {
                    const victim = list.find(
                        (e) =>
                            exchRe.test(e[0]) && !(keep && keep.kind === kind && e[0] === keep.key),
                    );
                    if (!victim) break;
                    list = list.filter((e) => e !== victim);
                    toDelete.push(victim[0]);
                }
            }
            if (cap && list.length > cap && (kind === "rate" || kind === "once")) {
                list.sort((a, b) => a[1] - b[1]);
                while (list.length > cap) {
                    const victim = list.find(
                        (e) => !(keep && keep.kind === kind && e[0] === keep.key),
                    );
                    if (!victim) break;
                    list = list.filter((e) => e !== victim);
                    toDelete.push(victim[0]);
                }
            }
            idx[kind] = list;
        }
        // 索引总截断 300（正常上限合计 232）：异常累积时按过期
        // 时间从早到晚丢登记（只丢索引、不删键，活 claim/transient
        // 不被截断误删，键本身到期自愈），本次登记的 keep 必留。
        let total = 0;
        for (const kind of Object.keys(idx)) total += idx[kind].length;
        if (total > 300) {
            const excess: [string, [string, number]][] = [];
            for (const kind of Object.keys(idx)) {
                for (const e of idx[kind]) {
                    if (!(keep && keep.kind === kind && keep.key === e[0])) {
                        excess.push([kind, e]);
                    }
                }
            }
            excess.sort((a, b) => a[1][1] - b[1][1]);
            const drop = Object.create(null);
            for (const item of excess.slice(0, total - 300)) drop[item[1][0]] = 1;
            for (const kind of Object.keys(idx)) {
                idx[kind] = idx[kind].filter(
                    (e) => !drop[e[0]] || (keep && keep.kind === kind && keep.key === e[0]),
                );
            }
        }
        for (const k of toDelete) {
            // 双重白名单：任一 kind 都不允许的键绝不删除
            if (!["rate", "once", "claim", "transient"].some((kind) => isAuxKeyAllowed(kind, k)))
                continue;
            try {
                core.storeWrite("", k);
            } catch (_) {}
        }
        return core.storeWrite(JSON.stringify(idx), core.AUX_INDEX_KEY);
    }
    function auxRegister(kind: string, key: string, expMs: number) {
        if (!core.hasPersistentStore() || core.env.suppressStateWrites) return;
        if (!isAuxKeyAllowed(kind, key)) return;
        try {
            const idx = readAuxIndex();
            // 已登记且清理期限不早于本次（容忍度按 TTL 缩放：剩余
            // TTL 的 10%、上限 60 秒）则跳过重写索引：sauth plan
            // 等反复登记同一键，原本每次读+写整份索引。claim 不
            // 跳写：其 TTL 仅 45 秒，固定 60 秒容忍会让索引 exp
            // 早于新 claim 的 exp，索引过期清理便删掉活 claim。
            const existing = idx[kind].find((e) => e[0] === key);
            const toleranceMs =
                kind === "claim" ? 0 : Math.min(60000, Math.max(0, (expMs - Date.now()) * 0.1));
            if (existing && existing[1] >= expMs - toleranceMs) return;
            idx[kind] = idx[kind].filter((e) => e[0] !== key);
            idx[kind].push([key, expMs]);
            writeAuxIndex(idx, { kind, key }, null);
        } catch (_) {}
    }

    // ── QR 轮询单飞 / 代次保护 ─────────────────────────────────
    // 同一二维码会话（sid）并发轮询只允许一个真正打上游：同上下文靠
    // in-flight Promise 合并，跨上下文靠 pending 上的持久 claim（45 秒，
    // 覆盖 Anywhere 30 秒看门狗内的一次轮询链，持有者被杀后过期自愈，
    // 不再用 300 秒把重试堵死 5 分钟）；
    // claim 写不成功时 fail-closed 不打上游，一次性 code 不重复消费。
    // 轮询中途用户重新
    // 生成二维码（sid 变化）时，旧轮询结果一律丢弃（stale），不删新
    // pending、不覆盖成功结果、不切模式。
    const QR_PENDING_TTL_MS = 10 * 60 * 1000;
    const QR_POLL_CLAIM_TTL_MS = 45000;
    const _inFlight = {};
    // 跨上下文持久 claim：store 同步读-写-复读，owner+TTL。
    // 同机并发请求（不同 JS 上下文）靠此互斥；过期自愈防死锁。
    function claimStoreKey(key: unknown) {
        return "netease_claim_" + core.sha256Hex(String(key)).slice(0, 40);
    }
    function acquirePersistentClaim(key: unknown, ttlMs: number) {
        if (!core.hasPersistentStore()) return "";
        const storeKey = claimStoreKey(key);
        const now = Date.now();
        try {
            const raw = core.storeRead(storeKey);
            const prev = raw ? core.safeJsonParse(raw, null) : null;
            if (
                core.isPlainObject(prev) &&
                prev.owner &&
                Number(prev.exp || 0) > now &&
                Number(prev.exp || 0) <= now + ttlMs + 60000
            ) {
                return null; // 已有新鲜 claim（等待轮询时不白生成 owner）
            }
            const owner = core.randomHex(16);
            if (!core.storeWrite(JSON.stringify({ owner, exp: now + ttlMs }), storeKey))
                return null;
            const verify = core.safeJsonParse(core.storeRead(storeKey) || "", null);
            if (!core.isPlainObject(verify) || verify.owner !== owner) return null;
            auxRegister("claim", storeKey, now + ttlMs);
            return owner;
        } catch (_) {
            return null;
        }
    }
    function persistentClaimFresh(key: unknown) {
        if (!core.hasPersistentStore()) return false;
        const r = core.storeReadResult(claimStoreKey(key));
        // 读失败按「可能有在途操作」处理，切换/删除/reset/import
        // fail-closed 拒绝，不当作无 claim 放行。
        if (!r.ok) return true;
        const prev = core.safeJsonParse(r.value || "", null);
        return core.isPlainObject(prev) && Number(prev.exp || 0) > Date.now();
    }
    function releasePersistentClaim(key: unknown, owner: unknown) {
        if (!owner || !core.hasPersistentStore()) return;
        try {
            const storeKey = claimStoreKey(key);
            const cur = core.safeJsonParse(core.storeRead(storeKey) || "", null);
            if (core.isPlainObject(cur) && cur.owner === owner) core.storeWrite("", storeKey);
        } catch (_) {}
    }
    function claimTtlForKey(key: unknown) {
        // 一次执行受 Anywhere 30 秒看门狗约束，45 秒足够覆盖且持有者
        // 被杀后不久自愈；旧值 120~300 秒会把重试堵死数分钟。
        return 45000;
    }
    function sleepMs(ms: unknown) {
        return typeof setTimeout === "function"
            ? new Promise((resolve) => setTimeout(resolve, Number(ms) || 0))
            : Promise.resolve();
    }
    // 跨请求 singleFlight：同上下文靠 _inFlight 合并，跨上下文靠持久
    // claim。撞 claim 时 prepare/verify 不直接失败：短轮询等待对方
    // 完成（最多 12 秒，给等待后用新凭据执行留出看门狗余量），拿到
    // claim 后先刷新本请求捕获的 state 快照（对方可能已轮换 token），
    // 再执行 fn——此时凭据多半已新鲜，prepare 走缓存不重复打上游。
    // start/qrstart/短信/登录等一次性操作不等待重执行（会重复发码/
    // 覆盖 nonce/重复消费验证码），撞 claim 仍返回 busy 由调用方提示。
    function singleFlightWaitMs(key: unknown) {
        return /^(prepare|verify):/.test(String(key)) ? 12000 : 0;
    }
    // 每请求累计等待预算：verify 等完再等 prepare 不能串联吃掉
    // 整个 30 秒看门狗，等待后还要留执行上游请求的时间。
    let _singleFlightWaitBudgetMs = 12000;
    function singleFlight(key: unknown, fn: unknown) {
        const flightKey = String(key);
        const flights = _inFlight as Record<string, Promise<unknown>>;
        const existingFlight = flights[flightKey];
        if (existingFlight) return existingFlight;
        const pr = (async () => {
            let owner = acquirePersistentClaim(key, claimTtlForKey(key));
            const waitMs = Math.min(singleFlightWaitMs(key), _singleFlightWaitBudgetMs);
            if (owner === null && waitMs > 0 && typeof setTimeout === "function") {
                const waitStart = Date.now();
                const deadline = waitStart + waitMs;
                while (owner === null && Date.now() < deadline) {
                    // 500ms 轮询：对方 prepare 以秒计，250ms 只是
                    // 翻倍 store 读桥调用，不缩短实际等待。
                    await sleepMs(Math.min(500, Math.max(1, deadline - Date.now())));
                    owner = acquirePersistentClaim(key, claimTtlForKey(key));
                }
                _singleFlightWaitBudgetMs = Math.max(
                    0,
                    _singleFlightWaitBudgetMs - (Date.now() - waitStart),
                );
                if (owner !== null) core.refreshTrackedStates();
            }
            if (owner === null) {
                return {
                    ok: false,
                    status: "pending",
                    busy: true,
                    error: "相同操作正在进行中，请稍候",
                    msg: "相同操作正在进行中，请稍候",
                };
            }
            try {
                return await (fn as () => unknown)();
            } finally {
                releasePersistentClaim(key, owner);
            }
        })();
        flights[flightKey] = pr;
        const clear = () => {
            if (flights[flightKey] === pr) delete flights[flightKey];
        };
        pr.then(clear, clear);
        return pr;
    }
    // 本地限流（持久计数，跨上下文）：短信/验证码/登录尝试防滥用。
    function localRateLimit(key: unknown, limit: unknown, windowMs: unknown, cooldownMs: number) {
        if (!core.hasPersistentStore()) return true;
        const storeKey = "netease_rate_" + core.sha256Hex(String(key)).slice(0, 40);
        const now = Date.now();
        try {
            const raw = core.storeRead(storeKey);
            const arr = raw ? core.safeJsonParse(raw, null) : null;
            const hits = (Array.isArray(arr) ? arr : []).filter((t) =>
                core.freshAgeMs(t, windowMs),
            );
            if (cooldownMs && hits.length && now - Math.max.apply(null, hits) < cooldownMs)
                return false;
            if (hits.length >= Number(limit)) return false;
            hits.push(now);
            const ok = core.storeWrite(JSON.stringify(hits), storeKey);
            if (ok) auxRegister("rate", storeKey, now + Number(windowMs));
            return ok;
        } catch (_) {
            return false;
        }
    }
    function consumeSingleUseToken(scope: string, token: string, ttlMs: number) {
        const tk = String(token || "").trim();
        if (!tk) return true;
        if (!core.hasPersistentStore()) return false;
        const storeKey = "netease_once_" + core.sha256Hex(scope + "\n" + tk).slice(0, 40);
        const now = Date.now();
        try {
            const ttl = ttlMs || 600000;
            const prev = Number(core.storeRead(storeKey) || 0);
            if (prev && core.freshAgeMs(prev, ttl)) return false;
            const ok = core.storeWrite(String(now), storeKey);
            if (ok) auxRegister("once", storeKey, now + ttl);
            return ok;
        } catch (_) {
            return false;
        }
    }
    function qrPendingSid(p: Record<string, unknown>) {
        if (!core.isPlainObject(p)) return "";
        return String(
            p.sid || p.ticket || p.uuid || p.qid || p.qrsig || p.scanCodeNum || p.qrToken || "",
        );
    }
    function qrPollIsCurrent(gid: string, ch: string, sid: unknown) {
        if (!sid) return false;
        try {
            const fresh = core.loadState();
            if (fresh.__stateCorrupt) return false;
            const p = core.getGameState(fresh, gid).pendingQr[ch];
            return qrPendingSid(p) === sid;
        } catch (_) {
            return false;
        }
    }
    function qrStaleResult() {
        return { status: "stale", msg: "二维码已刷新，请重新生成" };
    }
    function qrExpiredByAge(p: Record<string, unknown>) {
        // 无 createdAt 的 pending 视为已过期（fail-closed），不无限轮询
        return Boolean(p && !p.done && !core.freshAgeMs(p.createdAt, QR_PENDING_TTL_MS));
    }
    function qrMsgLooksExpired(text: string) {
        return /过期|失效|已取消|expired|invalid|cancel/i.test(String(text || ""));
    }

    // uni_sauth plan 多槽：按 uid 匹配消费，并发请求互不串话；过期 plan
    // 在读写时修剪，消费不到匹配 plan 时不注入、也不误删别人的 plan。
    function readSauthPlans(planKey: unknown) {
        const raw = core.readTransientSlot(planKey);
        if (!raw) return [];
        const parsed = core.safeJsonParse(raw, null);
        const list =
            core.isPlainObject(parsed) && Array.isArray(parsed.plans)
                ? parsed.plans
                : core.isPlainObject(parsed)
                  ? [parsed]
                  : [];
        const fresh = list.filter(
            (pl) =>
                core.isPlainObject(pl) &&
                pl.reqId &&
                core.freshAgeMs(pl.ts, core.SAUTH_PLAN_TTL_MS),
        );
        if (fresh.length !== list.length) {
            // 过期 transient 凭据（sessionToken/seed）立即清除，不残留到下次写
            try {
                writeSauthPlans(planKey, fresh);
            } catch (_) {}
        }
        return fresh;
    }
    function writeSauthPlans(planKey: unknown, plans: unknown) {
        let list = (plans as unknown[]).slice(-8);
        // 槽容量上限内丢最旧 plan（并发登录的旧请求响应匹配不到时
        // 按无 plan 处理），不让整槽因超限写失败堵死当前登录。
        while (
            list.length > 1 &&
            core.encryptedStoredLength(JSON.stringify({ plans: list })) >
                core.TRANSIENT_SLOT_MAX_BYTES
        ) {
            list = list.slice(1);
        }
        if (!list.length) {
            core.clearTransientSlot(planKey);
            return true;
        }
        return core.writeTransientSlot(planKey, { plans: list });
    }
    function writeSauthPlan(planKey: unknown, plan: Record<string, unknown>) {
        if (!core.hasPersistentStore()) return false;
        // 槽读失败时拒绝覆盖写（读失败 != 槽为空）
        if (!core.readTransientSlotResult(planKey).ok) return false;
        // 同 uid 的全部旧 plan（不限 kind）被新请求取代：channel 与
        // ios_reset/official 同 uid 并存时响应按 uid 匹配会串话。
        const plans = readSauthPlans(planKey).filter(
            (pl) => String(pl.uid || "") !== String(plan.uid || ""),
        );
        plans.push(plan);
        return writeSauthPlans(planKey, plans);
    }
    // 只窥视不消费：响应处理成功注入后才 removeSauthPlan，失败/非 200
    // 时 plan 保留到 TTL，供游戏重试响应匹配，不被失败响应误消费。
    function peekSauthPlan(planKey: unknown, uid: string) {
        if (!core.hasPersistentStore()) return null;
        const plans = readSauthPlans(planKey);
        if (uid) {
            // uid 精确匹配且取最新一条；无精确匹配绝不退到空 uid plan，
            // 否则渠道响应会被 ios_reset plan 串话改 props。
            for (let i = plans.length - 1; i >= 0; i--) {
                if (String(plans[i].uid || "") === String(uid)) return plans[i];
            }
            return null;
        }
        // 响应未带 sdkuid：仅空 uid plan 允许 FIFO（最旧优先）匹配，
        // 注入侧仍按 kind 校验 uid，channel/official 空 uid 不注入。
        return plans.find((pl) => !pl.uid) || null;
    }
    function removeSauthPlan(planKey: unknown, reqId: unknown) {
        if (!core.hasPersistentStore() || !reqId) return;
        const plans = readSauthPlans(planKey).filter((pl) => pl.reqId !== reqId);
        writeSauthPlans(planKey, plans);
    }
    return {
        QR_PENDING_TTL_MS,
        QR_POLL_CLAIM_TTL_MS,
        _inFlight,
        _singleFlightWaitBudgetMs,
        acquirePersistentClaim,
        auxRegister,
        claimStoreKey,
        claimTtlForKey,
        consumeSingleUseToken,
        isAuxKeyAllowed,
        localRateLimit,
        peekSauthPlan,
        persistentClaimFresh,
        qrExpiredByAge,
        qrMsgLooksExpired,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        readAuxIndex,
        readSauthPlans,
        releasePersistentClaim,
        removeSauthPlan,
        singleFlight,
        singleFlightWaitMs,
        sleepMs,
        writeAuxIndex,
        writeSauthPlan,
        writeSauthPlans,
    };
}
