import type { ChannelCtx } from "../types";
import { installKuaishouApi } from "./api";
import { installContract } from "./contract";
import { installKuaishouLogin } from "./login";
import { installKuaishouOauth } from "./oauth";
import { installKuaishouSession } from "./session";

export function createChannelKuaishou(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installKuaishouApi(ctx);
    installKuaishouLogin(ctx);
    installKuaishouSession(ctx);
    installKuaishouOauth(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, { handleKuaishouCallback: ctx.handleKuaishouCallback });
}
