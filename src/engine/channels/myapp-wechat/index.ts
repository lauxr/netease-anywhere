import type { ChannelCtx } from "../types";
import { installContract } from "./contract";
import { installMyAppWechat } from "./login";

export function createChannelMyAppWechat(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installMyAppWechat(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, {
        ysdkSig: ctx.ysdkSig,
        fetchNickJsonShortTimeout: ctx.fetchNickJsonShortTimeout,
        pollMyAppQr: ctx.pollMyAppQr,
    });
}
