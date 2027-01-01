import type { ChannelCtx } from "../types";
import { installContract } from "./contract";
import { installBilibili } from "./login";

export function createChannelBilibili(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installBilibili(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, { pollBiliQr: ctx.pollBiliQr });
}
