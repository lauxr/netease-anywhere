import type { ServiceCtx } from "../types";
import { installPanelRoutes } from "./routes";
import { installPanelStatus } from "./status";
import { installPanelToken } from "./token";

export function createPanelApi(deps: ServiceCtx) {
    const ctx = Object.assign({}, deps) as ServiceCtx;
    installPanelStatus(ctx);
    installPanelToken(ctx);
    installPanelRoutes(ctx);
    return { handlePanel: ctx.handlePanel };
}
