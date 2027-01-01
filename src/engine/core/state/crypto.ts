import type { EngineCore } from "../types";
export function createCoreStateCrypto(core: EngineCore) {
    // ── 凭据落盘加密（AES-GCM，密钥与密文分键存放）──────────────
    // state / transient slot（sauth plan、bridge exchange）以 enc1: 信封
    // 落盘，32 字节随机密钥单独存 STATE_ENC_KEY。同步读-写段在单 VM 内
    // 原子，首次建钥无并发双钥竞态。宿主无 aesGCM 时 fail-closed
    // 拒绝落盘（绝不降级明文）——真机 Anywhere 官方 API 提供 aesGCM。
    // 注意：密钥与密文同在 store，此加密防的是明文直读/日志泄漏，
    // 不是防能读整个 store 的攻击者。
    function aesGcmAvailable() {
        return (
            typeof Anywhere === "object" &&
            Anywhere &&
            Anywhere.crypto &&
            Anywhere.crypto.aesGCM &&
            typeof Anywhere.crypto.aesGCM.encrypt === "function" &&
            typeof Anywhere.crypto.aesGCM.decrypt === "function"
        );
    }
    function stateEncryptionKey(create: unknown) {
        if (core._stateKeyCache) return core._stateKeyCache;
        const raw = core.storeRead(core.STATE_ENC_KEY);
        if (raw) {
            try {
                const key = core.base64DecodeBytes(raw);
                if (key.length === 32) {
                    core._stateKeyCache = key;
                    return key;
                }
            } catch (_) {}
            return null; // 密钥损坏：不擅自换钥毁掉全部密文
        }
        if (!create) return null;
        const key = core.secureRandomBytes(32);
        if (!core.storeWrite(core.base64EncodeBytes(key), core.STATE_ENC_KEY)) return null;
        const reread = core.storeRead(core.STATE_ENC_KEY);
        if (reread && reread !== core.base64EncodeBytes(key)) {
            try {
                const winner = core.base64DecodeBytes(reread);
                if (winner.length === 32) {
                    core._stateKeyCache = winner;
                    return winner;
                }
            } catch (_) {}
        }
        core._stateKeyCache = key;
        return key;
    }
    function aesGcmEncryptWithKey(plain: unknown, key: unknown, aad: unknown) {
        if (!aesGcmAvailable()) throw new Error("aesgcm_unavailable");
        return Anywhere.crypto.aesGCM.encrypt({
            key: new Uint8Array(key as ArrayLike<number>),
            plaintext: core.utf8Bytes(String(plain)),
            aad: core.utf8Bytes(String(aad || "")),
        });
    }
    function encryptTextWithKey(plain: unknown, key: unknown, aad: unknown) {
        const enc = aesGcmEncryptWithKey(plain, key, aad);
        return (
            "enc1:" +
            core.base64EncodeBytes(enc.nonce) +
            "." +
            core.base64EncodeBytes(enc.tag) +
            "." +
            core.base64EncodeBytes(enc.ciphertext)
        );
    }
    function encryptStoredText(plain: unknown, aad: unknown) {
        if (!aesGcmAvailable()) throw new Error("aesgcm_unavailable");
        const key = stateEncryptionKey(true);
        if (!key) throw new Error("state_key_unavailable");
        return encryptTextWithKey(plain, key, aad);
    }
    function decryptStoredText(raw: unknown, aad: unknown) {
        const text = String(raw || "");
        if (text.indexOf("enc1:") !== 0) return text; // legacy 明文，下次保存自动加密
        if (!aesGcmAvailable()) throw new Error("aesgcm_unavailable");
        const parts = text.slice(5).split(".");
        if (parts.length !== 3) throw new Error("bad_enc_envelope");
        const key = stateEncryptionKey(false);
        if (!key) throw new Error("state_key_missing");
        const plain = Anywhere.crypto.aesGCM.decrypt({
            key,
            nonce: core.base64DecodeBytes(parts[0]),
            tag: core.base64DecodeBytes(parts[1]),
            ciphertext: core.base64DecodeBytes(parts[2]),
            aad: core.utf8Bytes(String(aad || "")),
        });
        return core.bytesToUtf8(plain);
    }
    function writeStoredText(key: unknown, plain: unknown) {
        return core.storeWrite(encryptStoredText(plain, key), key);
    }

    function stableStringify(v: unknown): string {
        if (v === null || typeof v !== "object") return JSON.stringify(v);
        if (Array.isArray(v)) return "[" + v.map(stableStringify).join(",") + "]";
        return (
            "{" +
            Object.keys(v)
                .sort()
                .map(
                    (k) =>
                        JSON.stringify(k) +
                        ":" +
                        stableStringify((v as Record<string, unknown>)[k]),
                )
                .join(",") +
            "}"
        );
    }

    function deepEqualJson(a: unknown, b: unknown) {
        return stableStringify(a) === stableStringify(b);
    }

    function cloneJson(v: unknown) {
        return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
    }

    // 三方字段级合并（base=本次 load 时快照，ours=本次修改，theirs=保存前重读的
    // 最新存储）：一方未改的字段取另一方；双方都改的标量/pending 以 ours（后保存
    // 者本次明确修改）为准；对象逐键递归（accounts/creds/pendingQr/devices 按
    // 渠道、账号列表按 id 合并，删除在一侧生效不被另一侧旧副本复活）。
    // Anywhere store 无事务，重读到写入之间仍有极小窗口，只能尽力缩小。
    function mergeState3(base: unknown, ours: unknown, theirs: unknown): unknown {
        if (deepEqualJson(ours, base)) return cloneJson(theirs);
        if (deepEqualJson(theirs, base)) return cloneJson(ours);
        if (deepEqualJson(ours, theirs)) return cloneJson(ours);
        if (core.isPlainObject(base) && core.isPlainObject(ours) && core.isPlainObject(theirs)) {
            // 凭据对象双方都改：updatedAt 新者整表胜，避免旧副本回滚
            // 已轮换的 refresh token（字段级合并会拼出新旧混合凭据）。
            const ou = Number(ours.updatedAt || 0),
                tu = Number(theirs.updatedAt || 0);
            if (ou > 0 && tu > 0 && ou !== tu) return cloneJson(ou > tu ? ours : theirs);
            const out: Record<string, unknown> = {};
            const keys = Object.create(null);
            for (const k of Object.keys(base)) keys[k] = 1;
            for (const k of Object.keys(ours)) keys[k] = 1;
            for (const k of Object.keys(theirs)) keys[k] = 1;
            for (const k of Object.keys(keys)) {
                if (core.isDangerousKey(k)) continue;
                const baseObj = base as Record<string, unknown>;
                const oursObj = ours as Record<string, unknown>;
                const theirsObj = theirs as Record<string, unknown>;
                const inBase = k in baseObj,
                    inOurs = k in oursObj,
                    inTheirs = k in theirsObj;
                if (!inOurs && !inBase) {
                    out[k] = cloneJson(theirsObj[k]);
                    continue;
                }
                if (!inTheirs && !inBase) {
                    out[k] = cloneJson(oursObj[k]);
                    continue;
                }
                if (!inOurs || !inTheirs) {
                    // 删除只对未修改的一侧生效；另一侧已修改则保留修改，
                    // 避免删除恒胜吞掉并发 token 轮换/账号更新。
                    const kept = !inOurs ? theirsObj[k] : oursObj[k];
                    if (!deepEqualJson(kept, baseObj[k])) out[k] = cloneJson(kept);
                    continue;
                }
                out[k] = mergeState3(baseObj[k], oursObj[k], theirsObj[k]);
            }
            return out;
        }
        if (
            Array.isArray(base) &&
            Array.isArray(ours) &&
            Array.isArray(theirs) &&
            base.concat(ours, theirs).every((e) => core.isPlainObject(e) && e.id)
        ) {
            // 账号列表：按 id 三方合并
            const byId = (arr: unknown) => {
                const m = Object.create(null);
                for (const e of arr as { id: unknown }[])
                    if (!core.isDangerousKey(String(e.id))) m[String(e.id)] = e;
                return m;
            };
            const bm = byId(base),
                om = byId(ours),
                tm = byId(theirs);
            const ids = Object.create(null);
            for (const id of Object.keys(bm)) ids[id] = 1;
            for (const id of Object.keys(om)) ids[id] = 1;
            for (const id of Object.keys(tm)) ids[id] = 1;
            const out: unknown[] = [];
            for (const id of Object.keys(ids)) {
                const inB = id in bm,
                    inO = id in om,
                    inT = id in tm;
                if (!inO && !inB) {
                    out.push(cloneJson(tm[id]));
                    continue;
                }
                if (!inT && !inB) {
                    out.push(cloneJson(om[id]));
                    continue;
                }
                if (!inO || !inT) {
                    const kept = !inO ? tm[id] : om[id];
                    if (!deepEqualJson(kept, bm[id])) out.push(cloneJson(kept));
                    continue;
                }
                out.push(mergeState3(bm[id], om[id], tm[id]));
            }
            return out;
        }
        return cloneJson(ours);
    }

    // 合并结果同步回调用方持有的 state 对象（原地递归，保留 gs 等引用身份），
    // 避免后续 save 把并发写入的 token/账号误判为“本次删除”。
    function syncStateInPlace(target: Record<string, unknown>, source: Record<string, unknown>) {
        for (const k of Object.keys(target)) {
            if (!(k in source)) delete target[k];
        }
        for (const k of Object.keys(source)) {
            if (core.isDangerousKey(k)) continue;
            const sv = source[k],
                tv = target[k];
            if (core.isPlainObject(sv) && core.isPlainObject(tv)) syncStateInPlace(tv, sv);
            else if (Array.isArray(sv) && Array.isArray(tv)) {
                tv.length = 0;
                for (const item of sv) tv.push(cloneJson(item));
            } else target[k] = cloneJson(sv);
        }
    }
    return {
        aesGcmAvailable,
        aesGcmEncryptWithKey,
        cloneJson,
        decryptStoredText,
        deepEqualJson,
        encryptStoredText,
        encryptTextWithKey,
        mergeState3,
        stableStringify,
        stateEncryptionKey,
        syncStateInPlace,
        writeStoredText,
    };
}
