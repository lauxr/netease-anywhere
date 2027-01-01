// Panel mode catalog.
export interface ModeConfig {
    id: string;
    name: string;
    shortName: string;
    desc: string;
    auth: string;
}
export const MODES: ModeConfig[] = [
    { id: "ios", name: "网易官服iOS", shortName: "官服 iOS", desc: "原生 iOS 登录", auth: "none" },
    {
        id: "official",
        name: "网易官服安卓",
        shortName: "官服安卓",
        desc: "官服安卓登录，支持原生扫码登录",
        auth: "none",
    },
    {
        id: "4399com",
        name: "4399 渠道服",
        shortName: "4399",
        desc: "Safari 网页授权",
        auth: "redirect",
    },
    {
        id: "bilibili_sdk",
        name: "B 站渠道服",
        shortName: "B站",
        desc: "B站 App 扫码登录",
        auth: "qr",
    },
    {
        id: "huawei",
        name: "华为渠道服",
        shortName: "华为",
        desc: "扫码或网页登录华为账号",
        auth: "qr_web",
    },
    {
        id: "honor_sdk",
        name: "荣耀渠道服",
        shortName: "荣耀",
        desc: "扫码或网页登录荣耀账号",
        auth: "qr_web",
    },
    {
        id: "nearme_vivo",
        name: "VIVO 渠道服",
        shortName: "VIVO",
        desc: "扫码或网页登录 VIVO 账号 · 支持切换小号",
        auth: "redirect",
    },
    {
        id: "oppo",
        name: "OPPO 渠道服",
        shortName: "OPPO",
        desc: "扫码或网页登录 OPPO 欢太账号 · 支持切换小号",
        auth: "redirect",
    },
    {
        id: "myapp",
        name: "应用宝（微信）",
        shortName: "微信",
        desc: "微信扫码授权",
        auth: "qr_img",
    },
    {
        id: "myapp_qq",
        name: "应用宝（QQ）",
        shortName: "QQ",
        desc: "QQ 扫码或本机 QQ 授权",
        auth: "qr_web",
    },
    {
        id: "uc_platform",
        name: "九游渠道服",
        shortName: "九游",
        desc: "手机号短信验证码登录 · 支持切换小号",
        auth: "sms",
    },
    {
        id: "kuaishou_new",
        name: "快手渠道服",
        shortName: "快手",
        desc: "Safari 网页授权登录",
        auth: "redirect",
    },
    {
        id: "m233",
        name: "233 乐园渠道服",
        shortName: "233乐园",
        desc: "手机号短信验证码登录",
        auth: "sms",
    },
];
