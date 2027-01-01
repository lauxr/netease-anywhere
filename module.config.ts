// Anywhere .amod packaging inputs. The runtime engine is bundled separately;
// this file only describes the module envelope Anywhere imports.
// Header values must stay comma/quote-free: Anywhere parses them CSV-style.

export interface ModuleConfig {
    name: string;
    description: string;
    iconLight: string;
    iconDark: string;
    hostname: string[];
    phase0: string;
    phase1: string;
    parameters: [string, string, string, string, string[]][];
}

const moduleConfig: ModuleConfig = {
    name: "网易游戏多渠道登录",
    description:
        "来源：@Naptila | Safari 打开 mgbsdk.matrix.netease.com/netease-panel 切换安卓官服与全渠道服。",
    iconLight: "assets/icon-light.png",
    iconDark: "assets/icon-dark.png",
    // Exclusive hostname suffixes. Only the six configured game subdomains are
    // listed, not the whole unisdk.netease.com suffix.
    hostname: [
        "mgbsdk.matrix.netease.com",
        "mgb-ma75.unisdk.netease.com",
        "mgb-g66.unisdk.netease.com",
        "mgb-h55.unisdk.netease.com",
        "mgb-g37.unisdk.netease.com",
        "mgb-u5.unisdk.netease.com",
        "mgb-ma78.unisdk.netease.com",
        "service.mkey.163.com",
        "m.4399api.com",
        "joint.vivo.com.cn",
        "muc.heytap.com",
        "safe.heytap.com",
        "id.heytap.com",
        "titan.heytap.com",
        "open.kuaishou.com",
        "mikasa.ackerman",
    ],
    phase0: "^(?:https://(?:mgbsdk\\.matrix\\.netease\\.com(?::443)?/(?:netease-panel(?:/[^?#]*)?|[a-z0-9_]+/sdk/uni_sauth)|mgb-(?:ma75|g66|h55|g37|u5|ma78)\\.unisdk\\.netease\\.com(?::443)?/[a-z0-9_]+/sdk/uni_sauth|service\\.mkey\\.163\\.com(?::443)?/mpay/(?:api/(?:qrcode/create_login|users/[^?#]*)|games/[^/?#]+/devices/[^/?#]+/users/[^/?#]+(?:/(?:info|user_center|logout))?)|(?:muc|safe|id|titan)\\.heytap\\.com(?::443)?/__oppo_bridge/[^?#]*|(?:muc|safe|id|titan)\\.heytap\\.com(?::443)?/(?!__oppo_bridge/)(?![^?#]*\\.(?:js|mjs|css|png|jpg|jpeg|gif|webp|svg|ico|woff2?|ttf|eot|map|json|mp4|webm|wasm)(?:\\?|#|$))[^?#]*|m\\.4399api\\.com(?::443)?/openapi/oauth-callback\\.html|joint\\.vivo\\.com\\.cn(?::443)?/game-subaccount-login|open\\.kuaishou\\.com(?::443)?/oauth2/(?:authorize|web/api/(?:grant|redirect)))|http://mikasa\\.ackerman(?::80)?/login/onRecheckSuccess)(?:\\?[^#]*)?(?:#.*)?$",
    phase1: "^https://(?:(?:mgbsdk\\.matrix|mgb-(?:ma75|g66|h55|g37|u5|ma78)\\.unisdk)\\.netease\\.com(?::443)?/[a-z0-9_]+/sdk/uni_sauth|service\\.mkey\\.163\\.com(?::443)?/mpay/(?:games/[^/?#]+/(?:login_methods|config)|api/qrcode/(?:create_login|query)))(?:\\?[^#]*)?(?:#.*)?$",
    parameters: [
        [
            "mode_ma75",
            "光·遇",
            "选「跟随面板」则沿用 Safari 面板选择。",
            "跟随面板",
            [
                "跟随面板",
                "官服iOS",
                "官服安卓",
                "4399",
                "B站",
                "华为",
                "荣耀",
                "VIVO",
                "微信",
                "QQ",
                "九游",
                "233乐园",
            ],
        ],
        [
            "mode_g66",
            "明日之后",
            "选「跟随面板」则沿用 Safari 面板选择。",
            "跟随面板",
            [
                "跟随面板",
                "官服iOS",
                "官服安卓",
                "4399",
                "华为",
                "荣耀",
                "VIVO",
                "OPPO",
                "微信",
                "QQ",
                "九游",
            ],
        ],
        [
            "mode_h55",
            "第五人格",
            "选「跟随面板」则沿用 Safari 面板选择。",
            "跟随面板",
            [
                "跟随面板",
                "官服iOS",
                "官服安卓",
                "4399",
                "B站",
                "华为",
                "荣耀",
                "VIVO",
                "OPPO",
                "微信",
                "QQ",
                "九游",
            ],
        ],
        [
            "mode_g37",
            "阴阳师",
            "选「跟随面板」则沿用 Safari 面板选择。",
            "跟随面板",
            [
                "跟随面板",
                "官服iOS",
                "官服安卓",
                "4399",
                "B站",
                "华为",
                "荣耀",
                "VIVO",
                "OPPO",
                "微信",
                "QQ",
            ],
        ],
        [
            "mode_u5",
            "蛋仔派对",
            "选「跟随面板」则沿用 Safari 面板选择。",
            "跟随面板",
            [
                "跟随面板",
                "官服iOS",
                "官服安卓",
                "4399",
                "华为",
                "荣耀",
                "VIVO",
                "OPPO",
                "微信",
                "QQ",
                "快手",
                "233乐园",
            ],
        ],
        [
            "mode_ma78",
            "实况足球",
            "选「跟随面板」则沿用 Safari 面板选择。",
            "跟随面板",
            ["跟随面板", "官服iOS", "官服安卓", "华为", "荣耀", "VIVO", "九游"],
        ],
    ],
};

export default moduleConfig;
