import type { ChannelCtx } from "../types";
import { installM233Api } from "./api";
import { installContract } from "./contract";
import { installM233Login } from "./login";
import { installM233Session } from "./session";

export function createChannelM233(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installM233Api(ctx);
    installM233Login(ctx);
    installM233Session(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, {
        m233CaptchaCreate: ctx.m233CaptchaCreate,
        m233CaptchaVerify: ctx.m233CaptchaVerify,
        m233AppSendSms: ctx.m233AppSendSms,
        m233AppLoginBySms: ctx.m233AppLoginBySms,
    });
}
