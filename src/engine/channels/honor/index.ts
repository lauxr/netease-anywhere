import type { ChannelCtx } from "../types";
import { installHonorApi } from "./api";
import { installContract } from "./contract";
import { installHonorLogin } from "./login";
import { installHonorSession } from "./session";

export function createChannelHonor(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installHonorApi(ctx);
    installHonorLogin(ctx);
    installHonorSession(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, { pollHonorQr: ctx.pollHonorQr });
}
