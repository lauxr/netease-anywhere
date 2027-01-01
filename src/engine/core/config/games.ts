// Per-game channel parameters and signing keys.
export interface GameChannelConfig {
    [key: string]: unknown;
}
export interface GameConfig {
    name: string;
    sign_key: string;
    app_scheme: string;
    disable_select_platform?: boolean;
    inject_platform_prop?: boolean;
    use_simulator_bridge?: boolean;
    qr_code_params?: Record<string, string>;
    channels: Record<string, GameChannelConfig>;
}
export const GAMES: Record<string, GameConfig> = {
    ma75: {
        name: "光·遇",
        sign_key: "lM8jwFDFbrbKABNJr3IAKZHyavfDQfHu",
        app_scheme: "com.netease.mpay.2jfepsztqu7vc0fg",
        disable_select_platform: true,
        channels: {
            "4399com": {
                game_key: "114816",
                package_name: "com.netease.sky.m4399",
                sdk_version: "3.16.0",
                game_version: "0.14.0",
                game_version_code: 140,
            },
            bilibili_sdk: {
                bili_game_id: "833",
                app_key: "h9Ejat5tFh81cq8",
                sdk_version: "5.9.6",
            },
            huawei: {
                app_id: "100685413",
                cp_id: "900086000000106632",
                package_name: "com.netease.sky.huawei",
                sdk_version: "6.1.0.301",
            },
            honor_sdk: {
                app_id: "104450825",
                cp_id: "109999802650",
                package_name: "com.netease.sky.honor",
                sdk_version: "2.0.17.301",
            },
            nearme_vivo: {
                package_name: "com.netease.sky.vivo",
                sdk_version: "4.7.2.0",
            },
            myapp: {
                wx_app_id: "wx365db603f56bf4da",
                offer_id: "1109425751",
                sdk_version: "2.2.2",
            },
            uc_platform: {
                uc_game_id: 918836,
                version_code: 412659,
                version_name: "0.16.5",
                sdk_version: "9.7.12.0",
            },
            m233: {
                app_key: "168061442297",
                cp_id: "168061",
                login_channel: "233leyuan",
                app_channel: "allysdk.233leyuan",
                package_name: "com.netease.sky.meta",
                version_name: "0.17.0",
                version_code: 431999,
                mpg_sdk_version: "30222",
                sdk_version: "3.2.22",
            },
        },
    },
    g66: {
        name: "明日之后",
        sign_key: "-BQb6RCHHhYI1ADS6pJigOehE-sITVya",
        app_scheme: "com.netease.mpay.rkga1gfecirghixi",
        inject_platform_prop: true,
        channels: {
            "4399com": {
                game_key: "114816",
                package_name: "com.netease.mrzh.m4399",
                sdk_version: "3.14.4",
            },
            huawei: {
                app_id: "100245697",
                cp_id: "900086000000106632",
                package_name: "com.netease.mrzh.huawei",
                sdk_version: "6.1.0.301",
            },
            honor_sdk: {
                app_id: "104451293",
                cp_id: "109999802650",
                package_name: "com.netease.mrzh.honor",
                sdk_version: "2.0.15.301",
            },
            nearme_vivo: {
                package_name: "com.netease.mrzh.vivo",
                sdk_version: "4.9.1.0",
            },
            oppo: {
                package_name: "com.netease.mrzh.nearme.gamecenter",
                sdk_version: "6070105",
            },
            myapp: {
                wx_app_id: "wx0e002353baf972cb",
                offer_id: "1106958946",
                sdk_version: "2.2.2",
            },
            uc_platform: {
                uc_game_id: 833255,
                login_channel: "uc_platform",
                app_channel: "allysdk.uc_platform",
                version_code: 766,
                version_name: "5.0.766",
                sdk_version: "9.7.8.0",
            },
        },
    },
    h55: {
        name: "第五人格",
        sign_key: "SvShWXDcmogbZJoU3YWe3Su3Ci-mCRcw",
        app_scheme: "com.netease.id5",
        inject_platform_prop: true,
        channels: {
            "4399com": {
                game_key: "114816",
                package_name: "com.netease.dwrg.m4399",
                sdk_version: "3.16.0",
            },
            bilibili_sdk: {
                bili_game_id: "301",
                app_key: "h9Ejat5tFh81cq8",
                sdk_version: "5.9.6",
            },
            huawei: {
                app_id: "100129243",
                cp_id: "900086000000106632",
                package_name: "com.netease.dwrg.huawei",
                sdk_version: "6.1.0.301",
            },
            honor_sdk: {
                app_id: "104450525",
                cp_id: "109999802650",
                package_name: "com.netease.dwrg.honor",
                sdk_version: "2.0.14.301",
            },
            nearme_vivo: {
                package_name: "com.netease.dwrg5.vivo",
                sdk_version: "4.7.2.0",
            },
            oppo: {
                package_name: "com.netease.dwrg.nearme.gamecenter",
                sdk_version: "6070105",
            },
            myapp: {
                wx_app_id: "wxc88a4fdf253cb98c",
                offer_id: "1106682786",
                sdk_version: "2.2.2",
            },
            uc_platform: {
                uc_game_id: 800051,
                version_code: 262401653,
                version_name: "2026.0828.1653",
                sdk_version: "9.7.10.0",
            },
        },
    },
    g37: {
        name: "阴阳师",
        sign_key: "67NZ2Sw4p_QHNoSi1XTm7fJSb0-fpQVf",
        app_scheme: "com.netease.onmyoji",
        use_simulator_bridge: true,
        qr_code_params: {
            cv: "a5.21.0",
            app_channel: "netease.mumumnqmacos_cps_dev",
            qrcode_channel_type: "3",
        },
        channels: {
            "4399com": {
                game_key: "114816",
                package_name: "com.netease.onmyoji.m4399",
                sdk_version: "3.12.2",
            },
            bilibili_sdk: {
                bili_game_id: "166",
                app_key: "8dd76735d22d4191b4eefdc3152f79ac",
                sdk_version: "5.9.6",
            },
            huawei: {
                app_id: "10531189",
                cp_id: "900086000000106632",
                package_name: "com.netease.onmyoji.huawei",
                sdk_version: "6.1.0.301",
                extra_sdk_info: true,
            },
            honor_sdk: {
                app_id: "104451104",
                cp_id: "109999802650",
                package_name: "com.netease.onmyoji.honor",
                sdk_version: "2.0.14.301",
            },
            nearme_vivo: {
                package_name: "com.netease.onmyoji.vivo",
                sdk_version: "4.7.2.0",
            },
            oppo: {
                package_name: "com.netease.onmyoji.nearme.gamecenter",
                sdk_version: "6070105",
            },
            myapp: {
                wx_app_id: "wx29b9e58996008b84",
                offer_id: "1105545164",
                sdk_version: "2.2.2",
            },
        },
    },
    u5: {
        name: "蛋仔派对",
        sign_key: "AFhte0-UFSsBUxO3yaM747mxyQHGiG06",
        app_scheme: "com.netease.mpay.kkgdif1xbdak0jbe",
        inject_platform_prop: true,
        channels: {
            "4399com": {
                game_key: "114816",
                package_name: "com.netease.party.m4399",
                sdk_version: "3.14.4",
            },
            huawei: {
                app_id: "103596439",
                cp_id: "900086000000106632",
                package_name: "com.netease.party.huawei",
                sdk_version: "6.1.0.301",
            },
            honor_sdk: {
                app_id: "104450728",
                cp_id: "109999802650",
                package_name: "com.netease.party.honor",
                sdk_version: "2.0.17.301",
            },
            nearme_vivo: {
                package_name: "com.netease.party.vivo",
                sdk_version: "4.7.2.0",
            },
            oppo: {
                package_name: "com.netease.party.nearme.gamecenter",
                sdk_version: "6070105",
            },
            myapp: {
                wx_app_id: "wx7869269b36f12fb3",
                offer_id: "1112051453",
                sdk_version: "2.2.2",
            },
            kuaishou_new: {
                app_id: "ks700309745414378879",
                package_name: "com.netease.party.kuaishou",
                sdk_version: "1.5.0.465",
            },
            m233: {
                app_key: "1239037058",
                cp_id: "168061",
                login_channel: "233leyuan",
                app_channel: "233leyuan",
                package_name: "com.netease.party.meta",
                version_name: "1.0.313",
                version_code: 313,
                mpg_sdk_version: "30218",
                sdk_version: "3.2.18",
            },
        },
    },
    ma78: {
        name: "实况足球",
        sign_key: "QFfWa20Aj-kErIZJULkRbVIvgfSme676",
        app_scheme: "com.netease.mpay.ju9uxziadyhvbotf",
        inject_platform_prop: true,
        qr_code_params: {
            cv: "a5.21.0",
            app_channel: "netease.mumumnqmacos_cps_dev",
            qrcode_channel_type: "3",
        },
        channels: {
            huawei: {
                app_id: "100190221",
                cp_id: "900086000000106632",
                package_name: "com.netease.pes.huawei",
                sdk_version: "6.13.0.300",
                openid_auth: true,
            },
            honor_sdk: {
                app_id: "104451084",
                cp_id: "109999802650",
                package_name: "com.netease.pes.honor",
                sdk_version: "2.0.17.301",
            },
            nearme_vivo: {
                package_name: "com.netease.pes.vivo",
                sdk_version: "4.7.2.0",
            },
            uc_platform: {
                uc_game_id: 546815,
                version_code: 311010002,
                version_name: "11.1.0",
                sdk_version: "9.7.12.0",
            },
        },
    },
};
