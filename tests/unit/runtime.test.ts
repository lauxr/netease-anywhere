import { describe, expect, it } from "vitest";
import { objToPairs, pairsToObj, redactSensitiveText } from "../../src/engine/core/runtime";

describe("runtime helpers", () => {
    it("redacts tokens in query strings and key/value text", () => {
        const text = redactSensitiveText("https://x.test/cb?access_token=abc123&x=1 token=secret");
        expect(text).toContain("access_token=[redacted]");
        expect(text).not.toContain("abc123");
        expect(text).toContain("token=[redacted]");
    });

    it("keeps duplicate Set-Cookie headers as an array", () => {
        const obj = pairsToObj([
            ["Set-Cookie", "a=1"],
            ["Set-Cookie", "b=2"],
            ["Content-Type", "text/plain"],
        ]);
        expect(obj["Set-Cookie"]).toEqual(["a=1", "b=2"]);
        expect(objToPairs(obj)).toEqual([
            ["Set-Cookie", "a=1"],
            ["Set-Cookie", "b=2"],
            ["Content-Type", "text/plain"],
        ]);
    });
});
