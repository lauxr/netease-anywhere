export interface UcSubAccount {
    subOpenId: string;
    nickName: unknown;
}

export interface UcSubAccountList {
    items: UcSubAccount[];
    truncated: boolean;
    totalCount: number;
}

export function emptyUcSubAccountList(): UcSubAccountList {
    return { items: [], truncated: false, totalCount: 0 };
}

export function ucSubAccountItems(value: unknown): UcSubAccount[] {
    if (Array.isArray(value)) return value as UcSubAccount[];
    if (value && typeof value === "object" && Array.isArray((value as UcSubAccountList).items)) {
        return (value as UcSubAccountList).items;
    }
    return [];
}

export function asUcSubAccountList(value: unknown): UcSubAccountList {
    if (!value || typeof value !== "object") return emptyUcSubAccountList();
    const view = value as UcSubAccountList;
    if (!Array.isArray(view.items)) return emptyUcSubAccountList();
    return {
        items: view.items,
        truncated: Boolean(view.truncated),
        totalCount: Number(view.totalCount || 0),
    };
}

export function ucSubAccountList(
    items: UcSubAccount[],
    truncated = false,
    totalCount = 0,
): UcSubAccountList {
    return { items, truncated, totalCount };
}

// fresh labels win; older entries fill ids the fresh list omitted.
// A truncated fresh list stays truncated unless the merged length reaches totalCount.
export function ucMergeSubAccountLists(fresh: unknown, oldList: unknown): UcSubAccountList {
    const freshItems = ucSubAccountItems(fresh);
    const oldItems = ucSubAccountItems(oldList);
    const freshView = fresh && typeof fresh === "object" ? (fresh as UcSubAccountList) : null;
    const seen: Record<string, number> = {};
    const items: UcSubAccount[] = [];
    for (const entry of freshItems.concat(oldItems)) {
        const id = String((entry && entry.subOpenId) || "");
        if (!id || seen[id]) continue;
        seen[id] = 1;
        items.push(entry);
    }
    const total = Number((freshView && freshView.totalCount) || 0);
    const truncated = Boolean(
        freshView && freshView.truncated && !(total > 0 && items.length >= total),
    );
    return { items, truncated, totalCount: truncated ? total : 0 };
}
