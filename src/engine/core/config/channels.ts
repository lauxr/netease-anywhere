// Per-channel protocol constants shared by every game.
export interface ChannelCommonConfig {
    channel: string;
    oauthApi: string;
    refreshApi: string;
    ua: string;
    qrGenUrl: string;
    qrPollUrl: string;
    autoLoginUrl: string;
    qrHost: string;
    asHost: string;
    oauthHost: string;
    gameApi: string;
    ver: string;
    accountAppId: string;
    accountVer: string;
    ifaceVer: string;
    gameCenterApi: string;
    apkVer: number;
    apkVerName: string;
    coreVer: number;
    areaId: string;
    chId: string;
    amsPkg: string;
    sites: Record<string, string[]>;
    loginUrl: string;
    getBaseUrl: string;
    useUrl: string;
    webviewUa: string;
    pkgAccountSdk: string;
    pkgHost: string;
    appVersion: number;
    appVersionStr: string;
    bizk: string;
    bizkSecret: string;
    bizAppKey: string;
    appId: string;
    pkgNameSign: string;
    openAccountBase: string;
    authVerifyBase: string;
    gameSdkBase: string;
    sign2Oak: string;
    sign2Salt: string;
    rsaBlobStoreNew: string;
    sigMagic: string;
    qqCodeKey: string;
    qqUa: string;
    clientSdkVer: string;
    initRsaVer: number;
    initRsaPubKeyB64: string;
    hostMap: Record<string, string>;
    defaultHost: string;
    oauthAuthorizeUrl: string;
    gameApiHost: string;
    pathGameLogin: string;
    pathRefreshToken: string;
    pathUserInfo: string;
    defaultAllinSdkVersion: string;
    defaultKwaiSdkVersion: string;
    defaultSdkVersion: string;
    defaultAppChannel: string;
    defaultScope: string;
    defaultLoginChannel: string;
    appApiBaseUrl: string;
    pathAppSendSms: string;
    pathAppPhoneLogin: string;
    pathAppTokenRenew: string;
    pathCaptchaCreate: string;
    pathCaptchaVerify: string;
    captchaBizCode: string;
    captchaType: string;
    appVersionCode: string;
    ssoBaseUrl: string;
    pathEmpowerCheck: string;
    pathEmpowerToken: string;
    combineBaseUrl: string;
    pathSsoCheck: string;
    pathAccountCheck: string;
    defaultMpgSdkVersion: string;
    defaultCpId: string;
    defaultVersionName: string;
    defaultVersionCode: number;
    edVersion: string;
}
export const CHANNEL_COMMON = {
    m4399: {
        channel: "4399com",
        oauthApi: "https://m.4399api.com/openapiv2/oauth.html",
        refreshApi: "https://m.4399api.com/openapiv2/oauth-getinfobyrefresh.html",
        ua: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36",
    },
    bilibili: {
        channel: "bilibili_sdk",
        qrGenUrl: "https://wpg-api.biligame.com/api/pcg/qrcode/login/generate",
        qrPollUrl: "https://wpg-api.biligame.com/api/pcg/qrcode/login/status/poll",
        autoLoginUrl: "https://wpg-api.biligame.com/api/pcg/auto.login",
    },
    huawei: {
        channel: "huawei",
        qrHost: "https://id1.cloud.huawei.com",
        asHost: "https://setting1.hicloud.com",
        oauthHost: "https://oauth-login.platform.hicloud.com",
        gameApi: "https://jgw-drcn.jos.dbankcloud.cn/gameservice/api/gbClientApi",
        ver: "53000",
        ua: "com.huawei.hwid/5.3.0.312 (Linux; Android 12; SM-G9910) RestClient/5.3.0.312",
    },
    honor: {
        channel: "honor_sdk",
        accountAppId: "com.hihonor.id",
        accountVer: "9.0.2.351",
        ifaceVer: "60101",
        gameCenterApi: "https://gamecenter-api-drcn.hispace.hihonorcloud.com",
        apkVer: 20014303,
        apkVerName: "2.0.14.301",
        coreVer: 80014303,
        areaId: "1",
        chId: "HONOR_01",
        amsPkg: "com.hihonor.gameassistant.gameservice",
        sites: {
            1: [
                "hnid-drcn.cloud.hihonor.com",
                "hnid-drcn.platform.hihonorcloud.com",
                "login.platform.hihonorcloud.com",
            ],
            5: [
                "hnid-dra.cloud.hihonor.com",
                "hnid-dra.platform.hihonorcloud.com",
                "hnoauth-login-dra.cloud.hihonor.com",
            ],
            7: [
                "hnid-dre.cloud.hihonor.com",
                "hnid-dre.platform.hihonorcloud.com",
                "hnoauth-login-dre.cloud.hihonor.com",
            ],
            8: [
                "hnid-drru.cloud.hihonor.com",
                "hnid-drru.platform.hihonorcloud.com",
                "hnoauth-login-drru.cloud.hihonor.com",
            ],
        },
    },
    vivo: {
        channel: "nearme_vivo",
        loginUrl:
            "https://passport.vivo.com.cn/#/login?client_id=67&redirect_uri=https%3A%2F%2Fjoint.vivo.com.cn%2Fgame-subaccount-login%3Ffrom%3Dlogin&cha=1",
        getBaseUrl: "https://joint.vivo.com.cn/h5/union/get",
        useUrl: "https://joint.vivo.com.cn/h5/union/use",
        ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/105.0.0.0 Safari/537.36 Edg/105.0.1343.27",
    },
    oppo: {
        channel: "oppo",
        loginUrl: "https://muc.heytap.com/account-external-sdk/login",
        webviewUa:
            "Mozilla/5.0 (Linux; Android 12.0.0; MI=8 Build/V417IR; wv) " +
            "AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/101.0.4951.61 " +
            "Safari/537.36 DayNight/0 ColorOSVersion/ language/zh languageTag/zh-CN " +
            "locale/zh_CN timeZone/Asia/Shanghai model/MI appPackageName/com.heytap.htms " +
            "appVersion/2012701 foldMode/ largeScreen/false displayWidth/1600 displayHeight/864 " +
            "realScreenWidth/1600 realScreenHeight/900 navHeight/72 isThird/1 X-BusinessSystem/other " +
            "hardwareType/Mobile isMagicWindow/0 isTalkBackState/0 JSBridge/2 ClientType/UserCenter " +
            "usercenter/2.1.27_efe796d_250819_outgoing_dom_f91d222_250808 WebFitMethod/1 switchHost/1 " +
            "localstorageEncrypt/1 deepThemeColor/rgba(0,189,19,1.0) themeColor/rgba(0,189,19,1.0) " +
            "isPanel/0 regionCode/CN Business/account",
        pkgAccountSdk: "com.oplus.account.open.sdk",
        pkgHost: "com.heytap.htms",
        appVersion: 2012701,
        appVersionStr: "2012701",
        bizk: "3cd48b0c781835478b0a1783a9eff0c9",
        bizkSecret: "6CyfIPKEDKF0RIR3fdtFsQ==",
        bizAppKey: "cd73441423364d90a6ac6fe2bc727542",
        appId: "31288517",
        pkgNameSign: "00e7ec6745698936072925f64fc2a3e8",
        openAccountBase: "https://uc-client-cn.heytapmobi.com",
        authVerifyBase: "https://client-uc.heytapmobi.com",
        gameSdkBase: "https://isdk.heytapmobi.com",
        sign2Oak: "a78b923440df20ce",
        sign2Salt: "a31cfccd172003e00f5ac59c95387a3b",
        rsaBlobStoreNew:
            "STORENEW" +
            "MIICeAIBADANBgkqhkiG9w0BAQEFAASCAmIwggJeAgEAAoGBANYFY/UJGSzhIhpx6YM5KJ9yRHc7YeURxzb9tDvJvMfENHlnP3DtVkOIjERbpsSd76fjtZnMWY60TpGLGyrNkvuV40L15JQhHAo9yURpPQoI0eg3SLFmTEI/MUiPRCwfwYf2deqKKlsmMSysYYHX9JiGzQuWiYZaawxprSuiqDGvAgMBAAECgYEAtQ0QV00gGABISljNMy5aeDBBTSBWG2OjxJhxLRbndZM81OsMFysgC7dq+bUS6ke1YrDWgsoFhRxxTtx/2gDYciGp/c/h0Td5pGw7T9W6zo2xWI5oh1WyTnn0Xj17O9CmOk4fFDpJ6bapL+fyDy7gkEUChJ9+p66WSAlsfUhJ2TECQQD5sFWMGE2IiEuz4fIPaDrNSTHeFQQr/ZpZ7VzB2tcG7GyZRx5YORbZmX1jR7l3H4F98MgqCGs88w6FKnCpxDK3AkEA225CphAcfyiH0ShlZxEXBgIYt3V8nQuc/g2KJtiV6eeFkxmOMHbVTPGkARvt5VoPYEjwPTg43oqTDJVtlWagyQJBAOvEeJLno9aHNExvznyD4/pR4hec6qqLNgMyIYMfHCl6d3UodVvC1HO1/nMPl+4GvuRnxuoBtxj/PTe7AlUbYPMCQQDOkf4sVv58tqslO+I6JNyHy3F5RCELtuMUR6rG5x46FLqqwGQbO8ORq+m5IZHTV/Uhr4h6GXNwDQRh1EpVW0gBAkAp/v3tPI1riz6UuG0I6uf5er26yl5evPyPrjrD299L4Qy/1EIunayC7JYcSGlR01+EDYYgwUkec+QgrRC/NstV",
    },
    myapp: {
        channel: "myapp",
        sigMagic: "5C2F##3[6$^(68#%#D3E96;]35q#FB46",
        qqCodeKey: "yyb@cloud_game:CQ8FA#",
        qqUa: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    },
    uc: {
        channel: "uc_platform",
        appId: "17",
        clientSdkVer: "9.8.1.4",
        initRsaVer: 1,
        initRsaPubKeyB64:
            "MFwwDQYJKoZIhvcNAQEBBQADSwAwSAJBAKjnX9Dkb4gVT2PbXg9QLPUS" +
            "moOQndKra4wfGwub16R/zjdqLJgDo6DisetD4diIw/1gjdSU+6nCEaiK" +
            "+5a9F/8CAwEAAQ==",
        hostMap: {
            "unifiedAccount.sendSmsCode": "sdk-account.9game.cn",
            "unifiedAccount.loginBySmsCode": "sdk-account.9game.cn",
        },
        defaultHost: "sdk.9game.cn",
    },
    kuaishou: {
        channel: "kuaishou_new",
        oauthAuthorizeUrl: "https://open.kuaishou.com/oauth2/authorize",
        gameApiHost: "https://game-channel.gamed.kuaishou.com",
        pathGameLogin: "/game/login?platform=ks",
        pathRefreshToken: "/game/refresh_token",
        pathUserInfo: "/game/user_info",
        defaultAllinSdkVersion: "1.22.0",
        defaultKwaiSdkVersion: "1.5.0.465-full",
        defaultSdkVersion: "1.5.0.465",
        defaultAppChannel: "kuaishou_new",
        defaultScope: "user_info",
    },
    m233: {
        channel: "m233",
        defaultLoginChannel: "233leyuan",
        defaultAppChannel: "allysdk.233leyuan",
        appApiBaseUrl: "https://api.233lyly.com",
        pathAppSendSms: "/auth/v1/sms/phone/login/with/length",
        pathAppPhoneLogin: "/auth/v1/phone/login",
        pathAppTokenRenew: "/auth/v1/double/token/renew",
        pathCaptchaCreate: "/verification/captcha/create",
        pathCaptchaVerify: "/verification/captcha/verify",
        captchaBizCode: "ly_login_1wd65k6j",
        captchaType: "blockPuzzle",
        appVersionCode: "4918769",
        ssoBaseUrl: "https://sso.233lyly.com",
        pathEmpowerCheck: "/sso/sdk/empower/v2/check",
        pathEmpowerToken: "/sso/sdk/empower/v2/auth/token",
        combineBaseUrl: "https://combine.233lyly.com/",
        pathSsoCheck: "combine/auth/v2/account/sso/check",
        pathAccountCheck: "combine/auth/v2/account/check",
        defaultMpgSdkVersion: "30222",
        defaultCpId: "168061",
        defaultVersionName: "1.0.0",
        defaultVersionCode: 100,
        edVersion: "AO",
    },
};
