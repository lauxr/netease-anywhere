import type { JsonObject } from "./boundary";

export type { JsonObject };

import type { ChannelCommonConfig } from "./config/channels";
import type { GameConfig } from "./config/games";
import type { ModeConfig } from "./config/modes";

export interface EngineRequest {
    url: string;
    method: string;
    headers: Record<string, string | string[]>;
    body: string;
    bodyBytes?: Uint8Array;
    bodyDecodeOk?: boolean;
    charset?: string;
}

export interface EngineResponse {
    status: number;
    headers: Record<string, string | string[]>;
    body: string;
    bodyBytes?: Uint8Array;
    bodyDecodeOk?: boolean;
    charset?: string;
}

export interface EngineEnv {
    request: EngineRequest;
    response: EngineResponse | null;
    phase: string;
    suppressStateWrites?: boolean;
    payload?: unknown;
    responded?: boolean;
    proxyAttempted?: boolean;
    complete(payload: unknown): void;
}

export interface GameState {
    activeMode: string;
    creds: Record<string, unknown>;
    accounts: Record<string, unknown>;
    pendingQr: Record<string, JsonObject>;
    savedQrUsers?: Record<string, JsonObject> | unknown;
    devices: Record<string, unknown>;
    [key: string]: unknown;
}

export interface PersistedState {
    panelGame: string;
    redirectGame: string;
    qrRemember: boolean;
    games: Record<string, GameState>;
    pendingBridgeQrByGame: Record<string, unknown>;
    pendingOppoWeb: unknown;
    pendingUcRecheck: unknown;
    pendingKuaishou: unknown;
    pending4399: unknown;
    pendingVivo: unknown;
    lastBridgeSessionByGame: Record<string, unknown>;
    lastQrSauth: unknown;
    lastQrChannel: unknown;
    pruneWarning: string;
    __stateCorrupt?: boolean;
    __stateReadFailed?: boolean;
    __stateRecovered?: boolean;
    __base?: { raw: string; snapshot: unknown; epoch: string };
    [key: string]: unknown;
}

export interface HttpResult {
    status: number;
    headers: Record<string, string | string[]>;
    headerPairs: [string, string][];
    bodyBytes: Uint8Array;
    body: string;
    url: string;
}

export type CoreFn = (...args: unknown[]) => unknown;

export interface EngineCore {
    env: EngineEnv;
    GAMES: Record<string, GameConfig>;
    MODES: ModeConfig[];
    CHANNEL_COMMON: typeof import("./config/channels").CHANNEL_COMMON;
    isPlainObject(value: unknown): value is JsonObject;
    AES_INV_SBOX: unknown;
    AES_RCON: unknown;
    AES_SBOX: unknown;
    AUX_INDEX_KEY: string;
    AUX_INDEX_MAX: Record<string, number>;
    B64_ALPHABET: string;
    BACKUP_KDF_ITERATIONS: number;
    BACKUP_KDF_MAX_ITERATIONS: number;
    BACKUP_MAGIC: string;
    BACKUP_MAX_TEXT_CHARS: number;
    BACKUP_VERSION: number;
    BASE64_RE: RegExp;
    BRIDGE_CODE_PREFIX: string;
    BRIDGE_EXCHANGE_KEY: string;
    BRIDGE_EXCHANGE_TTL_MS: number;
    BRIDGE_TOKEN: string;
    BRIDGE_UID: string;
    CACHED_FALLBACK_MAX_AGE_MS: number;
    DEBUG: number;
    DEFAULT_GAME_ID: string;
    FORWARD_STRIP_RE: RegExp;
    HEX_SHA256_RE: RegExp;
    HOP_HEADER_RE: RegExp;
    KUAISHOU_OAUTH_RE: RegExp;
    M4399_CB_RE: RegExp;
    MD5_K: number[];
    MD5_S: number[];
    MPAY_CONFIG_RE: RegExp;
    MPAY_CREATE_LOGIN_RE: RegExp;
    MPAY_EXCHANGE_TOKEN_RE: RegExp;
    MPAY_GAME_USER_RE: RegExp;
    MPAY_LOGIN_METHODS_RE: RegExp;
    MPAY_QR_CV: string;
    MPAY_QUERY_RE: RegExp;
    MPAY_USERS_API_RE: RegExp;
    OPPO_BRIDGE_RE: RegExp;
    OPPO_STATIC_RE: RegExp;
    OPPO_WEB_RE: RegExp;
    PANEL_BASE: string;
    PANEL_CSP_HEADER: string;
    PANEL_PATH: string;
    PANEL_RE: RegExp;
    PANEL_TOKEN_GRACE_MS: number;
    PANEL_TOKEN_KEY: string;
    PANEL_TOKEN_TTL_MS: number;
    PENDING_LOGIN_TTL_MS: number;
    PLATFORM_ID: string;
    PLATFORM_LABEL: string;
    PRUNE_WARNING_MSG: string;
    QR_PENDING_TTL_MS: number;
    QR_POLL_CLAIM_TTL_MS: number;
    SAUTH_PLAN_PREFIX: string;
    SAUTH_PLAN_TTL_MS: number;
    SAUTH_RE: RegExp;
    SCRIPT_VERSION: string;
    SHA256_INIT: number[];
    SHA256_K: number[];
    STATE_BACKUP_KEY: string;
    STATE_BACKUP_MAX_BYTES: number;
    STATE_ENC_KEY: string;
    STATE_EPOCH_KEY: string;
    STATE_KEY: string;
    STATE_STORED_MAX_BYTES: number;
    STORE_BUDGET_BYTES: number;
    TRANSIENT_SLOT_MAX_BYTES: number;
    UC_RECHECK_CB_RE: RegExp;
    UPSTREAM_EXACT_HOSTS: string[];
    UPSTREAM_HOST_SUFFIXES: string[];
    VIVO_CB_RE: RegExp;
    _auxIndexReadFailed: boolean;
    _channelAccountIdResolver: CoreFn | null;
    _engineEpoch: string;
    _inFlight: unknown;
    _ioRecorder: unknown;
    _lastBackupFailed: boolean;
    _lastPruneWarning: string;
    _lastSaveFailed: boolean;
    _panelSaveGuard: boolean;
    _prepareTransientByKey: unknown;
    _singleFlightWaitBudgetMs: unknown;
    _stateKeyCache: Uint8Array | null;
    _trackedStates: unknown;
    acquirePersistentClaim: unknown;
    aes128CbcDecrypt(cipher: unknown, key: unknown, iv: unknown): Uint8Array;
    aes128CbcEncrypt(plain: unknown, key: unknown, iv: unknown): Uint8Array;
    aes128CtrCrypt(input: unknown, key: unknown, iv: unknown): Uint8Array;
    aes128DecryptBlock: unknown;
    aes128EcbDecrypt(cipher: unknown, key: unknown): Uint8Array;
    aes128EcbEncrypt(plain: unknown, key: unknown): Uint8Array;
    aes128EncryptBlock: unknown;
    aes128ExpandKey: unknown;
    aesGcmAvailable: CoreFn;
    aesGcmEncryptWithKey(
        plain: unknown,
        key: unknown,
        aad: unknown,
    ): { nonce: Uint8Array; tag: Uint8Array; ciphertext: Uint8Array };
    aesGmul: unknown;
    attachStateBase(state: unknown, raw: unknown, snapshot: unknown, epoch?: unknown): void;
    auxRegister: CoreFn;
    backupAad: unknown;
    backupKdfAvailable: unknown;
    base64DecodeBytes(value: unknown): Uint8Array;
    base64DecodeUtf8(value: unknown): string;
    base64EncodeBytes(value: unknown): string;
    base64EncodeUtf8(value: unknown): string;
    bigIntToBytes: unknown;
    bigModPow: unknown;
    bumpStateEpoch(): string | null;
    bytesToBigInt: unknown;
    bytesToHexLower(bytes: unknown): string;
    bytesToUtf8(value: unknown): string;
    claimStoreKey: unknown;
    claimTtlForKey: unknown;
    clearAuxAndTransientKeys: unknown;
    clearChannelCreds(gs: unknown, channelId: unknown): void;
    clearPrepareTransient(gid: unknown, ch: unknown): void;
    clearTransientSlot: CoreFn;
    cloneJson<T>(value: T): T;
    consumePrepareTransient(gid: unknown, ch: unknown): boolean;
    consumeSingleUseToken(scope: unknown, token: unknown, ttlMs: unknown): boolean;
    consumeTransientSlot(key: unknown): string | null;
    countBackupAccounts: unknown;
    credFieldTooLarge: unknown;
    credUpdatedWithin(cred: unknown, maxAgeMs?: unknown): boolean;
    decodeSauthJsonFlexible(raw: unknown): { obj: JsonObject | null; fmt: string };
    decryptStoredText(raw: unknown, key: unknown): string;
    deepEqualJson(a: unknown, b: unknown): boolean;
    defaultState: unknown;
    deriveChannelAccountId: unknown;
    doneOnce(payload: unknown): void;
    encodeForm(obj: unknown): string;
    encodeUrlQueryAllowed(value: unknown): string;
    encryptStoredText(plain: unknown, key: unknown): string;
    encryptTextWithKey(plain: unknown, key: unknown, aad: unknown): string;
    encryptedStoredLength(value: unknown): number;
    errLooksTransient(err: unknown): boolean;
    escapeXml(value: unknown): string;
    exportBackup(state: unknown, password: unknown): Record<string, unknown>;
    extractChannelUid(channelId: unknown, cred: unknown): string;
    fetchDirect(
        url: unknown,
        method: unknown,
        headers: unknown,
        body?: unknown,
    ): Promise<{ statusCode: number; headers: unknown; body: unknown }>;
    findChannelCredById(gs: unknown, channelId: unknown, accountId: unknown): JsonObject | null;
    findHeaderKey(headers: unknown, name: unknown): string | undefined;
    formatErr(err: unknown): string;
    freshAgeMs(ts: unknown, ttlMs: unknown): boolean;
    getChannelBucket(
        gs: unknown,
        channelId: unknown,
    ): { activeId: string; list: { id: string; cred: JsonObject }[] };
    getChannelCfg(gameId: unknown, channelId: unknown): Record<string, unknown> | null;
    getChannelCred(gs: unknown, channelId: unknown): JsonObject | null;
    getGame(gameId: unknown): GameConfig | null;
    getGameState(state: unknown, gid: unknown): GameState;
    getHeader(headers: unknown, name: unknown): string | string[];
    getModesForGame(gameId: unknown): ModeConfig[];
    getResponseStatus(resp: unknown): number;
    hasPersistentStore(): boolean;
    hex2: CoreFn;
    hexToBytes(hex: unknown): Uint8Array;
    hmacSha1Base64(key: unknown, msg: unknown): string;
    hmacSha256Base64(key: unknown, msg: unknown): string;
    hmacSha256Bytes: unknown;
    hmacSha256Hex(key: unknown, msg: unknown): string;
    htmlRedirectInResponse(location: unknown, title: unknown): void;
    htmlReply(status: unknown, html: unknown, extraHeaders?: unknown): void;
    htmlResponseReply(html: unknown): void;
    importBackup(backupText: unknown, password: unknown): Record<string, unknown>;
    isAllowedUpstreamUrl(url: unknown): boolean;
    isAuxKeyAllowed(kind: unknown, key: unknown): boolean;
    isDangerousKey(value: unknown): boolean;
    isHostOrSubdomain(host: unknown, suffix: unknown): boolean;
    isHttpsUrl(url: unknown): boolean;
    isOppoStaticUrl(url: unknown): boolean;
    isTransientHttpStatus(status: unknown): boolean;
    isValidChannelId(id: unknown): boolean;
    jsonObj(text: unknown): JsonObject;
    jsonReply(status: unknown, obj: unknown, extraHeaders?: unknown): void;
    loadState(): PersistedState;
    localRateLimit(key: unknown, limit: unknown, windowMs: unknown, cooldownMs: unknown): boolean;
    log(tag: unknown, detail?: unknown): void;
    makeEmptyGameState(): GameState;
    markPrepareTransient(gid: unknown, ch: unknown): void;
    md5Hex(value: unknown): string;
    mergeSetCookies(jar: unknown, headers: unknown): Record<string, string>;
    mergeState3: CoreFn;
    mgf1Sha1: unknown;
    nativeCodecPart: unknown;
    nativeHmacSha256Available: unknown;
    normalizeState(state: unknown): PersistedState;
    notify(title: unknown, sub?: unknown, detail?: unknown): void;
    parseCookieString(value: unknown): Record<string, string>;
    parseDerRsaSpki(b64: unknown): { n: unknown; e: unknown; kLen: number };
    parseHttpStatusCode: unknown;
    parseQuery(value: unknown): Record<string, string>;
    parseXmlTag(xml: unknown, tag: unknown): string;
    pbkdf2Sha256: unknown;
    peekSauthPlan(planKey: unknown, uid: unknown): JsonObject | null;
    pendingFresh: unknown;
    persistChannelBucket(gs: unknown, channelId: unknown, bucket: unknown): void;
    persistentClaimFresh(key: unknown): boolean;
    pruneStateForSize(state: unknown, flag: unknown): unknown;
    qrExpiredByAge(pending: unknown): boolean;
    qrMsgLooksExpired(text: unknown): boolean;
    qrPendingSid(pending: unknown): string;
    qrPollIsCurrent(gid: unknown, ch: unknown, sid: unknown): boolean;
    qrStaleResult(): { status: string; msg: string };
    quoteStrict(value: unknown): string;
    randomBytes(length: number): Uint8Array;
    randomChars: unknown;
    randomDigits(len: unknown): string;
    randomHex(length: unknown): string;
    randomUuid(): string;
    readAuxIndex(): Record<string, [string, number][]>;
    readSauthPlans(planKey: unknown): JsonObject[];
    readStateEpoch: unknown;
    readTransientSlot(key: unknown): unknown;
    readTransientSlotResult(key: unknown): { ok: boolean; raw?: unknown };
    realnameJson(age: unknown, certificated: unknown): string;
    redirectReply(location: unknown): void;
    refreshTrackedStates: CoreFn;
    releasePersistentClaim: unknown;
    removeChannelAccount(
        gs: unknown,
        channelId: unknown,
        accountId: unknown,
    ): { removed: boolean; remaining: number; activeId: string };
    removeSauthPlan(planKey: unknown, reqId: unknown): void;
    req: EngineRequest;
    resetAllStoredData(): { ok: boolean; failed: number };
    resolveGameId(raw: unknown): string;
    resp: EngineResponse;
    rotr32: unknown;
    rsaOaepSha1Encrypt(plain: unknown, pub: unknown): Uint8Array;
    rsaPkcs1v15Encrypt(plain: unknown, pub: unknown): Uint8Array;
    safeHostUrl(url: unknown, suffixes: unknown): string;
    safeJsonParse(text: unknown, fallback?: unknown): unknown;
    sanitizeStateForBackup(state: unknown): PersistedState;
    saveChannelCred(gs: unknown, channelId: unknown, cred: unknown): void;
    saveState(state: unknown): boolean;
    secureRandomBytes(length: number): Uint8Array;
    secureRandomInt(maxExclusive: unknown): number;
    selectChannelAccount(gs: unknown, channelId: unknown, accountId: unknown): boolean;
    serializeCookies(jar: unknown): string;
    setChannelAccountIdResolver(fn: (channelId: string, cred: unknown) => string): void;
    settled: boolean;
    sha1Bytes: unknown;
    sha256Bytes: unknown;
    sha256Hex(value: unknown): string;
    singleFlight(key: unknown, fn: () => unknown): unknown;
    singleFlightWaitMs: unknown;
    sleepMs: unknown;
    stableStringify: unknown;
    stateBackupPresentAndNormal: unknown;
    stateBackupWarning(): string;
    stateEncryptionKey: CoreFn;
    storeRead(key: unknown): string | null;
    storeReadResult(key: unknown): { ok: boolean; value: string | null };
    storeWrite(value: unknown, key: unknown): boolean;
    syncStateInPlace(target: unknown, source: unknown): void;
    syntheticResponse(
        status: unknown,
        headers: unknown,
        body: unknown,
        extraHeaders?: unknown,
    ): void;
    timingSafeEqual(a: unknown, b: unknown): boolean;
    trackState: unknown;
    urlHostOf(url: unknown): string;
    urlPortOf: unknown;
    utf8Bytes(value: unknown): Uint8Array;
    utf8ToBytes(value: unknown): number[];
    utf8ToBytesJs: unknown;
    withIoRecorder(
        fn: (io: { httpResponses: number; ioErrors: number }) => unknown,
    ): Promise<unknown>;
    writeAuxIndex: unknown;
    writeSauthPlan(planKey: unknown, plan: unknown): boolean;
    writeSauthPlans: unknown;
    writeStoredText: CoreFn;
    writeTransientSlot(key: unknown, value: unknown): boolean;
}
