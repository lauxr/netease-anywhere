import type { ChannelCtx } from "../types";
import { installContract } from "./contract";
import { installMyAppQqLogin } from "./login";
import { installMyAppQqOauth } from "./oauth";
import { installMyAppQqSession } from "./session";

export function createChannelMyAppQq(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installMyAppQqOauth(ctx);
    installMyAppQqLogin(ctx);
    installMyAppQqSession(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, { pollMyAppQqQr: ctx.pollMyAppQqQr });
}
