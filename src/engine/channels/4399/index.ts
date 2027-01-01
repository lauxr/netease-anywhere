import type { ChannelCtx } from "../types";
import { installContract } from "./contract";
import { install4399 } from "./login";

export function createChannel4399(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    install4399(ctx);
    installContract(ctx);
    return ctx.__contract;
}
