import type { ServiceCtx } from "../types";
import { installMpayExchange } from "./exchange";
import { installMpayHelpers } from "./helpers";
import { installMpayQr } from "./qr";
import { installMpaySavedQr } from "./saved-qr";
import { installMpayUsers } from "./users";

export function createMpayBridge(deps: ServiceCtx) {
    const ctx = Object.assign({}, deps) as ServiceCtx;
    installMpayHelpers(ctx);
    installMpayQr(ctx);
    installMpayExchange(ctx);
    installMpaySavedQr(ctx);
    installMpayUsers(ctx);
    return {
        getParamModeOverride: ctx.getParamModeOverride,
        getEffectiveMode: ctx.getEffectiveMode,
        handleMpayCreateLoginRequest: ctx.handleMpayCreateLoginRequest,
        handleMpayCreateLoginResponse: ctx.handleMpayCreateLoginResponse,
        handleMpayExchangeTokenRequest: ctx.handleMpayExchangeTokenRequest,
        handleMpayExchangeTokenResponse: ctx.handleMpayExchangeTokenResponse,
        handleMpayUsersApiRequest: ctx.handleMpayUsersApiRequest,
        handleMpayGameUserRequest: ctx.handleMpayGameUserRequest,
        handleMpayLoginMethodsResponse: ctx.handleMpayLoginMethodsResponse,
        handleMpayConfigResponse: ctx.handleMpayConfigResponse,
        handleMpayQrQueryResponse: ctx.handleMpayQrQueryResponse,
        findSavedQrUser: ctx.findSavedQrUser,
        parseJwtExp: ctx.parseJwtExp,
        refreshNeteaseQrAccessToken: ctx.refreshNeteaseQrAccessToken,
        replaySavedQrUniSauth: ctx.replaySavedQrUniSauth,
        syncSavedQrOauth2: ctx.syncSavedQrOauth2,
    };
}
