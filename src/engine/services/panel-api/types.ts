// Panel API payloads. The panel reads these shapes; keep them aligned with summarizeState.
export interface PanelSubAccount {
    subOpenId: string;
    nickName: string;
    id?: string;
    nick?: string;
}

export interface PanelAccount {
    id: string;
    nick: string;
    uid: string;
    updatedAt: number;
    subOpenId?: string;
    subAccounts?: PanelSubAccount[];
}

export interface PanelMode {
    id: string;
    name: string;
    shortName: string;
    desc: string;
    auth: string;
    active: boolean;
    loggedIn: boolean;
    nick: string;
    updatedAt: number;
    activeAccountId: string;
    accounts: PanelAccount[];
    subAccounts?: PanelSubAccount[];
    subOpenId?: string;
}

export interface PanelGame {
    id: string;
    name: string;
    activeMode: string;
    activeModeName: string;
    paramOverride: string;
    channelCount: number;
}

export interface PanelStatus {
    ok: true;
    stateError: string;
    backupWarning: string;
    pruneWarning: string;
    version: string;
    platform: string;
    platformLabel: string;
    gameId: string;
    panelGame: string;
    gameName: string;
    appScheme: string;
    qrRemember: boolean;
    paramOverride: string;
    paramOverrideWarning: string;
    panelMode: string;
    games: PanelGame[];
    activeMode: string;
    modes: PanelMode[];
}

export interface PanelApiResult {
    ok?: boolean;
    error?: unknown;
    msg?: unknown;
    url?: unknown;
    status?: unknown;
    [key: string]: unknown;
}
