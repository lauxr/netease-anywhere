// Boundary checks for panel request bodies and persisted state.
// Schemas stay loose: they accept the same shapes the previous hand-written
// object checks accepted, including unknown extra fields.
import * as z from "zod/mini";

export const jsonObjectSchema = z.looseObject({});
// Derived from the schema so the accepted object shape cannot drift from the check.
export type JsonObject = typeof jsonObjectSchema extends { _zod: { output: infer Output } }
    ? Output
    : never;

export function parseJsonObject(text: string): JsonObject | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return null;
    }
    const result = jsonObjectSchema.safeParse(parsed);
    return result.success ? (result.data as JsonObject) : null;
}

export function asJsonObject(value: unknown): JsonObject | null {
    const result = jsonObjectSchema.safeParse(value);
    return result.success ? (result.data as JsonObject) : null;
}
