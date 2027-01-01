import type { EngineCore, JsonObject } from "../core/types";
import type { ChannelContract } from "./channel-contract";

export type { JsonObject };

export type ServiceHandler = (...args: unknown[]) => Promise<JsonObject> | JsonObject;

// Type-only view of a value the surrounding code already treats as an object.
// Runtime is unchanged: property reads still happen on the original value.
export function asFields(value: unknown): JsonObject {
    return value as JsonObject;
}

export interface ServiceCtx extends EngineCore {
    channelTraits(channelId: unknown): ChannelContract | null;
    listChannelContracts(): ChannelContract[];
    buildChannelModeAliases(): Record<string, string>;
    buildChannelDisplayNames(extra?: unknown): Record<string, string>;
    matchChannelRequest(url: unknown): null | (() => unknown);
    matchChannelResponse(url: unknown): null | (() => unknown);
    clearChannelPendingSlots(state: unknown, gid: unknown, channelId?: unknown): void;
    prepareChannelSession(
        state: unknown,
        gid: unknown,
        ch: unknown,
        force?: unknown,
    ): Promise<JsonObject | null>;
    verifyChannelSession(state: unknown, gid: unknown, ch: unknown): Promise<JsonObject>;
    getParamModeOverride(gameId?: unknown): string;
    getEffectiveMode(state: unknown, gid: unknown): string;
    handleMpayCreateLoginRequest(...args: unknown[]): unknown;
    handleMpayCreateLoginResponse(...args: unknown[]): unknown;
    handleMpayExchangeTokenRequest(...args: unknown[]): unknown;
    handleMpayExchangeTokenResponse(...args: unknown[]): unknown;
    handleMpayUsersApiRequest(...args: unknown[]): unknown;
    handleMpayGameUserRequest(...args: unknown[]): unknown;
    handleMpayLoginMethodsResponse(...args: unknown[]): unknown;
    handleMpayConfigResponse(...args: unknown[]): unknown;
    handleMpayQrQueryResponse(...args: unknown[]): unknown;
    findSavedQrUser(...args: unknown[]): JsonObject | null;
    parseJwtExp(token: unknown): number;
    refreshNeteaseQrAccessToken(...args: unknown[]): Promise<JsonObject>;
    replaySavedQrUniSauth(...args: unknown[]): Promise<{ body?: unknown; statusCode?: unknown }>;
    syncSavedQrOauth2(...args: unknown[]): unknown;
    handleUniSauthRequest(...args: unknown[]): unknown;
    handleUniSauthResponse(...args: unknown[]): unknown;
    handlePanel(...args: unknown[]): unknown;
    summarizeState(...args: unknown[]): unknown;
    buildBridgeUserResp(...args: unknown[]): JsonObject;
    getUrlQueryParam(...args: unknown[]): string;
    mpayInvalidBodyReply(...args: unknown[]): unknown;
    shortMpayGameId(...args: unknown[]): string;
    isQrBridgeReady(...args: unknown[]): boolean;
    replaceUrlQueryParam(...args: unknown[]): string;
    findBridgePendingByUuid(...args: unknown[]): unknown;
    clearPendingForGame(...args: unknown[]): unknown;
    ensurePanelToken(...args: unknown[]): string;
    modeResponse(...args: unknown[]): unknown;
    panelTokenValid(...args: unknown[]): boolean;
    renderPanelHtml(...args: unknown[]): string;
    startRedirectLogin(...args: unknown[]): unknown;
    buildSimulatorSauthStr(
        seed: unknown,
        loginCh: unknown,
        appCh: unknown,
        username: unknown,
        strict: unknown,
        uid: unknown,
    ): string;
    updateContentLength(headers: unknown, body: unknown): void;
    pollBiliQr: ServiceHandler;
    pollHuaweiQr: ServiceHandler;
    pollHonorQr: ServiceHandler;
    pollVivoQr: ServiceHandler;
    vivoUseSubAccount: ServiceHandler;
    pollOppoQr: ServiceHandler;
    pollMyAppQr: ServiceHandler;
    pollMyAppQqQr: ServiceHandler;
    ucSendSms: ServiceHandler;
    ucSwitchSubAccount: ServiceHandler;
    ucLoginBySms: ServiceHandler;
    handleKuaishouCallback: ServiceHandler;
    m233CaptchaCreate: ServiceHandler;
    m233CaptchaVerify: ServiceHandler;
    m233AppSendSms: ServiceHandler;
    m233AppLoginBySms: ServiceHandler;
}
