export type {
    PanelAccount,
    PanelApiResult,
    PanelGame,
    PanelMode,
    PanelStatus,
    PanelSubAccount,
} from "../engine/services/panel-api/types";

export type PanelError = Error & { code?: string; status?: number };

export function asPanelError(value: unknown): PanelError {
    return value as PanelError;
}
