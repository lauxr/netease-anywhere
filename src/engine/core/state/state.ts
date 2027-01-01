import { asJsonObject } from "../boundary";
import { logWarn } from "../runtime";
import type { EngineCore, GameState, JsonObject, PersistedState } from "../types";
export function createCoreState(core: EngineCore) {
    // ── Multi-Game Registry & Persistent State (Anywhere.store) ──

    function getGame(gameId: unknown) {
        if (typeof gameId === "string" && Object.hasOwn(core.GAMES, gameId)) {
            return core.GAMES[gameId];
        }
        return null;
    }

    function resolveGameId(raw: unknown): string {
        return typeof raw === "string" && getGame(raw) ? raw : core.DEFAULT_GAME_ID;
    }

    function getModesForGame(gameId: string) {
        return core.MODES.filter((m) => m.auth === "none" || Boolean(getChannelCfg(gameId, m.id)));
    }

    function getChannelCfg(gameId: string, channelId: string) {
        const game = getGame(gameId);
        if (!game || !game.channels || !core.isValidChannelId(channelId)) return null;
        if (channelId === "myapp_qq") {
            const m = game.channels.myapp;
            return m && m.offer_id ? m : null;
        }
        return Object.hasOwn(game.channels, channelId) ? game.channels[channelId] : null;
    }

    function makeEmptyGameState() {
        return {
            activeMode: "ios",
            creds: {},
            accounts: {},
            pendingQr: {},
            devices: {},
            savedQrSauth: null,
            savedQrUsers: {},
        };
    }

    function getGameState(state: PersistedState, gameId: string) {
        const gid = resolveGameId(gameId);
        if (!core.isPlainObject(state.games)) state.games = {};
        const games = state.games as Record<string, GameState>;
        if (!core.isPlainObject(games[gid])) games[gid] = makeEmptyGameState();
        const gs = games[gid];
        if (typeof gs.activeMode !== "string") gs.activeMode = "ios";
        if (!core.isPlainObject(gs.creds)) gs.creds = {};
        if (!core.isPlainObject(gs.accounts)) gs.accounts = {};
        if (!core.isPlainObject(gs.pendingQr)) gs.pendingQr = {};
        if (!core.isPlainObject(gs.devices)) gs.devices = {};
        if (!core.isPlainObject(gs.savedQrSauth)) gs.savedQrSauth = null;
        if (!core.isPlainObject(gs.savedQrUsers)) gs.savedQrUsers = {};
        return gs;
    }

    // ── Multi-Account Credential Store ────────────────────────

    function isDangerousKey(k: unknown) {
        return k === "__proto__" || k === "constructor" || k === "prototype";
    }
    function deriveChannelAccountId(channelId: string, cred: Record<string, unknown>) {
        if (!core.isPlainObject(cred)) return "acct_" + String(channelId || "");
        const raw = core._channelAccountIdResolver
            ? core._channelAccountIdResolver(channelId, cred)
            : "";
        const s = String(raw || "").trim();
        if (s && !isDangerousKey(s)) return s;
        const fallback = String(cred._accountId || "acct_" + String(channelId || "ch"));
        return isDangerousKey(fallback) ? "acct_" + String(channelId || "ch") : fallback;
    }

    function extractChannelUid(channelId: string, cred: Record<string, unknown>) {
        if (!core.isPlainObject(cred)) return "";
        if (channelId === "oppo") {
            return String(
                cred.chosenAccountId ||
                    (core.isPlainObject(cred.loginResp) && cred.loginResp.ssoid) ||
                    "",
            );
        }
        if (channelId === "kuaishou_new") {
            return String(cred.gameId || "");
        }
        if (channelId === "m233") {
            return String(cred.m233Uuid || "");
        }
        return String(
            cred.uid ||
                cred.subOpenId ||
                cred.chosenAccountId ||
                cred.openid ||
                cred.userId ||
                cred.accountId ||
                (core.isPlainObject(cred.unionToken) && cred.unionToken.openId) ||
                "",
        );
    }

    function getChannelBucket(gs: GameState, channelId: string) {
        if (!core.isValidChannelId(channelId)) return { activeId: "", list: [] };
        if (!core.isPlainObject(gs.creds)) gs.creds = {};
        if (!core.isPlainObject(gs.accounts)) gs.accounts = {};
        const raw = gs.accounts[channelId];
        if (core.isPlainObject(raw) && Array.isArray(raw.list)) {
            const byId = Object.create(null);
            for (const e of raw.list) {
                if (
                    !core.isPlainObject(e) ||
                    !e.id ||
                    isDangerousKey(String(e.id)) ||
                    !core.isPlainObject(e.cred)
                )
                    continue;
                const prev = byId[String(e.id)];
                if (!prev || Number(e.cred.updatedAt || 0) >= Number(prev.cred.updatedAt || 0))
                    byId[String(e.id)] = e;
            }
            let activeId = typeof raw.activeId === "string" ? raw.activeId : "";
            const all = Object.keys(byId)
                .map((id) => byId[id])
                .sort((a, b) => Number(b.cred.updatedAt || 0) - Number(a.cred.updatedAt || 0));
            const activeEntry = all.find((e) => e.id === activeId);
            const list = (activeEntry ? [activeEntry] : [])
                .concat(all.filter((e) => e !== activeEntry))
                .slice(0, 20);
            if (list.length > 0 && !list.some((e) => e.id === activeId)) {
                activeId = list[0].id;
            }
            return { activeId: list.length ? activeId : "", list };
        }
        const legacy = gs.creds[channelId];
        if (core.isPlainObject(legacy)) {
            const id = deriveChannelAccountId(channelId, legacy);
            return { activeId: id, list: [{ id, cred: legacy }] };
        }
        return { activeId: "", list: [] };
    }

    function persistChannelBucket(
        gs: GameState,
        channelId: string,
        bucket: { activeId: string; list: { id: string; cred: JsonObject }[] },
    ) {
        if (!core.isValidChannelId(channelId)) return;
        if (!core.isPlainObject(gs.creds)) gs.creds = {};
        if (!core.isPlainObject(gs.accounts)) gs.accounts = {};
        const rawList = Array.isArray(bucket && bucket.list)
            ? bucket.list.filter(
                  (e: Record<string, unknown>) =>
                      core.isPlainObject(e) &&
                      e.id &&
                      !isDangerousKey(String(e.id)) &&
                      core.isPlainObject(e.cred),
              )
            : [];
        const sortedList = rawList
            .slice()
            .sort(
                (a, b) =>
                    Number((b.cred as JsonObject).updatedAt || 0) -
                    Number((a.cred as JsonObject).updatedAt || 0),
            );
        const keepActive = sortedList.find(
            (e: Record<string, unknown>) => e.id === (bucket && bucket.activeId),
        );
        const list = (keepActive ? [keepActive] : [])
            .concat(sortedList.filter((e: unknown) => e !== keepActive))
            .slice(0, 20);
        if (list.length === 0) {
            delete gs.accounts[channelId];
            delete gs.creds[channelId];
            return;
        }
        let activeId = typeof bucket.activeId === "string" ? bucket.activeId : "";
        let activeEntry = list.find((e) => e.id === activeId);
        if (!activeEntry) {
            activeEntry = list[0];
            activeId = activeEntry.id;
        }
        gs.accounts[channelId] = { activeId, list };
        gs.creds[channelId] = activeEntry.cred;
    }

    function getChannelCred(gs: GameState, channelId: string) {
        const bucket = getChannelBucket(gs, channelId);
        if (bucket.list.length === 0) return null;
        const entry = bucket.list.find((e) => e.id === bucket.activeId) || bucket.list[0];
        return entry ? (entry.cred as JsonObject) : null;
    }

    function findChannelCredById(gs: GameState, channelId: string, accountId: unknown) {
        const aid = String(accountId || "").trim();
        if (!aid || isDangerousKey(aid)) return null;
        const bucket = getChannelBucket(gs, channelId);
        const entry = bucket.list.find((e) => e.id === aid);
        return entry ? (entry.cred as JsonObject) : null;
    }

    function saveChannelCred(gs: GameState, channelId: string, cred: unknown) {
        if (!core.isPlainObject(cred)) return "";
        const bucket = getChannelBucket(gs, channelId);
        const id = deriveChannelAccountId(channelId, cred);
        const copy = core.cloneJson(cred);
        const idx = bucket.list.findIndex((e) => e.id === id);
        if (idx >= 0) bucket.list[idx] = { id, cred: copy };
        else bucket.list.push({ id, cred: copy });
        bucket.activeId = id;
        persistChannelBucket(gs, channelId, bucket);
        return id;
    }

    function selectChannelAccount(gs: GameState, channelId: string, accountId: unknown) {
        const aid = String(accountId || "").trim();
        if (isDangerousKey(aid)) return false;
        const bucket = getChannelBucket(gs, channelId);
        if (!aid || !bucket.list.some((e) => e.id === aid)) return false;
        bucket.activeId = aid;
        persistChannelBucket(gs, channelId, bucket);
        return true;
    }

    function removeChannelAccount(gs: GameState, channelId: string, accountId: unknown) {
        const aid = String(accountId || "").trim();
        const bucket = getChannelBucket(gs, channelId);
        const nextList = bucket.list.filter((e) => e.id !== aid);
        const removed = nextList.length !== bucket.list.length;
        if (!removed)
            return { removed: false, remaining: bucket.list.length, activeId: bucket.activeId };
        const nextActive =
            bucket.activeId === aid ? (nextList.length ? nextList[0].id : "") : bucket.activeId;
        persistChannelBucket(gs, channelId, { activeId: nextActive, list: nextList });
        return { removed, remaining: nextList.length, activeId: nextActive };
    }

    function clearChannelCreds(gs: GameState, channelId: string) {
        if (!core.isValidChannelId(channelId)) return;
        if (core.isPlainObject(gs.accounts)) delete gs.accounts[channelId];
        if (core.isPlainObject(gs.creds)) delete gs.creds[channelId];
    }

    // ── End Multi-Account Credential Store ────────────────────

    function hasPersistentStore() {
        return (
            typeof Anywhere === "object" &&
            Anywhere &&
            Anywhere.store &&
            typeof Anywhere.store.getString === "function" &&
            typeof Anywhere.store.set === "function" &&
            typeof Anywhere.store.delete === "function"
        );
    }

    function defaultState(): PersistedState {
        return {
            panelGame: core.DEFAULT_GAME_ID,
            redirectGame: core.DEFAULT_GAME_ID,
            qrRemember: false,
            games: {},
            pendingBridgeQrByGame: {},
            pendingOppoWeb: null,
            pendingUcRecheck: null,
            pendingKuaishou: null,
            pending4399: null,
            pendingVivo: null,
            lastBridgeSessionByGame: {},
            lastQrSauth: null,
            lastQrChannel: null,
            pruneWarning: "",
        };
    }

    // 年龄校验：未来时间戳（>60 秒时钟偏差）一律视为不新鲜，
    // 不能靠把 createdAt 写到未来延长 pending/token 有效期。
    function freshAgeMs(ts: unknown, ttlMs: number) {
        const t = Number(ts || 0);
        if (!(t > 0)) return false;
        const age = Date.now() - t;
        return age >= -60000 && age <= ttlMs;
    }
    function pendingFresh(p: unknown, ttlMs: number) {
        if (!core.isPlainObject(p)) return false;
        return core.isPlainObject(p) && getGame(p.gameId) && freshAgeMs(p.createdAt, ttlMs);
    }

    // 归一化 + 清理：未知字段丢弃、过期 pending 清除、accounts 与 creds
    // 对账（accounts 为准，creds[ch] 同步为 active 账号凭据；仅有 legacy
    // creds 时补建 accounts）、列表设上限，防 state 无界膨胀撑爆 store。
    // 字段级上限：单个字符串/数组/对象键数/嵌套深度超限的凭据整条
    // 丢弃并显式警告，绝不静默截断 token 拼出半截凭据，也不用超大
    // 字段撑爆 store 后让整表保存失败。正常渠道凭据远低于这些上限。
    function credFieldTooLarge(v: unknown, depth: number): boolean {
        if (typeof v === "string") return v.length > 8192;
        if (!v || typeof v !== "object") return false;
        if (depth > 8) return true;
        if (Array.isArray(v)) {
            return v.length > 128 || v.some((x) => credFieldTooLarge(x, depth + 1));
        }
        const obj = v as Record<string, unknown>;
        const keys = Object.keys(obj);
        return (
            keys.length > 128 ||
            keys.some((k) => k.length > 256 || credFieldTooLarge(obj[k], depth + 1))
        );
    }
    const PRUNE_WARNING_MSG =
        "部分账号数据因字段过大或数量超限已被修剪，请检查账号列表，缺失账号请重新登录";
    function normalizeState(parsed: Record<string, unknown>): PersistedState {
        const now = Date.now();
        let pruneNote = "";
        const markPrune = () => {
            if (!pruneNote) pruneNote = PRUNE_WARNING_MSG;
            core._lastPruneWarning = PRUNE_WARNING_MSG;
        };
        const games = {};
        const rawGames = core.isPlainObject(parsed.games)
            ? parsed.games
            : parsed.activeMode || core.isPlainObject(parsed.creds)
              ? { [core.DEFAULT_GAME_ID]: parsed }
              : {};
        for (const gid of Object.keys(rawGames)) {
            const g = rawGames[gid];
            if (!getGame(gid) || !core.isPlainObject(g)) continue;
            const gs = {
                activeMode:
                    typeof g.activeMode === "string" &&
                    getModesForGame(gid).some((m) => m.id === g.activeMode)
                        ? g.activeMode
                        : "ios",
                creds: core.isPlainObject(g.creds) ? g.creds : {},
                accounts: core.isPlainObject(g.accounts) ? g.accounts : {},
                pendingQr: {},
                devices: {},
                savedQrSauth: null,
                savedQrUsers: {},
            };
            const channels = Object.create(null);
            for (const ch of Object.keys(gs.creds)) if (core.isValidChannelId(ch)) channels[ch] = 1;
            for (const ch of Object.keys(gs.accounts))
                if (core.isValidChannelId(ch)) channels[ch] = 1;
            for (const ch of Object.keys(gs.creds)) if (!channels[ch]) delete gs.creds[ch];
            for (const ch of Object.keys(gs.accounts)) if (!channels[ch]) delete gs.accounts[ch];
            for (const ch of Object.keys(channels)) {
                const rawBucket = gs.accounts[ch];
                if (
                    core.isPlainObject(rawBucket) &&
                    Array.isArray(rawBucket.list) &&
                    rawBucket.list.length > 20
                )
                    markPrune();
                const bucket = getChannelBucket(gs, ch);
                for (const e of bucket.list) {
                    // 展示字段（昵称）超限截断保留账号；凭据字段超限
                    // 才整条丢弃（下方 credFieldTooLarge）。
                    if (typeof e.cred.nick === "string" && e.cred.nick.length > 256) {
                        e.cred.nick = e.cred.nick.slice(0, 256);
                        markPrune();
                    }
                    if (Array.isArray(e.cred.subAccounts)) {
                        for (const sub of e.cred.subAccounts) {
                            if (!core.isPlainObject(sub)) continue;
                            for (const nf of ["nickName", "nick"]) {
                                if (typeof sub[nf] === "string" && sub[nf].length > 256) {
                                    sub[nf] = sub[nf].slice(0, 256);
                                    markPrune();
                                }
                            }
                        }
                    }
                }
                bucket.list = bucket.list.filter((e) => {
                    if (credFieldTooLarge(e.cred, 0)) {
                        markPrune();
                        return false;
                    }
                    return true;
                });
                for (const e of bucket.list) {
                    if (Array.isArray(e.cred.subAccounts)) {
                        if (e.cred.subAccounts.length > 100) markPrune();
                        e.cred.subAccounts = e.cred.subAccounts.slice(0, 100);
                    }
                    if (core.isPlainObject(e.cred.cookies)) {
                        const ck = Object.keys(e.cred.cookies);
                        if (ck.length > 64) {
                            markPrune();
                            for (const k of ck.slice(64)) delete e.cred.cookies[k];
                        }
                    }
                }
                persistChannelBucket(gs, ch, bucket);
            }
            if (core.isPlainObject(g.pendingQr)) {
                for (const ch of Object.keys(g.pendingQr)) {
                    const p = g.pendingQr[ch];
                    if (!core.isValidChannelId(ch) || !core.isPlainObject(p)) continue;
                    // createdAt 10 分钟与荣耀 grant 兼容：grant 时后端把
                    // createdAt 重置为 grant 时刻，grant 本身由 grantAt
                    // 5 分钟把关，这里不会把 grant 窗口截断或回滚。
                    if (credFieldTooLarge(p, 0)) {
                        markPrune();
                        continue;
                    }
                    if (p.done) {
                        if (freshAgeMs(p.completedAt, 60000))
                            (gs.pendingQr as Record<string, unknown>)[ch] = p;
                    } else if (freshAgeMs(p.createdAt, core.PENDING_LOGIN_TTL_MS)) {
                        (gs.pendingQr as Record<string, unknown>)[ch] = p;
                    }
                }
            }
            if (core.isPlainObject(g.devices)) {
                const deviceKeys = Object.keys(g.devices);
                if (deviceKeys.length > 32) markPrune();
                for (const k of deviceKeys.slice(0, 32)) {
                    if (
                        !isDangerousKey(k) &&
                        core.isPlainObject(g.devices[k]) &&
                        !credFieldTooLarge(g.devices[k], 0)
                    )
                        (gs.devices as Record<string, unknown>)[k] = g.devices[k];
                    else if (core.isPlainObject(g.devices[k]) && credFieldTooLarge(g.devices[k], 0))
                        markPrune();
                }
            }
            // 第三方扫码持久化缓存：单游戏最多 10 个，字段超限整条
            // 丢弃并警告（同凭据规则）；uid/channel/sauth 必须齐全，
            // 危险键 uid 不落盘。savedQrSauth 指向最新一条。
            if (core.isPlainObject(g.savedQrUsers)) {
                const recs: Record<string, unknown>[] = [];
                for (const uid of Object.keys(g.savedQrUsers)) {
                    const rec = g.savedQrUsers[uid];
                    if (
                        isDangerousKey(uid) ||
                        !core.isPlainObject(rec) ||
                        String(rec.uid || "") !== uid ||
                        !rec.channel ||
                        !core.isPlainObject(rec.sauth)
                    )
                        continue;
                    if (credFieldTooLarge(rec, 0)) {
                        markPrune();
                        continue;
                    }
                    recs.push(rec);
                }
                recs.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
                if (recs.length > 10) markPrune();
                for (const rec of recs.slice(0, 10))
                    (gs.savedQrUsers as Record<string, unknown>)[String(rec.uid)] = rec;
            }
            if (
                core.isPlainObject(g.savedQrSauth) &&
                (gs.savedQrUsers as Record<string, unknown>)[String(g.savedQrSauth.uid || "")]
            ) {
                gs.savedQrSauth = (gs.savedQrUsers as Record<string, unknown>)[
                    String(g.savedQrSauth.uid)
                ] as typeof gs.savedQrSauth;
            } else {
                const saved = gs.savedQrUsers as Record<string, unknown>;
                const firstUid = Object.keys(saved)[0];
                gs.savedQrSauth = (firstUid ? saved[firstUid] : null) as typeof gs.savedQrSauth;
            }
            (games as Record<string, GameState>)[gid] = gs;
        }
        const bridgeByGame: Record<string, unknown> = {};
        const rawBridge = core.isPlainObject(parsed.pendingBridgeQrByGame)
            ? parsed.pendingBridgeQrByGame
            : core.isPlainObject(parsed.pendingBridgeQr)
              ? { [String(parsed.pendingBridgeQr.gameId)]: parsed.pendingBridgeQr }
              : {};
        for (const gid of Object.keys(rawBridge)) {
            const p = rawBridge[gid];
            if (
                getGame(gid) &&
                core.isPlainObject(p) &&
                p.uuid &&
                p.gameId === gid &&
                freshAgeMs(p.createdAt, 120000)
            )
                bridgeByGame[gid] = p;
        }
        // expiresAt 上限 now+10 分钟与 MPay 滑动续期兼容：续期每次
        // 写 expiresAt=续期时刻+10 分钟，load 时刻不早于续期时刻，
        // 故 expiresAt <= loadNow+10 分钟恒成立，不会被这里回滚；
        // 超限只可能是时钟回拨/伪造未来时间，按无效会话丢弃。
        const lastBridgeByGame: Record<string, unknown> = {};
        const rawLast = core.isPlainObject(parsed.lastBridgeSessionByGame)
            ? parsed.lastBridgeSessionByGame
            : core.isPlainObject(parsed.lastBridgeSession)
              ? { [String(parsed.lastBridgeSession.gameId)]: parsed.lastBridgeSession }
              : {};
        for (const gid of Object.keys(rawLast)) {
            const p = rawLast[gid];
            if (
                getGame(gid) &&
                core.isPlainObject(p) &&
                p.gameId === gid &&
                Number(p.expiresAt || 0) > now &&
                Number(p.expiresAt || 0) <= now + 10 * 60 * 1000
            )
                lastBridgeByGame[gid] = p;
        }
        return {
            panelGame: resolveGameId(parsed.panelGame),
            redirectGame: resolveGameId(parsed.redirectGame),
            qrRemember: Boolean(parsed.qrRemember),
            games,
            pendingBridgeQrByGame: bridgeByGame,
            pendingOppoWeb: pendingFresh(parsed.pendingOppoWeb, core.PENDING_LOGIN_TTL_MS)
                ? parsed.pendingOppoWeb
                : null,
            pendingUcRecheck:
                core.isPlainObject(parsed.pendingUcRecheck) &&
                freshAgeMs(parsed.pendingUcRecheck.createdAt, 900000) &&
                typeof parsed.pendingUcRecheck.rid === "string" &&
                parsed.pendingUcRecheck.rid.length <= 64 &&
                typeof (parsed.pendingUcRecheck.authCode || "") === "string" &&
                String(parsed.pendingUcRecheck.authCode || "").length <= 4096
                    ? {
                          rid: parsed.pendingUcRecheck.rid,
                          authCode: String(parsed.pendingUcRecheck.authCode || ""),
                          createdAt: Number(parsed.pendingUcRecheck.createdAt),
                      }
                    : null,
            pendingKuaishou: pendingFresh(parsed.pendingKuaishou, core.PENDING_LOGIN_TTL_MS)
                ? parsed.pendingKuaishou
                : null,
            pending4399: pendingFresh(parsed.pending4399, core.PENDING_LOGIN_TTL_MS)
                ? parsed.pending4399
                : null,
            pendingVivo: pendingFresh(parsed.pendingVivo, core.PENDING_LOGIN_TTL_MS)
                ? parsed.pendingVivo
                : null,
            lastBridgeSessionByGame: lastBridgeByGame,
            lastQrSauth:
                core.isPlainObject(parsed.lastQrSauth) &&
                getGame(parsed.lastQrSauth.gameId) &&
                freshAgeMs(parsed.lastQrSauth.createdAt, 30000)
                    ? parsed.lastQrSauth
                    : null,
            lastQrChannel:
                core.isPlainObject(parsed.lastQrChannel) &&
                getGame(parsed.lastQrChannel.gameId) &&
                freshAgeMs(parsed.lastQrChannel.createdAt, 30000)
                    ? parsed.lastQrChannel
                    : null,
            pruneWarning:
                pruneNote ||
                (typeof parsed.pruneWarning === "string" ? parsed.pruneWarning.slice(0, 300) : ""),
        };
    }

    // ── State 代次（epoch）保护 ───────────────────────────────
    // reset/import 递增持久 epoch；在途操作 load 时的 epoch 与保存时
    // 当前 epoch 不一致即拒绝保存，旧快照不能把已清除/已被导入覆盖
    // 的旧凭证复活。epoch 键本身永不被 reset 清除（单调递增）。
    function readStateEpoch() {
        if (!hasPersistentStore()) return "0";
        const r = core.storeReadResult(core.STATE_EPOCH_KEY);
        return r.ok ? String(r.value || "0") : null;
    }
    function bumpStateEpoch() {
        if (!hasPersistentStore()) return null;
        const cur = readStateEpoch();
        if (cur === null) return null;
        const next = String((parseInt(cur, 10) || 0) + 1);
        if (!core.storeWrite(next, core.STATE_EPOCH_KEY)) return null;
        const verify = core.storeReadResult(core.STATE_EPOCH_KEY);
        return verify.ok && String(verify.value || "") === next ? next : null;
    }
    function attachStateBase(
        state: PersistedState,
        raw: unknown,
        snapshot: unknown,
        epoch?: unknown,
    ): PersistedState {
        // epoch 未显式给出时保留 state 原有 epoch（channel-verify 的
        // 三参重挂载、saveState 成功后重挂载都走这里），绝不顺手换成
        // 当前 epoch，否则 reset/import 后重挂载就能绕过代次校验。
        const epochValue =
            epoch !== undefined
                ? String(epoch)
                : state.__base && state.__base.epoch !== undefined
                  ? String(state.__base.epoch)
                  : readStateEpoch() || "__epoch_read_failed__";
        try {
            Object.defineProperty(state, "__base", {
                value: { raw: raw || "", snapshot: core.cloneJson(snapshot), epoch: epochValue },
                enumerable: false,
                writable: true,
                configurable: true,
            });
        } catch (_) {}
        trackState(state);
        return state;
    }

    core._lastSaveFailed = false;
    core._lastBackupFailed = false;
    core._lastPruneWarning = "";
    // 本请求 loadState 过的 state 对象登记表：singleFlight 等待对方
    // prepare 完成后，用存储中的最新状态原地刷新这些对象，等待方
    // 闭包里捕获的旧快照才不会拿已轮换失效的 refresh token 再打上游。
    const _trackedStates: PersistedState[] = [];
    function trackState(state: unknown) {
        if (state && _trackedStates.indexOf(state as PersistedState) === -1) {
            _trackedStates.push(state as PersistedState);
            if (_trackedStates.length > 8) _trackedStates.shift();
        }
        return state;
    }
    function refreshTrackedStates() {
        try {
            const fresh = loadState();
            if (fresh.__stateCorrupt) return false;
            for (const st of _trackedStates.slice()) {
                if (st === fresh) continue;
                core.syncStateInPlace(st, fresh);
                try {
                    delete st.__stateCorrupt;
                } catch (_) {}
                try {
                    delete st.__stateRecovered;
                } catch (_) {}
                attachStateBase(
                    st,
                    fresh.__base ? fresh.__base.raw : "",
                    fresh,
                    fresh.__base ? fresh.__base.epoch : undefined,
                );
            }
            return true;
        } catch (_) {
            return false;
        }
    }

    function loadState(): PersistedState {
        const def = defaultState();
        if (!hasPersistentStore()) return attachStateBase(def, "", def, "0");
        const epoch = readStateEpoch();
        const rawResult = core.storeReadResult(core.STATE_KEY);
        if (epoch === null || !rawResult.ok) {
            // 读失败 != 不存在：标记损坏/读失败，saveState 拒绝覆盖，
            // 面板显式报错；绝不以空态冒充无账号。
            logWarn("[netease] state read failed; refusing to treat as empty");
            try {
                Object.defineProperty(def, "__stateCorrupt", { value: true, enumerable: false });
                Object.defineProperty(def, "__stateReadFailed", { value: true, enumerable: false });
            } catch (_) {
                def.__stateCorrupt = true;
                def.__stateReadFailed = true;
            }
            return attachStateBase(def, "", def, epoch || "__epoch_read_failed__");
        }
        const rawStored = rawResult.value;
        if (!rawStored) return attachStateBase(def, "", def, epoch);
        let parsed = null;
        try {
            parsed = JSON.parse(core.decryptStoredText(rawStored, core.STATE_KEY));
        } catch (_) {
            parsed = null;
        }
        if (!asJsonObject(parsed)) {
            // 解析/解密失败：先尝试上一份完好备份恢复（saveState 每次
            // 覆盖前保存），恢复成功标记 __stateRecovered 允许下次保存
            // 覆盖损坏主份；无可用备份才标记损坏并拒绝覆盖（不死锁
            // 丢凭据，也不以空态覆盖）。
            try {
                const backupRaw = core.storeRead(core.STATE_BACKUP_KEY);
                if (backupRaw && backupRaw !== rawStored) {
                    let backupParsed = null;
                    for (const aad of [core.STATE_BACKUP_KEY, core.STATE_KEY]) {
                        try {
                            backupParsed = JSON.parse(core.decryptStoredText(backupRaw, aad));
                            if (asJsonObject(backupParsed)) break;
                        } catch (_) {
                            backupParsed = null;
                        }
                    }
                    if (asJsonObject(backupParsed)) {
                        const recovered = normalizeState(backupParsed);
                        try {
                            Object.defineProperty(recovered, "__stateRecovered", {
                                value: true,
                                enumerable: false,
                            });
                        } catch (_) {
                            recovered.__stateRecovered = true;
                        }
                        logWarn("[netease] state corrupt; recovered from last-good backup");
                        return attachStateBase(recovered, rawStored, recovered, epoch);
                    }
                }
            } catch (_) {}
            logWarn("[netease] state parse/decrypt failed; refusing to overwrite, backup kept");
            try {
                Object.defineProperty(def, "__stateCorrupt", { value: true, enumerable: false });
            } catch (_) {
                def.__stateCorrupt = true;
            }
            return attachStateBase(def, rawStored, def, epoch);
        }
        const state = normalizeState(parsed);
        return attachStateBase(state, rawStored, state, epoch);
    }

    // status 备份警告由真实存储状态推导（同请求 _lastBackupFailed
    // 在新请求里恒为 false，是死代码）：备份存在但读不到/结构坏/
    // 超限才警告；备份尚不存在（首次保存前）不噪音警告。
    // 只做结构校验、不全量解密：status 是高频请求，旧实现每次把
    // 整份备份（≤400 KB）AES-GCM 解密 + JSON.parse 一遍。信封
    // 结构完整但 GCM 验签不过的备份要等 loadState 真正恢复时才
    // 暴露（那时主份已损坏、恢复失败会走损坏提示），status 不再
    // 为提前发现这一情形付全量解密成本。
    function stateBackupWarning() {
        if (core._lastBackupFailed) {
            return "本地备份写入失败（主数据已保存），如再损坏可能无法恢复";
        }
        if (!hasPersistentStore()) return "";
        const r = core.storeReadResult(core.STATE_BACKUP_KEY);
        if (!r.ok) return "本地恢复备份读取失败，如主数据损坏可能无法恢复";
        if (!r.value) return "";
        if (r.value.length > core.STATE_BACKUP_MAX_BYTES) {
            return "本地恢复备份已超限失效，如主数据损坏可能无法恢复";
        }
        const corrupt = "本地恢复备份已损坏，如主数据损坏可能无法恢复";
        if (r.value.indexOf("enc1:") !== 0) {
            // legacy 明文备份：只看 JSON 对象外形，不 parse 全文。
            const t = r.value.trim();
            return t.startsWith("{") && t.endsWith("}") ? "" : corrupt;
        }
        const parts = r.value.slice(5).split(".");
        if (parts.length !== 3) return corrupt;
        try {
            // nonce/tag 很小，解开看长度；密文段只验 base64 外形，
            // 不解码不解密。密钥缺失/损坏则备份必然不可恢复。
            if (
                !core.base64DecodeBytes(parts[0]).length ||
                !core.base64DecodeBytes(parts[1]).length ||
                !parts[2] ||
                !core.BASE64_RE.test(parts[2]) ||
                !core.stateEncryptionKey(false)
            )
                return corrupt;
        } catch (_) {
            return corrupt;
        }
        return "";
    }

    // 备份「存在且正常」的严格判定（saveState 跳写前置条件）：
    // 必须存在、未超限、且是结构完整的 enc1: 信封（legacy 明文
    // 备份不算正常，跳写会让它永远不被加密备份取代）。只验结构
    // 不解密，与 stateBackupWarning 同一成本级。
    function stateBackupPresentAndNormal() {
        if (!hasPersistentStore()) return false;
        const r = core.storeReadResult(core.STATE_BACKUP_KEY);
        if (!r.ok || !r.value || r.value.length > core.STATE_BACKUP_MAX_BYTES) return false;
        if (r.value.indexOf("enc1:") !== 0) return false;
        const parts = r.value.slice(5).split(".");
        if (parts.length !== 3) return false;
        try {
            return Boolean(
                core.base64DecodeBytes(parts[0]).length &&
                    core.base64DecodeBytes(parts[1]).length &&
                    parts[2] &&
                    core.BASE64_RE.test(parts[2]) &&
                    core.stateEncryptionKey(false),
            );
        } catch (_) {
            return false;
        }
    }

    function encryptedStoredLength(plain: unknown) {
        // enc1: + base64(nonce/tag/ciphertext)：密文字节约明文 UTF-8
        // 字节的 4/3，阈值必须按密文估算，不能按明文字符数。
        const bytes = core.utf8Bytes(plain).length;
        return 5 + Math.ceil((bytes + 28) / 3) * 4 + 8;
    }
    function pruneStateForSize(state: PersistedState, aggressive: unknown) {
        const countAccounts = () => {
            let n = 0;
            for (const gid of Object.keys(state.games || {})) {
                const gs = state.games[gid] as GameState;
                for (const ch of Object.keys(gs.accounts || {})) {
                    n += getChannelBucket(gs, ch).list.length;
                }
            }
            return n;
        };
        const accountsBefore = countAccounts();
        for (const gid of Object.keys(state.games || {})) {
            const gs = state.games[gid] as GameState;
            gs.pendingQr = {};
            // 容量压力先淘汰旧扫码缓存，再动渠道账号
            if (core.isPlainObject(gs.savedQrUsers)) {
                const keep = aggressive ? 0 : 1;
                const savedUsers = gs.savedQrUsers as Record<string, JsonObject>;
                const uids = Object.keys(savedUsers).sort(
                    (a, b) =>
                        Number((savedUsers[b] && savedUsers[b].createdAt) || 0) -
                        Number((savedUsers[a] && savedUsers[a].createdAt) || 0),
                );
                for (const uid of uids.slice(keep)) delete savedUsers[uid];
                const firstUid = Object.keys(gs.savedQrUsers)[0];
                gs.savedQrSauth = firstUid ? gs.savedQrUsers[firstUid] : null;
            }
            for (const ch of Object.keys(gs.accounts || {})) {
                const bucket = getChannelBucket(gs, ch);
                const active = bucket.list.find((e) => e.id === bucket.activeId);
                const rest = bucket.list
                    .filter((e) => e !== active)
                    .sort((a, b) => Number(b.cred.updatedAt || 0) - Number(a.cred.updatedAt || 0))
                    .slice(0, aggressive ? 0 : 2);
                if (aggressive) {
                    for (const e of bucket.list) {
                        if (Array.isArray(e.cred.subAccounts)) {
                            e.cred.subAccounts = e.cred.subAccounts.slice(0, 20);
                        }
                    }
                }
                persistChannelBucket(gs, ch, {
                    activeId: bucket.activeId,
                    list: (active ? [active] : []).concat(rest),
                });
            }
        }
        state.lastQrSauth = null;
        state.lastQrChannel = null;
        state.pendingBridgeQrByGame = {};
        if (aggressive) {
            state.pendingUcRecheck = null;
            state.pendingOppoWeb = null;
            state.pendingKuaishou = null;
            state.pending4399 = null;
            state.pendingVivo = null;
            state.lastBridgeSessionByGame = {};
        }
        const dropped = accountsBefore - countAccounts();
        if (dropped > 0) {
            // 容量修剪删账号必须显式：落盘警告供面板 status 展示，
            // 不静默删账号让用户以为凭证还在。
            state.pruneWarning =
                "本地存储空间不足，已修剪 " +
                dropped +
                " 个非活跃账号，请检查账号列表，缺失账号请重新登录";
            core._lastPruneWarning = state.pruneWarning;
            logWarn("[netease] pruneStateForSize dropped " + dropped + " account(s)");
        }
    }

    function saveState(state: PersistedState) {
        if (core.env.suppressStateWrites) return false;
        if (!hasPersistentStore() || !core.isPlainObject(state)) {
            core._lastSaveFailed = true;
            return false;
        }
        if (state.__stateCorrupt) {
            core._lastSaveFailed = true;
            logWarn("[netease] saveState refused: stored state corrupt, backup preserved");
            return false;
        }
        try {
            const base = state.__base;
            const currentEpoch = readStateEpoch();
            if (currentEpoch === null) {
                core._lastSaveFailed = true;
                logWarn("[netease] saveState refused: epoch read failed");
                return false;
            }
            if (!base || base.epoch === undefined || String(base.epoch) !== currentEpoch) {
                // 无 load 基线或代次已变（reset/import 已发生）：旧快照
                // 一律不写，防止复活已清除/已被覆盖的旧凭证。
                core._lastSaveFailed = true;
                logWarn("[netease] saveState refused: stale epoch (reset/import intervened)");
                return false;
            }
            let toWrite = normalizeState(core.cloneJson(state));
            let curUnchanged = typeof base.raw !== "string";
            if (typeof base.raw === "string") {
                // 保存前重读：load 后若被并发流程改过，以三方合并代替整表
                // 覆盖，避免回滚 token/账号/activeMode 或复活已删账号。
                const curResult = core.storeReadResult(core.STATE_KEY);
                if (!curResult.ok) {
                    core._lastSaveFailed = true;
                    logWarn("[netease] saveState refused: state read failed");
                    return false;
                }
                const curRaw = curResult.value;
                curUnchanged = (curRaw || "") === base.raw;
                if (!curUnchanged) {
                    let curParsed = null;
                    try {
                        curParsed = curRaw
                            ? JSON.parse(core.decryptStoredText(curRaw, core.STATE_KEY))
                            : null;
                    } catch (_) {
                        curParsed = null;
                    }
                    if (curRaw && !core.isPlainObject(curParsed) && state.__stateRecovered) {
                        // 已从备份恢复且主份仍是那份损坏数据：允许覆盖修复
                        curParsed = null;
                    } else if (curRaw && !core.isPlainObject(curParsed)) {
                        core._lastSaveFailed = true;
                        logWarn("[netease] saveState refused: current stored state corrupt");
                        return false;
                    }
                    if (!(state.__stateRecovered && curRaw && !curParsed)) {
                        const theirs = curParsed ? normalizeState(curParsed) : defaultState();
                        toWrite = normalizeState(
                            core.mergeState3(base.snapshot, toWrite, theirs) as Record<
                                string,
                                unknown
                            >,
                        );
                    }
                }
            }
            // 容量预算见 10-engine-config：state/backup 各 ≤400,000，
            // 提前修剪（256k 起丢非活跃账号、320k 起只留活跃账号），
            // 不要等逼近上限才发现存不下。
            let plain = JSON.stringify(toWrite);
            let plainStoredLen = encryptedStoredLength(plain);
            if (plainStoredLen > 256000) {
                pruneStateForSize(toWrite, false);
                plain = JSON.stringify(toWrite);
                plainStoredLen = encryptedStoredLength(plain);
            }
            if (plainStoredLen > 320000) {
                pruneStateForSize(toWrite, true);
                plain = JSON.stringify(toWrite);
                plainStoredLen = encryptedStoredLength(plain);
            }
            if (plainStoredLen > core.STATE_STORED_MAX_BYTES) {
                core._lastSaveFailed = true;
                logWarn(
                    "[netease] saveState refused: encrypted state " +
                        plainStoredLen +
                        " exceeds cap " +
                        core.STATE_STORED_MAX_BYTES,
                );
                return false;
            }
            // 无变化跳写：存储内容与本次要写的一致时，跳过加密 +
            // 主写 + 备份解密/再加密/写（每次保存原本 2 次写 +
            // 2 次加解密）。仅在并发重读确认 cur 未变、非恢复态、
            // 与 load 基线逐字一致、主份已是 enc1: 信封（legacy
            // 明文主份必须真写一次完成加密迁移）且备份存在正常
            // （备份缺失/损坏/明文时必须真写一次把备份补上）时
            // 成立；其余走原路径。
            if (
                curUnchanged &&
                base.raw &&
                base.raw.indexOf("enc1:") === 0 &&
                !state.__stateRecovered &&
                plain === JSON.stringify(base.snapshot) &&
                stateBackupPresentAndNormal()
            ) {
                core.syncStateInPlace(state, toWrite);
                core._lastSaveFailed = false;
                core._lastBackupFailed = false;
                return true;
            }
            const stored = core.encryptStoredText(plain, core.STATE_KEY);
            // 旧版遗留的超预算备份先删，释放配额给主保存（它本来也
            // 装不进 1 MiB scope，留着只会堵死后续写入）。
            try {
                const oldBackup = core.storeRead(core.STATE_BACKUP_KEY);
                if (oldBackup && oldBackup.length > core.STATE_BACKUP_MAX_BYTES) {
                    core.storeWrite("", core.STATE_BACKUP_KEY);
                    logWarn(
                        "[netease] oversized legacy state backup dropped (" +
                            oldBackup.length +
                            " > " +
                            core.STATE_BACKUP_MAX_BYTES +
                            ")",
                    );
                }
            } catch (_) {}
            const prevResult = core.storeReadResult(core.STATE_KEY);
            if (!prevResult.ok) {
                core._lastSaveFailed = true;
                logWarn("[netease] saveState refused: state re-read failed");
                return false;
            }
            const prevRaw = prevResult.value;
            const ok = core.storeWrite(stored, core.STATE_KEY);
            if (!ok) {
                core._lastSaveFailed = true;
                logWarn("[netease] saveState write failed");
                return false;
            }
            // 备份在主保存成功之后写上一份完好状态（加密、独立 AAD）：
            // 备份失败绝不堵主保存、绝不把本次保存报成失败，只记日志
            // 可观测（_lastBackupFailed 供同请求内诊断）。主份损坏时
            // loadState 靠它恢复；备份是上一份而非当前份，崩溃窗口内
            // 最多回退一次保存，不丢全部凭据。
            core._lastBackupFailed = false;
            try {
                if (prevRaw && prevRaw !== stored) {
                    if (prevRaw.length > core.STATE_BACKUP_MAX_BYTES) {
                        core._lastBackupFailed = true;
                        logWarn(
                            "[netease] state backup skipped: previous state " +
                                prevRaw.length +
                                " exceeds backup cap " +
                                core.STATE_BACKUP_MAX_BYTES +
                                " (main save ok)",
                        );
                    } else {
                        const prevPlain = core.decryptStoredText(prevRaw, core.STATE_KEY);
                        if (core.isPlainObject(JSON.parse(prevPlain))) {
                            const backupStored = core.encryptStoredText(
                                prevPlain,
                                core.STATE_BACKUP_KEY,
                            );
                            if (
                                backupStored.length > core.STATE_BACKUP_MAX_BYTES ||
                                !core.storeWrite(backupStored, core.STATE_BACKUP_KEY)
                            ) {
                                core._lastBackupFailed = true;
                                logWarn("[netease] state backup write failed (main save ok)");
                            }
                        }
                    }
                }
            } catch (err) {
                core._lastBackupFailed = true;
                logWarn(
                    "[netease] state backup failed (main save ok): " +
                        String(
                            err && typeof err === "object" && "message" in err && err.message
                                ? err.message
                                : err,
                        ),
                );
            }
            core.syncStateInPlace(state, toWrite);
            try {
                delete state.__stateRecovered;
            } catch (_) {}
            attachStateBase(state, stored, toWrite);
            core._lastSaveFailed = false;
            return true;
        } catch (err) {
            core._lastSaveFailed = true;
            logWarn(
                "[netease] saveState exception: " +
                    String(
                        err && typeof err === "object" && "message" in err && err.message
                            ? err.message
                            : err,
                    ),
            );
            return false;
        }
    }

    function writeTransientSlot(key: unknown, valueObj: unknown) {
        if (!hasPersistentStore() || core.env.suppressStateWrites) return false;
        // 代次校验：reset/import 后旧引擎实例不得再写 plan/bridge
        // 短时凭据复活已清除的登录状态。
        const currentEpoch = readStateEpoch();
        if (currentEpoch === null || currentEpoch !== core._engineEpoch) {
            logWarn("[netease] transient slot refused: stale epoch");
            return false;
        }
        try {
            const plain = JSON.stringify(valueObj);
            if (encryptedStoredLength(plain) > core.TRANSIENT_SLOT_MAX_BYTES) {
                logWarn(
                    "[netease] transient slot refused: encrypted size " +
                        encryptedStoredLength(plain) +
                        " exceeds cap " +
                        core.TRANSIENT_SLOT_MAX_BYTES,
                );
                return false;
            }
            const ok = core.writeStoredText(key, plain);
            // 登记到 aux 索引：reset 能清掉、过期能回收（plan 实际 TTL
            // 120 秒、bridge 15 秒，索引过期时间只是清理期限，取 10 分钟）。
            if (ok) core.auxRegister("transient", key, Date.now() + 600000);
            return ok;
        } catch (_) {
            return false;
        }
    }

    function clearTransientSlot(key: unknown) {
        if (!hasPersistentStore() || core.env.suppressStateWrites) return;
        try {
            core.storeWrite("", key);
        } catch (_) {}
    }

    // 区分 store 读失败（ok=false，写入方必须拒绝覆盖）与槽不存在/
    // 密文损坏（ok=true, raw=null，可按无槽处理或覆盖修复）。
    function readTransientSlotResult(key: unknown) {
        if (!hasPersistentStore()) return { ok: false, raw: null };
        const r = core.storeReadResult(key);
        if (!r.ok) return { ok: false, raw: null };
        if (!r.value) return { ok: true, raw: null };
        try {
            return { ok: true, raw: core.decryptStoredText(r.value, key) };
        } catch (_) {
            return { ok: true, raw: null };
        }
    }
    function readTransientSlot(key: unknown) {
        return readTransientSlotResult(key).raw;
    }

    function consumeTransientSlot(key: unknown) {
        const raw = readTransientSlot(key);
        if (raw) clearTransientSlot(key);
        return typeof raw === "string" && raw.length > 0 ? raw : null;
    }
    return {
        PRUNE_WARNING_MSG,
        _trackedStates,
        attachStateBase,
        bumpStateEpoch,
        clearChannelCreds,
        clearTransientSlot,
        consumeTransientSlot,
        credFieldTooLarge,
        defaultState,
        deriveChannelAccountId,
        encryptedStoredLength,
        extractChannelUid,
        findChannelCredById,
        freshAgeMs,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getModesForGame,
        hasPersistentStore,
        isDangerousKey,
        loadState,
        makeEmptyGameState,
        normalizeState,
        pendingFresh,
        persistChannelBucket,
        pruneStateForSize,
        readStateEpoch,
        readTransientSlot,
        readTransientSlotResult,
        refreshTrackedStates,
        removeChannelAccount,
        resolveGameId,
        saveChannelCred,
        saveState,
        selectChannelAccount,
        stateBackupPresentAndNormal,
        stateBackupWarning,
        trackState,
        writeTransientSlot,
    };
}
