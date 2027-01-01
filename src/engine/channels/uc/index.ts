import type { ChannelCtx } from "../types";
import { installUcApi } from "./api";
import { installContract } from "./contract";
import { installUcLogin } from "./login";
import { installUcRecheck } from "./recheck";
import { installUcSession } from "./session";

export function createChannelUc(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installUcApi(ctx);
    installUcRecheck(ctx);
    installUcLogin(ctx);
    installUcSession(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, {
        ucSendSms: ctx.ucSendSms,
        ucSwitchSubAccount: ctx.ucSwitchSubAccount,
        ucLoginBySms: ctx.ucLoginBySms,
    });
}
