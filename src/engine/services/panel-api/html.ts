// Built by scripts/build.ts before the engine bundle.
import panelAppJs from "panel-bundle";
import panelIndexHtml from "../../../panel/index.html";
import panelStylesCss from "../../../panel/styles.css";

export function assemblePanelHtml() {
    return panelIndexHtml
        .replace("/*__PANEL_STYLES_PLACEHOLDER__*/\n", () => panelStylesCss)
        .replace("/*__PANEL_SCRIPT_PLACEHOLDER__*/\n", () => panelAppJs);
}
