import type { ServiceCtx } from "../types";
import { installUniSauthRequest } from "./request";
import { installUniSauthResponse } from "./response";
import { installUniSauthSeed } from "./seed";

export function createUniSauth(deps: ServiceCtx) {
    const ctx = Object.assign({}, deps) as ServiceCtx;
    installUniSauthSeed(ctx);
    installUniSauthRequest(ctx);
    installUniSauthResponse(ctx);
    return {
        handleUniSauthRequest: ctx.handleUniSauthRequest,
        handleUniSauthResponse: ctx.handleUniSauthResponse,
    };
}
