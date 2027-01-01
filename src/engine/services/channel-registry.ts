import type { ChannelContract, ChannelCredential } from "./channel-contract";

export type { ChannelContract, ChannelSauthOptions } from "./channel-contract";

export function createChannelRegistry(deps: {
    isPlainObject: (value: unknown) => boolean;
    setChannelAccountIdResolver: (fn: (channelId: string, cred: unknown) => string) => void;
}) {
    const { isPlainObject, setChannelAccountIdResolver } = deps;
    const _channelContracts: Record<string, ChannelContract> = Object.create(null);
    const _channelOrder: string[] = [];

    function registerChannelContract(spec: ChannelContract) {
        if (!spec || !spec.id) throw new Error("channel contract requires id");
        if (!Object.hasOwn(_channelContracts, spec.id)) {
            _channelOrder.push(spec.id);
        }
        _channelContracts[spec.id] = spec;
        return spec;
    }

    function channelTraits(channelId: string) {
        return Object.hasOwn(_channelContracts, channelId) ? _channelContracts[channelId] : null;
    }

    function listChannelContracts() {
        return _channelOrder.map((id) => _channelContracts[id]).filter(Boolean);
    }

    function buildChannelModeAliases() {
        const map = Object.create(null);
        for (const spec of listChannelContracts()) {
            const aliases = Array.isArray(spec.modeAliases) ? spec.modeAliases : [spec.id];
            for (const a of aliases) map[a] = spec.id;
        }
        return map;
    }

    function buildChannelDisplayNames(extra: unknown) {
        const map = Object.assign(Object.create(null), extra || {});
        for (const spec of listChannelContracts()) {
            if (spec.displayName) map[spec.id] = spec.displayName;
        }
        return map;
    }

    function matchChannelRequest(url: string) {
        for (const spec of listChannelContracts()) {
            if (spec.matchRequest) {
                const handler = spec.matchRequest(url);
                if (handler) return handler;
            }
        }
        return null;
    }

    function matchChannelResponse(url: string) {
        for (const spec of listChannelContracts()) {
            if (spec.matchResponse) {
                const handler = spec.matchResponse(url);
                if (handler) return handler;
            }
        }
        return null;
    }

    function clearChannelPendingSlots(
        state: Record<string, unknown>,
        gid: string,
        channelId: string,
    ) {
        for (const spec of listChannelContracts()) {
            if (!spec.pendingKey) continue;
            const p = state[spec.pendingKey];
            if (
                isPlainObject(p) &&
                (p as Record<string, unknown>).gameId === gid &&
                (!channelId || channelId === spec.id)
            ) {
                state[spec.pendingKey] = null;
            }
        }
    }

    setChannelAccountIdResolver((channelId, cred) => {
        const traits = channelTraits(channelId);
        return traits && traits.accountId ? traits.accountId(cred as ChannelCredential) : "";
    });

    return {
        registerChannelContract,
        channelTraits,
        listChannelContracts,
        buildChannelModeAliases,
        buildChannelDisplayNames,
        matchChannelRequest,
        matchChannelResponse,
        clearChannelPendingSlots,
    };
}
