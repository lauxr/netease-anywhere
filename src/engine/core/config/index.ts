import type { CoreFn, EngineCore } from "../types";
import { CHANNEL_COMMON } from "./channels";
import { GAMES } from "./games";
import { MODES } from "./modes";

/**
 * NetEase iOS Multi-Game & Multi-Channel Switcher + Universal MPay QR Login (Anywhere)
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * Features:
 *   A. Multi-game control panel (built-in Safari UI, per-game independent mode & credentials):
 *      - Official modes (all configured games):
 *        1. ios           - 网易官服iOS (原生 iOS 透传，默认)
 *        2. official      - 网易官服安卓 (ios -> ad)
 *      - Third-party Android channel modes (per-game config in `GAMES[gameId].channels`):
 *        3. 4399com       - 4399 渠道服 (Safari OAuth + refresh_token)
 *        4. bilibili_sdk  - B站渠道服 (扫码登录 + auto.login 自动续期)
 *        5. huawei        - 华为渠道服 (扫码/本机网页登录 + ST 实时签发 gameAuthSign)
 *        6. honor_sdk     - 荣耀渠道服 (扫码/本机网页登录 + configLogin / ST 续期)
 *        7. nearme_vivo   - VIVO 渠道服 (扫码/网页登录 + 小号选择)
 *        8. oppo          - OPPO 渠道服 (扫码/网页登录 + 小号选择)
 *        9. myapp         - 应用宝（微信）渠道服 (微信扫码 + refresh_token 续期)
 *       10. myapp_qq      - 应用宝（QQ）渠道服 (QQ 扫码/一键授权)
 *       11. uc_platform   - 九游渠道服 (短信登录 + serviceTicket 续期 + 小号切换)
 *       12. kuaishou_new  - 快手渠道服 (Safari 网页授权 + 自动续期)
 *       13. m233          - 233 乐园渠道服 (控制台短信验证码登录 + 双 Token 自动续期)
 *   B. Zero-Official-Account QR Auto-Bridge:
 *      - Active automatically for any game whose current mode is a logged-in third-party channel;
 *        automatically disabled in `official` and `ios` modes (normal QR scan).
 *   C. Universal NetEase iOS MPay QR Login:
 *      - Forces native MPay QR login (`cv=c3.15.0`) for all NetEase games, with an optional
 *        persistent QR account toggle (`qrRemember`) in the control panel.
 *
 * Safari Panel URL:
 *   https://mgbsdk.matrix.netease.com/netease-panel
 *
 * MitM Hostnames (hostname 后缀独占，只列实际用到的主机，见 README 冲突说明):
 *   mgbsdk.matrix.netease.com,
 *   mgb-{ma75,g66,h55,g37,u5,ma78}.unisdk.netease.com（6 个游戏子域，不占整个
 *   unisdk.netease.com 后缀）,
 *   service.mkey.163.com, m.4399api.com, joint.vivo.com.cn,
 *   muc.heytap.com, safe.heytap.com, id.heytap.com, titan.heytap.com, open.kuaishou.com
 *
 * Anywhere module: script rules (phase 0/1) invoke process(ctx) above;
 *   hostname gating and [Parameter] mode overrides live in the .amod build.
 */
export function createCoreConfig(core: EngineCore) {
    // ── Dependency Injection Hook (zero core -> services dependency) ──
    core._channelAccountIdResolver = null;
    function setChannelAccountIdResolver(fn: unknown) {
        core._channelAccountIdResolver = typeof fn === "function" ? (fn as CoreFn) : null;
    }
    // 每请求一个引擎实例：req/resp 与全部可变状态（settled、in-flight、
    // io 记录、保存守卫、RSA 缓存等）都是实例局部，不跨请求串话。
    // Anywhere 每次调用本就是全新 JS 上下文，工厂化同时保证同上下文
    // 代理回填的响应相处理与请求相状态隔离。
    const req = core.env.request;
    const resp = core.env.response;
    // store 读结果三态：ok+value（value=null 表示键不存在）/ 读失败。
    // 读失败绝不能当不存在：否则会新建加密密钥覆盖旧密文、或以空态
    // 保存覆盖全部凭证。storeRead 读失败直接抛错，调用方 fail-closed；
    // 需要区分时用 storeReadResult。
    function storeReadResult(key: unknown) {
        try {
            const v = Anywhere.store.getString(String(key), true);
            if (v === undefined || v === null || v === "") return { ok: true, value: null };
            return { ok: true, value: String(v) };
        } catch (_) {
            return { ok: false, value: null };
        }
    }
    function storeRead(key: string) {
        const r = storeReadResult(key);
        if (!r.ok) throw new Error("store_read_failed:" + key);
        return r.value;
    }
    // 本引擎实例创建时的 state epoch（见 state.js 代次保护）：在途操作
    // 写 transient 槽前与当前 epoch 比对，reset/import 后旧实例不得
    // 复活 plan/bridge 等短时凭据。读失败用哨兵值使写入 fail-closed。
    core._engineEpoch = "__epoch_read_failed__";
    // 加密密钥实例缓存：每次加解密原本都读 store + base64 解码。
    // 写/删 STATE_ENC_KEY（建钥、import 换钥、reset 清钥）时失效。
    core._stateKeyCache = null;
    function storeWrite(value: unknown, key: unknown) {
        try {
            if (value) Anywhere.store.set(String(key), String(value), true);
            else Anywhere.store.delete(String(key), true);
            if (key === STATE_ENC_KEY) core._stateKeyCache = null;
            return true;
        } catch (_) {
            return false;
        }
    }

    const DEBUG = false;
    const STATE_KEY = "netease_ios_all_channels";
    const STATE_BACKUP_KEY = "netease_ios_all_channels_corrupt_backup";
    const PANEL_TOKEN_KEY = "netease_panel_token_v1";
    const STATE_ENC_KEY = "netease_state_key_v1";
    const STATE_EPOCH_KEY = "netease_state_epoch_v1";
    const PANEL_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
    const PANEL_TOKEN_GRACE_MS = 5 * 60 * 1000;
    const PENDING_LOGIN_TTL_MS = 10 * 60 * 1000;
    const SAUTH_PLAN_PREFIX = "netease_ios_all_channels_plan_";
    const SAUTH_PLAN_TTL_MS = 60000;
    const BRIDGE_EXCHANGE_KEY = "netease_ios_all_channels_bridge_exch";
    const BRIDGE_EXCHANGE_TTL_MS = 15000;
    // Anywhere.store 落盘 scope 上限 1 MiB（键名+值合计）。预算（字节）：
    //   state 密文 ≤400,000 + backup 密文 ≤400,000
    //   + transient 槽（6 个 plan 槽各 ≤16,384 + bridge 小槽）≤~102,000
    //   + aux 索引/rate/once/claim（条数封顶，见 30-state）≤~64,000
    //   + 加密密钥/面板 token ≤~1,000
    //   合计 ≤~967,000 < 1,048,576，留 ~80 KB 余量给键名与实现差异。
    // 旧上限 state 950,000 + 等大 backup 必然超限：备份静默失败，
    // 甚至备份先写占满配额后主保存被堵死，故 state/backup 同降至 400,000
    // 且备份改为主保存成功后写、失败只记日志不堵主保存。
    const AUX_INDEX_KEY = "netease_aux_index_v1";
    const STORE_BUDGET_BYTES = 1048576;
    const STATE_STORED_MAX_BYTES = 400000;
    const STATE_BACKUP_MAX_BYTES = 400000;
    const TRANSIENT_SLOT_MAX_BYTES = 16384;
    const AUX_INDEX_MAX = { rate: 64, once: 96, claim: 48, transient: 24 };
    const PANEL_PATH = "/netease-panel";
    const PANEL_BASE = "https://mgbsdk.matrix.netease.com" + PANEL_PATH;
    const DEFAULT_GAME_ID = "ma75";
    const SCRIPT_VERSION = "2.2.1";
    const PLATFORM_ID = "anywhere";
    const PLATFORM_LABEL = "Anywhere";
    {
        const epochRead = storeReadResult(STATE_EPOCH_KEY);
        core._engineEpoch = epochRead.ok ? String(epochRead.value || "0") : "__epoch_read_failed__";
    }
    const MPAY_QR_CV = "c3.15.0";
    const BRIDGE_UID = "9900112233445566";
    const BRIDGE_TOKEN = "netease_qr_bridge_token";
    const BRIDGE_CODE_PREFIX = "netease_qr_bridge_";

    // host 大小写不敏感、容忍显式端口（:443 等）；路径保持大小写敏感语义，
    // 故 host 段用字符类而非整条 i 标志。
    // mgb 子域只放行 6 个已配置游戏（与 GAMES 键、module.config.js hostname 一致），
    // 不再匹配任意 mgb-<gid>：未知游戏子域既无配置也无功能收益。
    const SAUTH_RE =
        /^https:\/\/(?:[Mm][Gg][Bb][Ss][Dd][Kk]\.[Mm][Aa][Tt][Rr][Ii][Xx]\.[Nn][Ee][Tt][Ee][Aa][Ss][Ee]\.[Cc][Oo][Mm]|[Mm][Gg][Bb]-(?:[Mm][Aa]75|[Gg]66|[Hh]55|[Gg]37|[Uu]5|[Mm][Aa]78)\.[Uu][Nn][Ii][Ss][Dd][Kk]\.[Nn][Ee][Tt][Ee][Aa][Ss][Ee]\.[Cc][Oo][Mm])(?::443)?(\/([a-z0-9_]+)\/sdk\/uni_sauth)(\?[^#]*)?$/;
    const PANEL_RE =
        /^https:\/\/[Mm][Gg][Bb][Ss][Dd][Kk]\.[Mm][Aa][Tt][Rr][Ii][Xx]\.[Nn][Ee][Tt][Ee][Aa][Ss][Ee]\.[Cc][Oo][Mm](?::443)?\/netease-panel(\/[^?#]*)?(?:\?([^#]*))?$/;
    const UC_RECHECK_CB_RE =
        /^https?:\/\/[Mm][Ii][Kk][Aa][Ss][Aa]\.[Aa][Cc][Kk][Ee][Rr][Mm][Aa][Nn](?::80)?\/login\/onRecheckSuccess(?:\?([^#]*))?$/;
    const M4399_CB_RE =
        /^https:\/\/[Mm]\.4399[Aa][Pp][Ii]\.[Cc][Oo][Mm](?::443)?\/openapi\/oauth-callback\.html(?:\?([^#]*))?$/;
    const VIVO_CB_RE =
        /^https:\/\/[Jj][Oo][Ii][Nn][Tt]\.[Vv][Ii][Vv][Oo]\.[Cc][Oo][Mm]\.[Cc][Nn](?::443)?\/game-subaccount-login(?:\?([^#]*))?$/;
    const OPPO_BRIDGE_RE =
        /^https:\/\/(?:[Mm][Uu][Cc]|[Ss][Aa][Ff][Ee]|[Ii][Dd]|[Tt][Ii][Tt][Aa][Nn])\.[Hh][Ee][Yy][Tt][Aa][Pp]\.[Cc][Oo][Mm](?::443)?\/__oppo_bridge(\/[^?#]*)(?:\?([^#]*))?$/;
    const OPPO_WEB_RE =
        /^https:\/\/(?:[Mm][Uu][Cc]|[Ss][Aa][Ff][Ee]|[Ii][Dd]|[Tt][Ii][Tt][Aa][Nn])\.[Hh][Ee][Yy][Tt][Aa][Pp]\.[Cc][Oo][Mm](?::443)?(\/[^?#]*)(?:\?([^#]*))?$/;
    // 静态资源排除只看 pathname 扩展名（含 json），?x=a.js 之类查询串不误排除
    const OPPO_STATIC_RE =
        /\.(?:js|mjs|css|png|jpg|jpeg|gif|webp|svg|ico|woff2?|ttf|eot|map|json|mp4|webm|wasm)$/i;
    function isOppoStaticUrl(url: string) {
        const path = String(url || "").split(/[?#]/)[0];
        return OPPO_STATIC_RE.test(path);
    }
    const KUAISHOU_OAUTH_RE =
        /^https:\/\/[Oo][Pp][Ee][Nn]\.[Kk][Uu][Aa][Ii][Ss][Hh][Oo][Uu]\.[Cc][Oo][Mm](?::443)?\/oauth2\/(?:authorize|web\/api\/(?:grant|redirect))(?:\?[^#]*)?$/;
    const MPAY_LOGIN_METHODS_RE =
        /^https:\/\/[Ss][Ee][Rr][Vv][Ii][Cc][Ee]\.[Mm][Kk][Ee][Yy]\.163\.[Cc][Oo][Mm](?::443)?\/mpay\/games\/([^/?#]+)\/login_methods(?:\?[^#]*)?$/;
    const MPAY_CONFIG_RE =
        /^https:\/\/[Ss][Ee][Rr][Vv][Ii][Cc][Ee]\.[Mm][Kk][Ee][Yy]\.163\.[Cc][Oo][Mm](?::443)?\/mpay\/games\/([^/?#]+)\/config(?:\?[^#]*)?$/;
    const MPAY_CREATE_LOGIN_RE =
        /^https:\/\/[Ss][Ee][Rr][Vv][Ii][Cc][Ee]\.[Mm][Kk][Ee][Yy]\.163\.[Cc][Oo][Mm](?::443)?\/mpay\/api\/qrcode\/create_login(?:\?[^#]*)?$/;
    const MPAY_QUERY_RE =
        /^https:\/\/[Ss][Ee][Rr][Vv][Ii][Cc][Ee]\.[Mm][Kk][Ee][Yy]\.163\.[Cc][Oo][Mm](?::443)?\/mpay\/api\/qrcode\/query(?:\?[^#]*)?$/;
    const MPAY_EXCHANGE_TOKEN_RE =
        /^https:\/\/[Ss][Ee][Rr][Vv][Ii][Cc][Ee]\.[Mm][Kk][Ee][Yy]\.163\.[Cc][Oo][Mm](?::443)?\/mpay\/api\/users\/login\/qrcode\/exchange_token(?:\?[^#]*)?$/;
    const MPAY_GAME_USER_RE =
        /^https:\/\/[Ss][Ee][Rr][Vv][Ii][Cc][Ee]\.[Mm][Kk][Ee][Yy]\.163\.[Cc][Oo][Mm](?::443)?\/mpay\/games\/([^/?#]+)\/devices\/[^/?#]+\/users\/([^/?#]+)(?:\/(info|user_center|logout))?(?:\?[^#]*)?$/;
    const MPAY_USERS_API_RE =
        /^https:\/\/[Ss][Ee][Rr][Vv][Ii][Cc][Ee]\.[Mm][Kk][Ee][Yy]\.163\.[Cc][Oo][Mm](?::443)?(\/mpay\/api\/users\/[^?#]*)(?:\?([^#]*))?$/;

    const HEX_SHA256_RE = /^[a-fA-F0-9]{64}$/;
    const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
    const HOP_HEADER_RE = /^(?:content-length|content-encoding|transfer-encoding|connection)$/i;
    // 转发时剥离成帧头与伪造的 bypass 头；X-Requested-With 是上游协议字段，保留。
    const FORWARD_STRIP_RE =
        /^(?:host|content-length|content-encoding|transfer-encoding|connection|accept-encoding|x-netease-bypass)$/i;

    const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const SHA256_INIT = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];
    const SHA256_K = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    const MD5_S = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5,
        9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10,
        15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const MD5_K = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613,
        0xfd469501, 0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193,
        0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d,
        0x02441453, 0xd8a1e681, 0xe7d3fbc8, 0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
        0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122,
        0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70, 0x289b7ec6, 0xeaa127fa,
        0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665, 0xf4292244,
        0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb,
        0xeb86d391,
    ];

    return {
        AUX_INDEX_KEY,
        AUX_INDEX_MAX,
        B64_ALPHABET,
        BASE64_RE,
        BRIDGE_CODE_PREFIX,
        BRIDGE_EXCHANGE_KEY,
        BRIDGE_EXCHANGE_TTL_MS,
        BRIDGE_TOKEN,
        BRIDGE_UID,
        CHANNEL_COMMON,
        DEBUG,
        DEFAULT_GAME_ID,
        FORWARD_STRIP_RE,
        GAMES,
        HEX_SHA256_RE,
        HOP_HEADER_RE,
        KUAISHOU_OAUTH_RE,
        M4399_CB_RE,
        MD5_K,
        MD5_S,
        MODES,
        MPAY_CONFIG_RE,
        MPAY_CREATE_LOGIN_RE,
        MPAY_EXCHANGE_TOKEN_RE,
        MPAY_GAME_USER_RE,
        MPAY_LOGIN_METHODS_RE,
        MPAY_QR_CV,
        MPAY_QUERY_RE,
        MPAY_USERS_API_RE,
        OPPO_BRIDGE_RE,
        OPPO_STATIC_RE,
        OPPO_WEB_RE,
        PANEL_BASE,
        PANEL_PATH,
        PANEL_RE,
        PANEL_TOKEN_GRACE_MS,
        PANEL_TOKEN_KEY,
        PANEL_TOKEN_TTL_MS,
        PENDING_LOGIN_TTL_MS,
        PLATFORM_ID,
        PLATFORM_LABEL,
        SAUTH_PLAN_PREFIX,
        SAUTH_PLAN_TTL_MS,
        SAUTH_RE,
        SCRIPT_VERSION,
        SHA256_INIT,
        SHA256_K,
        STATE_BACKUP_KEY,
        STATE_BACKUP_MAX_BYTES,
        STATE_ENC_KEY,
        STATE_EPOCH_KEY,
        STATE_KEY,
        STATE_STORED_MAX_BYTES,
        STORE_BUDGET_BYTES,
        TRANSIENT_SLOT_MAX_BYTES,
        UC_RECHECK_CB_RE,
        VIVO_CB_RE,
        isOppoStaticUrl,
        req,
        resp,
        setChannelAccountIdResolver,
        storeRead,
        storeReadResult,
        storeWrite,
    };
}
