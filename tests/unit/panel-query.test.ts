import { afterEach, describe, expect, it } from "vitest";
import { must$ } from "../../src/panel/components/query";

const previous = globalThis.document;

afterEach(() => {
    Object.defineProperty(globalThis, "document", {
        value: previous,
        configurable: true,
    });
});

describe("must$", () => {
    it("returns the element when it exists", () => {
        const el = { id: "sheet" };
        Object.defineProperty(globalThis, "document", {
            value: {
                getElementById: (id: string) => (id === "sheet" ? el : null),
            },
            configurable: true,
        });
        expect(must$("sheet")).toBe(el);
    });

    it("throws a clear error when the element is missing", () => {
        Object.defineProperty(globalThis, "document", {
            value: { getElementById: () => null },
            configurable: true,
        });
        expect(() => must$("missing-sheet")).toThrow("面板缺少元素 #missing-sheet");
    });
});
