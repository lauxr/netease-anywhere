import { describe, expect, it } from "vitest";
import moduleConfig from "../../module.config";
import { CHANNEL_COMMON } from "../../src/engine/core/config/channels";
import { GAMES } from "../../src/engine/core/config/games";
import { MODES } from "../../src/engine/core/config/modes";

describe("config data modules", () => {
    it("lists every configured game in the Anywhere parameter table", () => {
        const paramGames = moduleConfig.parameters.map(([name]) =>
            String(name).replace(/^mode_/, ""),
        );
        expect(paramGames.sort()).toEqual(Object.keys(GAMES).sort());
    });

    it("keeps mode ids unique and includes the official modes", () => {
        const ids = MODES.map((mode) => mode.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toContain("ios");
        expect(ids).toContain("official");
    });

    it("gives each channel common block a channel id", () => {
        for (const [key, value] of Object.entries(CHANNEL_COMMON)) {
            expect(value.channel, key).toBeTruthy();
        }
    });
});
