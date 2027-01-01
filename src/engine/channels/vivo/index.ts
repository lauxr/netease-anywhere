import type { ChannelCtx } from "../types";
import { installVivoApi } from "./api";
import { installVivoCallback } from "./callback";
import { installContract } from "./contract";
import { installVivoLogin } from "./login";
import { installVivoSession } from "./session";

export function createChannelVivo(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installVivoApi(ctx);
    installVivoCallback(ctx);
    installVivoLogin(ctx);
    installVivoSession(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, {
        pollVivoQr: ctx.pollVivoQr,
        vivoUseSubAccount: ctx.vivoUseSubAccount,
    });
}
