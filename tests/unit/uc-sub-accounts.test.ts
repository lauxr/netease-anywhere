import { describe, expect, it } from "vitest";
import {
    ucMergeSubAccountLists,
    ucSubAccountList,
} from "../../src/engine/channels/uc/sub-accounts";

describe("UC sub-account list", () => {
    it("returns items with truncation metadata instead of properties on an array", () => {
        const list = ucSubAccountList([{ subOpenId: "a1", nickName: "一号" }], true, 12);
        expect(Array.isArray(list)).toBe(false);
        expect(list.items).toEqual([{ subOpenId: "a1", nickName: "一号" }]);
        expect(list.truncated).toBe(true);
        expect(list.totalCount).toBe(12);
    });

    it("merges a truncated fresh list with the previous accounts", () => {
        const fresh = ucSubAccountList([{ subOpenId: "new", nickName: "新" }], true, 3);
        const merged = ucMergeSubAccountLists(fresh, [
            { subOpenId: "new", nickName: "旧名" },
            { subOpenId: "old", nickName: "旧" },
        ]);
        expect(merged.items.map((item) => item.subOpenId)).toEqual(["new", "old"]);
        expect(merged.items[0]?.nickName).toBe("新");
        expect(merged.truncated).toBe(true);
        expect(merged.totalCount).toBe(3);
    });

    it("clears truncation when the merged list reaches totalCount", () => {
        const fresh = ucSubAccountList([{ subOpenId: "a", nickName: "A" }], true, 2);
        const merged = ucMergeSubAccountLists(fresh, [{ subOpenId: "b", nickName: "B" }]);
        expect(merged.items).toHaveLength(2);
        expect(merged.truncated).toBe(false);
    });
});
