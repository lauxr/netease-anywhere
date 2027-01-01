import type { ChannelState } from "../channels/types";
import { asFields, type JsonObject, type ServiceCtx } from "./types";
export function createChannelVerify(deps: ServiceCtx) {
    const {
        STATE_KEY,
        attachStateBase,
        channelTraits,
        clearPrepareTransient,
        cloneJson,
        consumePrepareTransient,
        decryptStoredText,
        deepEqualJson,
        errLooksTransient,
        findChannelCredById,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGameState,
        isPlainObject,
        normalizeState,
        persistChannelBucket,
        resolveGameId,
        saveState,
        singleFlight,
        storeRead,
        syncStateInPlace,
        withIoRecorder,
    } = deps;

    function isLiveRefreshDiag(channelId: string, diag: unknown) {
        const d = String(diag || "");
        return (
            Boolean(d) && d !== "cached" && !d.endsWith("_cached") && d.indexOf("unverified") === -1
        );
    }
    // 续期被明确拒绝但会话 token 未被直接证伪、本地未过期时 prepare
    // 降级返回的 diag：可登录，但 verify 不冒充 valid（H2/M4）。
    function isExplicitCachedDiag(diag: unknown) {
        return String(diag || "") === "cached_unverified_explicit";
    }
    function credProvenValid(channelId: string, cred: unknown) {
        if (!isPlainObject(cred)) return false;
        const traits = channelTraits(channelId);
        return traits && traits.provenValid
            ? traits.provenValid(cred, Math.floor(Date.now() / 1000))
            : false;
    }

    const VERIFY_TOKEN_FIELDS = [
        "accessToken",
        "refreshToken",
        "state",
        "accessKey",
        "serviceToken",
        "unionToken",
        "openToken",
        "cookies",
        "atk",
        "rtk",
        "atkExpire",
        "issuedAt",
        "sid",
        "sidExpireTime",
        "serviceTicket",
        "gameToken",
        "gameTokenExpireAt",
        "loginResp",
        "secondaryTokenMap",
        "expires",
        "expiredTime",
        "m233AccessToken",
        "m233RefreshToken",
        "m233AccessTokenExpire",
        "m233CombineToken",
        "m233SessionId",
        "updatedAt",
        // identity 字段纳入保留集（H4）：与 token 同源保留，避免旧
        // identity 配新 token 的 Franken-cred；identity 真变化时下方
        // 整 cred 保留，不做字段拼接。
        "uid",
        "openid",
        "openId",
        "userId",
        "accountId",
        "passportKey",
        "gameId",
        "m233Uuid",
        "subOpenId",
        "chosenAccountId",
        "siteId",
        "lastTicket",
        "lastGameAuth",
        "certificated",
        "adult",
        "realnameType",
    ];
    function credIdentitySignature(cred: unknown) {
        if (!isPlainObject(cred)) return "";
        const lr = isPlainObject(cred.loginResp) ? cred.loginResp : {};
        const ut = isPlainObject(cred.unionToken) ? cred.unionToken : {};
        return [
            cred.uid,
            cred.openid,
            cred.openId,
            cred.userId,
            cred.accountId,
            cred.passportKey,
            cred.gameId,
            cred.m233Uuid,
            cred.subOpenId,
            cred.chosenAccountId,
            lr.ssoid,
            ut.openId,
        ]
            .map((v) => String(v || ""))
            .join("\n");
    }
    // verify 无副作用：快照恢复模式/账号选择/pending/昵称/小号列表，
    // 只保留同一账号的 token 轮换字段（不落盘轮换 token 会使旧 token 失效）。
    // 返回 true 表示恢复已落盘（或无需恢复）；false 表示保存失败，
    // 调用方须映射为 network_error，不报 expired/valid（H4/H5）。
    function restoreAfterVerify(
        state: unknown,
        snapshot: unknown,
        gid: string,
        ch: string,
        accountId: unknown,
    ) {
        try {
            const curGs = getGameState(state, gid);
            const curCred = accountId ? findChannelCredById(curGs, ch, accountId) : null;
            const curActiveCred = getChannelCred(curGs, ch);
            const restored = normalizeState(cloneJson(snapshot));
            const rGs = getGameState(restored, gid);
            // device/si 不回滚（H4）：verify 期间生成/轮换的设备标识
            // （含 UC si/密钥、OPPO deviceId）保留 verify 后的版本，
            // 否则下次 prepare 又换一台「新设备」。
            if (isPlainObject(curGs.devices)) {
                rGs.devices = cloneJson(curGs.devices);
            }
            const snapCred = accountId ? findChannelCredById(rGs, ch, accountId) : null;
            const identityChanged =
                Boolean(snapCred && curActiveCred) &&
                credIdentitySignature(snapCred) !== credIdentitySignature(curActiveCred);
            if (identityChanged) {
                // identity 已变化：整 bucket 保留 verify 后的凭据与选择，
                // 绝不把新 token 拼到旧 identity 上（Franken-cred）。
                persistChannelBucket(rGs, ch, getChannelBucket(curGs, ch));
            } else if (curCred && accountId && snapCred) {
                const merged = cloneJson(snapCred);
                for (const f of VERIFY_TOKEN_FIELDS) {
                    if (curCred[f] !== undefined) merged[f] = cloneJson(curCred[f]);
                }
                const bucket = getChannelBucket(rGs, ch);
                const idx = bucket.list.findIndex((e) => asFields(e).id === accountId);
                if (idx >= 0)
                    bucket.list[idx] = { id: String(accountId), cred: merged as JsonObject };
                persistChannelBucket(rGs, ch, bucket);
            }
            if (!deepEqualJson(restored, normalizeState(cloneJson(state)))) {
                // 以 verify 执行后状态为三方合并 base：恢复的字段
                // （ours 相对 base 的改动）胜过存储中的 verify 副作用，
                // 并发流程的改动（theirs 相对 base）则保留。
                const verifyCur = normalizeState(cloneJson(state));
                const curRaw = storeRead(STATE_KEY) || "";
                // base.raw 必须与 base.snapshot 对应：curRaw 解出的
                // 存储状态与 verifyCur 不一致时（并发流程已改存储，
                // 或 verify 副作用未落盘、存储仍是旧份），若仍挂
                // curRaw，saveState 会判 cur 未变而整表覆盖、架空
                // 三方合并。此时挂哨兵 raw 强制 saveState 重读存储
                // 并 mergeState3(verifyCur, restored, 存储现值)。
                let curMatchesBase = false;
                try {
                    const curParsed = curRaw
                        ? JSON.parse(decryptStoredText(curRaw, STATE_KEY))
                        : null;
                    curMatchesBase =
                        isPlainObject(curParsed) &&
                        deepEqualJson(normalizeState(curParsed), verifyCur);
                } catch (_) {
                    curMatchesBase = false;
                }
                syncStateInPlace(state, restored);
                attachStateBase(
                    state,
                    curMatchesBase ? curRaw : "__restore_after_verify_merge__",
                    verifyCur,
                );
                if (!saveState(state)) {
                    deps._lastSaveFailed = true;
                    return false;
                }
            }
            return true;
        } catch (_) {
            deps._lastSaveFailed = true;
            return false;
        }
    }

    // prepare 统一分发 + 跨上下文 claim：refresh token 并发轮换互斥
    // （verify 与 uni_sauth、并发 sauth 之间），busy 时返回 {busy:true}。
    async function prepareChannelSession(
        state: unknown,
        gid: string,
        ch: string,
        forceRefresh: unknown,
    ) {
        return singleFlight("prepare:" + gid + ":" + ch, async () => {
            deps._lastSaveFailed = false;
            clearPrepareTransient(gid, ch);
            let session: JsonObject | null = null;
            const traits = channelTraits(ch);
            if (traits)
                session = (await traits.prepare(
                    state as ChannelState,
                    gid,
                    Boolean(forceRefresh),
                )) as JsonObject | null;
            if (session && deps._lastSaveFailed) {
                // token 可能已轮换但未落盘：不拿未持久化会话登录
                return { busy: false, saveFailed: true };
            }
            return session;
        });
    }

    async function verifyChannelSession(state: unknown, gameId: string, channelId: string) {
        const gid = resolveGameId(gameId);
        const ch = String(channelId || "").trim();
        const cfg = getChannelCfg(gid, ch);
        if (!cfg) return { ok: false, error: "当前游戏未配置该渠道" };
        const gs = getGameState(state, gid);
        const bucket = getChannelBucket(gs, ch);
        const cred = getChannelCred(gs, ch);
        if (!cred) return { ok: false, error: "该渠道尚未登录" };
        const accountId = bucket.activeId || "";
        const snapshot = cloneJson(state);
        const verifyTrait = channelTraits(ch);
        if (verifyTrait && verifyTrait.verify) {
            const r = (await verifyTrait.verify(state as ChannelState, gid)) as JsonObject;
            const restoredOk = restoreAfterVerify(state, snapshot, gid, ch, accountId);
            if (!restoredOk) {
                return {
                    ok: true,
                    status: "network_error",
                    channel: ch,
                    accountId,
                    message: "凭证保存失败，请稍后重试",
                };
            }
            r.channel = ch;
            r.accountId = accountId;
            return r;
        }
        return withIoRecorder(async (io) => {
            let session: JsonObject | null = null;
            let prepareBusy = false;
            let prepareSaveFailed = false;
            let prepareErr: unknown = null;
            try {
                session = (await prepareChannelSession(state, gid, ch, true)) as JsonObject | null;
                if (session && session.busy) {
                    prepareBusy = true;
                    session = null;
                } else if (session && session.saveFailed) {
                    prepareSaveFailed = true;
                    session = null;
                }
            } catch (err) {
                prepareErr = err;
                session = null;
            }
            if (deps._lastSaveFailed) prepareSaveFailed = true;
            const diag = String((session && session.diag) || "");
            const explicitCached = Boolean(session) && isExplicitCachedDiag(diag);
            const transientFallback = Boolean(session) && diag === "cached_unverified";
            const liveVerified =
                Boolean(session) &&
                !explicitCached &&
                (isLiveRefreshDiag(ch, diag) || credProvenValid(ch, cred));
            const restoredOk = restoreAfterVerify(state, snapshot, gid, ch, accountId);
            // busy/saveFailed/恢复保存失败/瞬时故障一律 network_error，
            // 不报 expired（H5）；保存失败时也不报 valid（轮换 token
            // 可能未落盘）。
            if (!restoredOk || prepareSaveFailed) {
                return {
                    ok: true,
                    status: "network_error",
                    channel: ch,
                    accountId,
                    message: "凭证保存失败，请稍后重试",
                };
            }
            if (prepareBusy) {
                return {
                    ok: true,
                    status: "network_error",
                    channel: ch,
                    accountId,
                    message: "渠道登录正在进行中，请稍候重试",
                };
            }
            if (liveVerified) {
                const latest = getChannelCred(gs, ch) || cred;
                const nick = String((latest && latest.nick) || "").trim();
                // 文案按 diag 如实区分（L5）：只有真续期才说「已自动
                // 续期」，活验/签名成功只说凭证有效。
                const renewed = /rt_ok|refreshed|renew|st_ok|state_ok/.test(diag);
                return {
                    ok: true,
                    status: "valid",
                    channel: ch,
                    accountId,
                    nick,
                    diag,
                    message: renewed
                        ? "凭证有效，已自动续期"
                        : isLiveRefreshDiag(ch, diag)
                          ? "凭证有效"
                          : "凭证有效（有效期内）",
                };
            }
            if (explicitCached) {
                return {
                    ok: true,
                    status: "network_error",
                    channel: ch,
                    accountId,
                    diag,
                    message: "渠道续期被拒绝，本地凭据未过期，请稍后重试或重新登录",
                };
            }
            if (
                transientFallback ||
                consumePrepareTransient(gid, ch) ||
                (prepareErr && errLooksTransient(prepareErr)) ||
                (io.httpResponses === 0 && io.ioErrors > 0)
            ) {
                return {
                    ok: true,
                    status: "network_error",
                    channel: ch,
                    accountId,
                    message: "渠道服务暂时不可用，本地凭据未过期，请稍后重试",
                };
            }
            return {
                ok: true,
                status: "expired",
                channel: ch,
                accountId,
                message: "凭证已过期或失效，请重新登录",
            };
        });
    }

    return { verifyChannelSession, prepareChannelSession };
}
