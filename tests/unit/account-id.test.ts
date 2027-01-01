import { describe, expect, it } from "vitest";
import { channelAccountId } from "../../src/engine/channels/types";

describe("channelAccountId", () => {
    it("returns a string and treats missing values as empty", () => {
        expect(channelAccountId(undefined, null, "")).toBe("");
        expect(channelAccountId(0, false)).toBe("");
        expect(channelAccountId(42)).toBe("42");
        expect(channelAccountId("  uid-1  ")).toBe("uid-1");
    });

    it("uses Honor unionToken.openId when userId is missing", () => {
        const cred: { userId?: string; unionToken: { openId: string } } = {
            unionToken: { openId: "honor-open" },
        };
        expect(channelAccountId(cred.userId, cred.unionToken.openId)).toBe("honor-open");
        expect(channelAccountId(undefined, undefined)).toBe("");
    });
});
