import { createChannel4399 } from "../channels/4399/index";
import { createChannelBilibili } from "../channels/bilibili/index";
import { createChannelHonor } from "../channels/honor/index";
import { createChannelHuawei } from "../channels/huawei/index";
import { createChannelKuaishou } from "../channels/kuaishou/index";
import { createChannelM233 } from "../channels/m233/index";
import { createChannelMyAppQq } from "../channels/myapp-qq/index";
import { createChannelMyAppWechat } from "../channels/myapp-wechat/index";
import { createChannelOppo } from "../channels/oppo/index";
import type { ChannelCtx } from "../channels/types";
import { createChannelUc } from "../channels/uc/index";
import { createChannelVivo } from "../channels/vivo/index";
import { createCore } from "../core/http";
import type { EngineEnv } from "../core/types";
import { createChannelRegistry } from "./channel-registry";
import { createChannelVerify } from "./channel-verify";
import { createMpayBridge } from "./mpay-bridge/index";
import { createPanelApi } from "./panel-api/index";
import { createRouter } from "./router";
import type { ServiceCtx } from "./types";
import { createUniSauth } from "./uni-sauth/index";

// ── Explicit Composition Root: wires core + 11 channels + 6 services ──
/**
 * Explicit composition root for a single request/response engine instance.
 * Instantiates `createCore(env)`, all 11 standalone `createChannel*(deps)` factories,
 * `createChannelRegistry(deps)`, and all service factories in DAG order.
 *
 * @param {Object} env Per-invocation Anywhere execution context (`phase`, `req`, `resp`, etc.).
 * @returns {{ main: () => Promise<void>, handleResponse: () => Promise<void>, isAllowedUpstreamUrl: (url: string) => boolean }}
 */
export function createEngine(env: EngineEnv) {
    const core = createCore(env);
    const registry = createChannelRegistry({
        isPlainObject: core.isPlainObject,
        setChannelAccountIdResolver: core.setChannelAccountIdResolver,
    });

    const ch4399 = createChannel4399(core as ChannelCtx);
    const chBilibili = createChannelBilibili(core as ChannelCtx);
    const chHuawei = createChannelHuawei(core as ChannelCtx);
    const chHonor = createChannelHonor(
        Object.assign({}, core, { hwCtrId: chHuawei.hwCtrId }) as ChannelCtx,
    );
    const chVivo = createChannelVivo(core as ChannelCtx);
    const chOppo = createChannelOppo(core as ChannelCtx);
    const chMyAppWechat = createChannelMyAppWechat(core as ChannelCtx);
    const chMyAppQq = createChannelMyAppQq(
        Object.assign({}, core, {
            ysdkSig: chMyAppWechat.ysdkSig,
            fetchNickJsonShortTimeout: chMyAppWechat.fetchNickJsonShortTimeout,
        }) as ChannelCtx,
    );
    const chUc = createChannelUc(core as ChannelCtx);
    const chKuaishou = createChannelKuaishou(core as ChannelCtx);
    const chM233 = createChannelM233(core as ChannelCtx);

    const allChannels = [
        ch4399,
        chBilibili,
        chHuawei,
        chHonor,
        chVivo,
        chOppo,
        chMyAppWechat,
        chMyAppQq,
        chUc,
        chKuaishou,
        chM233,
    ];
    for (const ch of allChannels) registry.registerChannelContract(ch);

    const verify = createChannelVerify(Object.assign({}, core, registry) as unknown as ServiceCtx);
    const bridge = createMpayBridge(Object.assign({}, core, registry) as unknown as ServiceCtx);
    const sauth = createUniSauth(Object.assign({}, core, registry, verify, bridge) as ServiceCtx);

    const channelMethods = {
        pollBiliQr: chBilibili.pollBiliQr,
        pollHuaweiQr: chHuawei.pollHuaweiQr,
        pollHonorQr: chHonor.pollHonorQr,
        pollVivoQr: chVivo.pollVivoQr,
        vivoUseSubAccount: chVivo.vivoUseSubAccount,
        pollOppoQr: chOppo.pollOppoQr,
        pollMyAppQr: chMyAppWechat.pollMyAppQr,
        pollMyAppQqQr: chMyAppQq.pollMyAppQqQr,
        ucSendSms: chUc.ucSendSms,
        ucSwitchSubAccount: chUc.ucSwitchSubAccount,
        ucLoginBySms: chUc.ucLoginBySms,
        handleKuaishouCallback: chKuaishou.handleKuaishouCallback,
        m233CaptchaCreate: chM233.m233CaptchaCreate,
        m233CaptchaVerify: chM233.m233CaptchaVerify,
        m233AppSendSms: chM233.m233AppSendSms,
        m233AppLoginBySms: chM233.m233AppLoginBySms,
    };

    const panel = createPanelApi(
        Object.assign({}, core, registry, verify, bridge, channelMethods) as ServiceCtx,
    );
    const router = createRouter(
        Object.assign({}, core, registry, bridge, sauth, panel) as ServiceCtx,
    );
    return router;
}
