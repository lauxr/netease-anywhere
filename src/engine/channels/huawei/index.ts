import type { ChannelCtx } from "../types";
import { installHuaweiApi } from "./api";
import { installContract } from "./contract";
import { installHuaweiLogin } from "./login";
import { installHuaweiSession } from "./session";

export function createChannelHuawei(deps: ChannelCtx) {
    const ctx = Object.assign({}, deps) as ChannelCtx;
    installHuaweiApi(ctx);
    installHuaweiLogin(ctx);
    installHuaweiSession(ctx);
    installContract(ctx);
    return Object.assign(ctx.__contract, { hwCtrId: ctx.hwCtrId, pollHuaweiQr: ctx.pollHuaweiQr });
}
