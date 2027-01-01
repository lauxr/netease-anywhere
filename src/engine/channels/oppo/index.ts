import type { ChannelCtx } from "../types";
import { installOppoApi } from "./api";
import { installContract } from "./contract";
import { installOppoLogin } from "./login";
import { installOppoSigning } from "./signing";
import { installOppoWeb } from "./web";

export function createChannelOppo(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installOppoSigning(ctx);
    installOppoWeb(ctx);
    installOppoLogin(ctx);
    installOppoApi(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, { pollOppoQr: ctx.pollOppoQr });
}
