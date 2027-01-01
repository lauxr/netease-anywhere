import type { EngineCore, JsonObject } from "../core/types";

export type { JsonObject };

export interface ChannelSauthOptions {
    escapeSlash?: boolean;
    strictUrlEncodeValues?: boolean;
}

export interface ChannelCredential {
    [key: string]: unknown;
}

export interface ChannelState {
    [key: string]: unknown;
}

export interface ChannelContract {
    id: string;
    displayName: string;
    modeAliases: string[];
    accountId(cred: ChannelCredential): string;
    prepare(state: ChannelState, gameId: string, force?: boolean): Promise<unknown>;
    provenValid?(cred: ChannelCredential, nowSec: number): boolean;
    startLogin?(state: ChannelState, gameId: string): unknown | Promise<unknown>;
    startQr?(state: ChannelState, gameId: string): unknown | Promise<unknown>;
    pendingKey?: string;
    pendingRedirectUrl?(existing: ChannelState): string;
    subAccountField?: string;
    verify?(state: ChannelState, gameId: string): Promise<unknown>;
    isProvenAdult?(cred: ChannelCredential): boolean;
    sauthOptions?: ChannelSauthOptions;
    matchRequest?(url: string): null | (() => Promise<unknown>);
    matchResponse?(url: string): null | (() => Promise<unknown>);
}

// Type-only view. Runtime property reads stay on the original value.
export interface JsonView {
    [key: string]: unknown;
}

export function asJson(value: unknown): JsonView {
    return value as JsonView;
}

// Callers treat a missing account id as falsy and fall back to a generated id.
// Returning "" keeps that path and stops undefined from leaking out of the contract.
export function channelAccountId(...candidates: unknown[]): string {
    for (const value of candidates) {
        if (!value) continue;
        const text = String(value).trim();
        if (text) return text;
    }
    return "";
}

export type ChannelFn = (...args: unknown[]) => JsonView;

export interface ChannelCtx extends EngineCore {
    __contract: ChannelContract;
    KUAISHOU_RECHECK_MS: unknown;
    OPPO_ID_V1: {
        baseUrl: string;
        signKey: string;
        signSecret: string;
        acAppKey: string;
        rsaPubSpki: string;
        sceneWeb: string;
        sceneAndroidSdk: string;
        captchaAppId: string;
        captchaDomain: string;
    };
    completeOppoWebLogin: ChannelFn;
    decodeJsEscapes: (...args: unknown[]) => string;
    ensureHuaweiDevice: ChannelFn;
    ensureKuaishouDevice: ChannelFn;
    ensureM233Device: ChannelFn;
    ensureOppoDevice: ChannelFn;
    exchangeMyAppQqCode: ChannelFn;
    fetchNickJsonShortTimeout: ChannelFn;
    handle4399CallbackResponse: ChannelFn;
    handleKuaishouOauthResponse: ChannelFn;
    handleOppoBridgeRequest: ChannelFn;
    handleOppoWebRequest: ChannelFn;
    handleOppoWebResponse: ChannelFn;
    handleVivoCallbackResponse: ChannelFn;
    hwCtrId: () => string;
    hwPost: ChannelFn;
    isOppoWebActive: ChannelFn;
    isQqHttpsUrl: ChannelFn;
    kuaishouBuildLoginUrl: ChannelFn;
    kuaishouEffectiveExpireAt: (cred: unknown) => number;
    kuaishouExchangeOauthCode: ChannelFn;
    kuaishouMatchCallbackLocation: (...args: unknown[]) => string;
    kuaishouQueryUserInfo: ChannelFn;
    kuaishouRealnameType: (...args: unknown[]) => number;
    kuaishouRefreshGameToken: ChannelFn;
    m233RefreshAccount: ChannelFn;
    m233RefreshViaAppToken: ChannelFn;
    m233RenewAppToken: ChannelFn;
    oppoAuthorizeOpenAccount: ChannelFn;
    oppoBuildVerifyUrl: ChannelFn;
    oppoBuildVipHeaders: ChannelFn;
    oppoCallGameSdkLatestRole: ChannelFn;
    oppoCallGameSdkLogin: ChannelFn;
    oppoFormatRoleAccounts: ChannelFn;
    oppoInjectHtml: ChannelFn;
    oppoPickSecondaryToken: ChannelFn;
    oppoRefreshOpenAccount: ChannelFn;
    parsePtuiCb: ChannelFn;
    pollOppoQr: ChannelFn;
    prepare4399Session: ChannelFn;
    prepareBiliSession: ChannelFn;
    prepareHonorSession: ChannelFn;
    prepareHuaweiSession: ChannelFn;
    prepareKuaishouSession: ChannelFn;
    prepareM233Session: ChannelFn;
    prepareMyAppQqSession: ChannelFn;
    prepareMyAppSession: ChannelFn;
    prepareOppoSession: ChannelFn;
    prepareUcSession: ChannelFn;
    prepareVivoSession: ChannelFn;
    qqHash33: ChannelFn;
    qqMergeCookies: ChannelFn;
    renderUcRecheckCallbackHtml: ChannelFn;
    resolveQqOAuthFromRedirect: ChannelFn;
    resolveRelativeUrl: (...args: unknown[]) => string;
    start4399Login: ChannelFn;
    startBiliQr: ChannelFn;
    startHonorQr: ChannelFn;
    startHuaweiQr: ChannelFn;
    startMyAppQqQr: ChannelFn;
    startMyAppQr: ChannelFn;
    startOppoQr: ChannelFn;
    startVivoQr: ChannelFn;
    ucBuildRecheckReply: ChannelFn;
    ucCallApi: ChannelFn;
    ucCallWithSiReinit: ChannelFn;
    ucFetchAllSubAccounts: ChannelFn;
    ucForceReinitSi: ChannelFn;
    ucInitConfig: ChannelFn;
    ucIsRecheckCode: ChannelFn;
    ucLoginByServiceTicket: ChannelFn;
    ucMergeSubAccounts: ChannelFn;
    ucSmsNeedsReinit: ChannelFn;
    verifyMyAppQqImplicit: ChannelFn;
    verifyMyAppQqSession: ChannelFn;
    vivoFailHtml: ChannelFn;
    vivoFetchSubAccounts: ChannelFn;
    vivoFetchSubAccountsWithRetry: ChannelFn;
    vivoResultTransient: ChannelFn;
    vivoRetryHtml: ChannelFn;
    vivoUseSubAccount: ChannelFn;
    vivoUseSubAccountWithRetry: ChannelFn;
    ysdkSig: (...args: unknown[]) => string;
    pollBiliQr: ChannelFn;
    pollHonorQr: ChannelFn;
    pollHuaweiQr: ChannelFn;
    pollMyAppQr: ChannelFn;
    pollMyAppQqQr: ChannelFn;
    pollVivoQr: ChannelFn;
    handleKuaishouCallback: ChannelFn;
    m233CaptchaCreate: ChannelFn;
    m233CaptchaVerify: ChannelFn;
    m233AppSendSms: ChannelFn;
    m233AppLoginBySms: ChannelFn;
    ucSendSms: ChannelFn;
    ucSwitchSubAccount: ChannelFn;
    ucLoginBySms: ChannelFn;
    ensureHonorDevice: ChannelFn;
    honorAccountPost: ChannelFn;
    honorAggregateLogin: ChannelFn;
    honorConfigLogin: ChannelFn;
    honorExchangeOAuthCode: ChannelFn;
    m233AppPost: ChannelFn;
    m233AppRequest: ChannelFn;
    m233ExchangeSsoToken: ChannelFn;
    m233PngDims: ChannelFn;
}
