import type { EngineCore, PersistedState } from "../types";
export function createCoreStateBackup(core: EngineCore) {
    // ── 导出 / 导入备份（用户口令加密）────────────────────────────
    // 删除模块会连同规则集 store 一起清除全部凭证（Anywhere 设计），
    // 换机/删重装前靠这里导出：state 经 PBKDF2-HMAC-SHA256 派生密钥
    // + AES-256-GCM 加密成一段 JSON 文本，用户自行保存。备份等同全部
    // 账号凭证：口令忘记无法恢复，绝不能明文导出。只备份持久数据
    // （游戏/模式/账号/设备/设置），在途 pending、sauth plan、bridge
    // 会话等短时状态不进备份，导入时一并清掉旧的防串话。
    const BACKUP_MAGIC = "netease-anywhere-backup";
    const BACKUP_VERSION = 1;
    // 迭代数按真机实测收敛：310000 轮 × 每轮两次原生桥调用在真机
    // 超过面板 28 秒超时（2026-12-29 实测「生成备份请求超时」）。
    // 改走原生 hmacSHA256（每轮一次桥调用）+ 100000 轮，强度仍足够
    // 抵御离线猜测（口令至少 8 位），耗时降到原来的约十分之一。
    // 导入按信封里的 iterations 派生（上限见下）。
    const BACKUP_KDF_ITERATIONS = 100000;
    // 导入 iterations 上限 200000：信封里的轮数由备份文本决定，
    // 不设上限时一份伪造/旧高轮数备份就能让导入在真机上跑到
    // 面板超时（310000 轮已实测超时）。超限直接 backup_invalid，
    // 不先派生再失败。当前导出 100000 轮，余量一倍。
    const BACKUP_KDF_MAX_ITERATIONS = 200000;
    const BACKUP_MAX_TEXT_CHARS = 1100000;
    function nativeHmacSha256Available() {
        return (
            typeof Anywhere === "object" &&
            Anywhere &&
            Anywhere.crypto &&
            typeof Anywhere.crypto.hmacSHA256 === "function"
        );
    }
    function backupKdfAvailable() {
        // 只认原生 hmacSHA256：sha256-only 回退每轮两次桥调用，
        // 100000 轮在真机仍可能超时，且无明确报错。无原生 HMAC
        // 直接 fail-closed 报 backup_crypto_unavailable。
        return nativeHmacSha256Available();
    }
    function pbkdf2Sha256(password: unknown, saltBytes: Uint8Array, iterations: number) {
        if (!nativeHmacSha256Available()) {
            throw new Error("backup_crypto_unavailable");
        }
        const pw = core.utf8Bytes(String(password));
        const first = new Uint8Array(saltBytes.length + 4);
        first.set(saltBytes);
        first[first.length - 1] = 1;
        const out = new Uint8Array(32);
        // 每轮一次原生 hmacSHA256 桥调用，零 JS 数组拼装。
        let u = Anywhere.crypto.hmacSHA256(pw, first);
        if (!u || u.length !== 32) throw new Error("backup_crypto_unavailable");
        out.set(u);
        for (let i = 1; i < iterations; i++) {
            u = Anywhere.crypto.hmacSHA256(pw, u);
            if (!u || u.length !== 32) throw new Error("backup_crypto_unavailable");
            for (let j = 0; j < 32; j++) out[j] ^= u[j];
        }
        return Array.from(out);
    }
    function backupAad(iterations: unknown, saltB64: unknown) {
        // 头字段绑进 AAD：改 iterations/salt 降强度会直接验签失败。
        return (
            BACKUP_MAGIC +
            "|v" +
            BACKUP_VERSION +
            "|PBKDF2-HMAC-SHA256|" +
            iterations +
            "|" +
            saltB64 +
            "|AES-256-GCM"
        );
    }
    function sanitizeStateForBackup(state: unknown) {
        const clean = core.normalizeState(core.cloneJson(state));
        for (const gid of Object.keys(clean.games)) clean.games[gid].pendingQr = {};
        clean.pendingBridgeQrByGame = {};
        clean.pendingOppoWeb = null;
        clean.pendingUcRecheck = null;
        clean.pendingKuaishou = null;
        clean.pending4399 = null;
        clean.pendingVivo = null;
        clean.lastBridgeSessionByGame = {};
        clean.lastQrSauth = null;
        clean.lastQrChannel = null;
        return clean;
    }
    function countBackupAccounts(state: PersistedState) {
        let n = 0;
        for (const gid of Object.keys(state.games || {})) {
            const gs = state.games[gid];
            for (const ch of Object.keys(gs.accounts || {})) {
                const bucket = core.getChannelBucket(gs, ch);
                n += bucket.list.length;
            }
        }
        return n;
    }
    function exportBackup(state: Record<string, unknown>, password: unknown) {
        const pw = typeof password === "string" ? password : "";
        if (pw.length < 8) return { ok: false, error: "backup_password_too_short" };
        if (pw.length > 256) return { ok: false, error: "backup_password_too_long" };
        if (!core.isPlainObject(state) || state.__stateCorrupt) {
            return { ok: false, error: "backup_state_corrupt" };
        }
        if (!core.aesGcmAvailable() || !backupKdfAvailable()) {
            return { ok: false, error: "backup_crypto_unavailable" };
        }
        try {
            core._lastPruneWarning = "";
            const clean = sanitizeStateForBackup(state);
            const exportWarning = core._lastPruneWarning;
            const exportedAt = Date.now();
            const inner = JSON.stringify({
                magic: BACKUP_MAGIC,
                version: BACKUP_VERSION,
                exportedAt,
                appVersion: core.SCRIPT_VERSION,
                state: clean,
            });
            const salt = core.secureRandomBytes(16);
            const saltB64 = core.base64EncodeBytes(salt);
            const key = pbkdf2Sha256(pw, salt, BACKUP_KDF_ITERATIONS);
            const enc = core.aesGcmEncryptWithKey(
                inner,
                key,
                backupAad(BACKUP_KDF_ITERATIONS, saltB64),
            );
            const backup = JSON.stringify({
                magic: BACKUP_MAGIC,
                version: BACKUP_VERSION,
                createdAt: exportedAt,
                kdf: "PBKDF2-HMAC-SHA256",
                iterations: BACKUP_KDF_ITERATIONS,
                salt: saltB64,
                cipher: "AES-256-GCM",
                nonce: core.base64EncodeBytes(enc.nonce),
                tag: core.base64EncodeBytes(enc.tag),
                ciphertext: core.base64EncodeBytes(enc.ciphertext),
            });
            return {
                ok: true,
                backup,
                accountCount: countBackupAccounts(clean),
                exportedAt,
                warning: exportWarning,
            };
        } catch (err) {
            return {
                ok: false,
                error:
                    err &&
                    typeof err === "object" &&
                    "message" in err &&
                    err.message === "backup_crypto_unavailable"
                        ? "backup_crypto_unavailable"
                        : "backup_export_failed",
            };
        }
    }
    function clearAuxAndTransientKeys() {
        let failed = 0;
        const clear = (k: unknown) => {
            if (!core.storeWrite("", k)) failed++;
        };
        const seen = Object.create(null);
        const auxKeys: string[] = [];
        const idx = core.readAuxIndex();
        if (core._auxIndexReadFailed) failed++; // 索引读不到：已知键照清，未知登记如实报失败
        for (const kind of Object.keys(idx)) {
            for (const e of idx[kind]) {
                if (!core.isAuxKeyAllowed(kind, e[0])) continue;
                if (!seen[e[0]]) {
                    seen[e[0]] = 1;
                    auxKeys.push(e[0]);
                }
            }
        }
        for (const gid of Object.keys(core.GAMES)) clear(core.SAUTH_PLAN_PREFIX + gid);
        clear(core.BRIDGE_EXCHANGE_KEY);
        for (const k of auxKeys) clear(k);
        clear(core.AUX_INDEX_KEY);
        const idxVerify = core.storeReadResult(core.AUX_INDEX_KEY);
        if (!idxVerify.ok || idxVerify.value) failed++;
        return failed;
    }
    function importBackup(backupText: string, password: unknown) {
        const pw = typeof password === "string" ? password : "";
        if (!pw || pw.length > 256) return { ok: false, error: "backup_password_invalid" };
        const text = typeof backupText === "string" ? backupText.trim() : "";
        if (!text || text.length > BACKUP_MAX_TEXT_CHARS) {
            return { ok: false, error: "backup_invalid" };
        }
        if (!core.hasPersistentStore()) return { ok: false, error: "backup_import_failed" };
        if (!core.aesGcmAvailable() || !backupKdfAvailable()) {
            return { ok: false, error: "backup_crypto_unavailable" };
        }
        const envObj = core.safeJsonParse(text, null);
        if (
            !core.isPlainObject(envObj) ||
            envObj.magic !== BACKUP_MAGIC ||
            envObj.version !== BACKUP_VERSION ||
            envObj.kdf !== "PBKDF2-HMAC-SHA256" ||
            envObj.cipher !== "AES-256-GCM" ||
            typeof envObj.iterations !== "number" ||
            !Number.isInteger(envObj.iterations) ||
            envObj.iterations < 50000 ||
            envObj.iterations > BACKUP_KDF_MAX_ITERATIONS ||
            typeof envObj.salt !== "string" ||
            typeof envObj.nonce !== "string" ||
            typeof envObj.tag !== "string" ||
            typeof envObj.ciphertext !== "string"
        ) {
            return { ok: false, error: "backup_invalid" };
        }
        let inner: unknown = null;
        try {
            const salt = core.base64DecodeBytes(envObj.salt);
            const nonce = core.base64DecodeBytes(envObj.nonce);
            const tag = core.base64DecodeBytes(envObj.tag);
            const ciphertext = core.base64DecodeBytes(envObj.ciphertext);
            if (
                salt.length !== 16 ||
                nonce.length !== 12 ||
                tag.length !== 16 ||
                ciphertext.length === 0 ||
                ciphertext.length > 900000
            ) {
                return { ok: false, error: "backup_invalid" };
            }
            const key = pbkdf2Sha256(pw, salt, envObj.iterations);
            const plainBytes = Anywhere.crypto.aesGCM.decrypt({
                key: new Uint8Array(key),
                nonce,
                tag,
                ciphertext,
                aad: core.utf8Bytes(backupAad(envObj.iterations, envObj.salt)),
            });
            inner = core.safeJsonParse(core.bytesToUtf8(plainBytes), null);
        } catch (_) {
            // 口令错与备份损坏在 GCM 下不可区分，统一报错不泄漏细节。
            return { ok: false, error: "backup_password_or_corrupt" };
        }
        if (
            !core.isPlainObject(inner) ||
            inner.magic !== BACKUP_MAGIC ||
            inner.version !== BACKUP_VERSION ||
            !core.isPlainObject(inner.state)
        ) {
            return { ok: false, error: "backup_invalid" };
        }
        // 导入即整表覆盖（含坏 state/坏密钥恢复）：不走 saveState 的
        // 三方合并与损坏拒绝，旧在途状态全部清掉。写入失败尽力回滚
        // 旧主份/备份/密钥，不留半新半旧。
        core._lastPruneWarning = "";
        let clean = sanitizeStateForBackup(inner.state);
        let plain = JSON.stringify(clean);
        if (core.encryptedStoredLength(plain) > 256000) {
            core.pruneStateForSize(clean, false);
            clean = sanitizeStateForBackup(clean);
            plain = JSON.stringify(clean);
        }
        if (core.encryptedStoredLength(plain) > 320000) {
            core.pruneStateForSize(clean, true);
            clean = sanitizeStateForBackup(clean);
            plain = JSON.stringify(clean);
        }
        if (core.encryptedStoredLength(plain) > core.STATE_STORED_MAX_BYTES) {
            return { ok: false, error: "backup_too_large" };
        }
        const importWarning = core._lastPruneWarning;
        const accountCount = countBackupAccounts(clean);
        const oldStateResult = core.storeReadResult(core.STATE_KEY);
        const oldBackupResult = core.storeReadResult(core.STATE_BACKUP_KEY);
        const oldKeyResult = core.storeReadResult(core.STATE_ENC_KEY);
        if (!oldStateResult.ok || !oldBackupResult.ok || !oldKeyResult.ok) {
            // 旧数据读失败时不覆盖：无法可靠回滚就 fail-closed。
            return { ok: false, error: "backup_import_failed" };
        }
        const oldRaw = oldStateResult.value;
        const oldBackupRaw = oldBackupResult.value;
        const oldKeyRaw = oldKeyResult.value;
        // 先递增代次：在途旧快照此后保存一律被拒，导入整表覆盖
        // 不与旧账号三方合并。递增失败则不做任何写入。
        if (!core.bumpStateEpoch()) return { ok: false, error: "backup_import_failed" };
        // 密钥只认刚复读的 oldKeyRaw 直解，绝不走实例密钥缓存：
        // 缓存可能与 store 现值不一致（并发换钥/缓存先于外部写入
        // 填充），拿缓存钥加密而 store 里是另一把钥，导入后整表
        // 不可读。oldKeyRaw 缺失/损坏才生成新钥覆盖。缓存一并
        // 失效，下方 loadState 复读校验按 store 现值取钥。
        core._stateKeyCache = null;
        let key: Uint8Array | null = null;
        if (oldKeyRaw) {
            try {
                const decoded = core.base64DecodeBytes(oldKeyRaw);
                if (decoded.length === 32) key = decoded;
            } catch (_) {
                key = null;
            }
        }
        let newKey: Uint8Array | null = null;
        if (!key) {
            newKey = core.secureRandomBytes(32);
            key = newKey;
        }
        let stored: string = "",
            backupStored: string = "";
        try {
            stored = core.encryptTextWithKey(plain, key, core.STATE_KEY);
            backupStored = core.encryptTextWithKey(plain, key, core.STATE_BACKUP_KEY);
        } catch (_) {
            return { ok: false, error: "backup_import_failed" };
        }
        const rollback = () => {
            // 回滚后逐键复读确认与旧值一致；复读不一致如实报
            // rollback_failed，不假装已恢复旧数据。
            let ok = true;
            const restore = (key: unknown, oldValue: unknown) => {
                if (!core.storeWrite(oldValue || "", key)) ok = false;
                const verify = core.storeReadResult(key);
                if (!verify.ok || (verify.value || "") !== (oldValue || "")) ok = false;
            };
            restore(core.STATE_ENC_KEY, oldKeyRaw);
            restore(core.STATE_KEY, oldRaw);
            restore(core.STATE_BACKUP_KEY, oldBackupRaw);
            return ok;
        };
        const rollbackResult = () =>
            rollback()
                ? { ok: false, error: "backup_import_failed" }
                : { ok: false, error: "backup_import_rollback_failed" };
        if (newKey && !core.storeWrite(core.base64EncodeBytes(newKey), core.STATE_ENC_KEY)) {
            return rollbackResult();
        }
        if (!core.storeWrite(stored, core.STATE_KEY)) {
            return rollbackResult();
        }
        let backupWarning = "";
        if (
            backupStored.length > core.STATE_BACKUP_MAX_BYTES ||
            !core.storeWrite(backupStored, core.STATE_BACKUP_KEY)
        ) {
            // 旧备份可能配旧密钥，写不进就清掉，绝不留不可读备份冒充恢复点。
            core.storeWrite("", core.STATE_BACKUP_KEY);
            backupWarning = "本地恢复备份写入失败（导入已完成）";
            core._lastBackupFailed = true;
        } else {
            core._lastBackupFailed = false;
        }
        const auxFailed = clearAuxAndTransientKeys();
        const fresh = core.loadState();
        if (
            fresh.__stateCorrupt ||
            fresh.__stateRecovered ||
            countBackupAccounts(fresh) !== accountCount
        ) {
            return rollbackResult();
        }
        core._lastSaveFailed = false;
        const warnings = [
            backupWarning,
            importWarning,
            auxFailed ? "部分旧登录临时状态清理失败，请重启 Anywhere 后检查" : "",
        ]
            .filter(Boolean)
            .join("；");
        return {
            ok: true,
            accountCount,
            exportedAt: Number(inner.exportedAt || 0),
            backupWarning: warnings,
            warning: warnings,
        };
    }

    // 清除全部登录数据（面板 reset）：state、备份、加密密钥、面板
    // token、6 个游戏的 sauth plan 槽、bridge exchange 槽，以及 aux
    // 索引登记的全部 rate/once/claim/transient 键。主份/备份先清且
    // 复读确认，失败则不动密钥（保留可恢复性）并报错可重试；其余
    // 键清失败计数上报，不假成功。坏密钥/坏 state 死锁靠此解除：
    // 密钥与密文一起清掉，下次保存重新建钥。
    function resetAllStoredData() {
        if (!core.hasPersistentStore()) return { ok: false, failed: 1 };
        // 先递增代次再清除：在途操作此后保存/transient 写入一律被拒，
        // 不会把刚清掉的旧凭证复活。递增失败则不动任何数据。
        if (!core.bumpStateEpoch()) return { ok: false, failed: 1 };
        let failed = 0;
        const clear = (k: unknown) => {
            if (!core.storeWrite("", k)) failed++;
        };
        const verifyCleared = (k: unknown) => {
            const r = core.storeReadResult(k);
            if (!r.ok || r.value) failed++;
        };
        clear(core.STATE_KEY);
        clear(core.STATE_BACKUP_KEY);
        verifyCleared(core.STATE_KEY);
        verifyCleared(core.STATE_BACKUP_KEY);
        if (failed) return { ok: false, failed };
        failed += clearAuxAndTransientKeys();
        clear(core.STATE_ENC_KEY);
        clear(core.PANEL_TOKEN_KEY);
        verifyCleared(core.STATE_ENC_KEY);
        verifyCleared(core.PANEL_TOKEN_KEY);
        return { ok: failed === 0, failed };
    }
    return {
        BACKUP_KDF_ITERATIONS,
        BACKUP_KDF_MAX_ITERATIONS,
        BACKUP_MAGIC,
        BACKUP_MAX_TEXT_CHARS,
        BACKUP_VERSION,
        backupAad,
        backupKdfAvailable,
        clearAuxAndTransientKeys,
        countBackupAccounts,
        exportBackup,
        importBackup,
        nativeHmacSha256Available,
        pbkdf2Sha256,
        resetAllStoredData,
        sanitizeStateForBackup,
    };
}
