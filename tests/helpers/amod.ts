import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./harness";

export function parseCsvLine(line: string) {
    const fields: string[] = [];
    let cur = "",
        inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inQuotes) {
            if (ch === '"' && line[i + 1] === '"') {
                cur += '"';
                i++;
            } else if (ch === '"') inQuotes = false;
            else cur += ch;
        } else if (ch === '"') inQuotes = true;
        else if (ch === ",") {
            fields.push(cur.trim());
            cur = "";
        } else cur += ch;
    }
    assert.equal(inQuotes, false, `unterminated quote in line: ${line.slice(0, 80)}`);
    fields.push(cur.trim());
    return fields;
}

export function parseAmod(
    amod = fs.readFileSync(path.join(ROOT, "modules", "NetEaseAnywhere.amod"), "utf8"),
) {
    const headers = new Map();
    const rules: { phase: number; pattern: string; b64: string }[] = [];
    const parameters: {
        name: string;
        label: string;
        description: string;
        defaultValue: string;
        options: string[];
    }[] = [];
    let section: string | null = null;
    for (const rawLine of amod.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        assert.ok(
            !line.startsWith("#") && !line.startsWith("//"),
            `.amod must not contain comment lines (undocumented, may be dropped): ${line.slice(0, 60)}`,
        );
        if (line.startsWith("[") && line.endsWith("]")) {
            assert.ok(
                ["[Module]", "[MITM]", "[Parameter]"].includes(line),
                `unexpected section ${line} (must use [Parameter], not [Arguments])`,
            );
            section = line.slice(1, -1).toLowerCase();
            continue;
        }
        assert.ok(section, `content before first section: ${line.slice(0, 60)}`);
        if (
            (section === "module" || section === "mitm") &&
            line.includes("=") &&
            !/^\d/.test(line)
        ) {
            const eq = line.indexOf("=");
            const key = line.slice(0, eq).trim().toLowerCase();
            const value = line.slice(eq + 1).trim();
            assert.ok(value, `empty header value for ${key}`);
            assert.ok(!headers.has(`${section}:${key}`), `duplicate header ${section}:${key}`);
            headers.set(`${section}:${key}`, value);
        } else if (section === "mitm") {
            const parts = parseCsvLine(line);
            assert.equal(parts.length, 4, `expected 4 CSV fields in rule, got ${parts.length}`);
            assert.ok(["0", "1"].includes(parts[0]), `invalid phase ${parts[0]}`);
            assert.equal(parts[1], "100", `expected script op 100, got ${parts[1]}`);
            rules.push({ phase: Number(parts[0]), pattern: parts[2], b64: parts[3] });
        } else if (section === "parameter") {
            const f = parseCsvLine(line);
            assert.equal(f.length, 7, `expected 7 CSV fields in [Parameter], got ${f.length}`);
            assert.equal(f[0], "1");
            assert.equal(f[1], "0");
            assert.match(f[2], /^[A-Za-z0-9_]{1,128}$/, `invalid parameter name ${f[2]}`);
            assert.ok(f[6].startsWith("[") && f[6].endsWith("]"), `options not bracketed: ${f[6]}`);
            const options = f[6]
                .slice(1, -1)
                .split(",")
                .map((o) => o.trim());
            assert.ok(options.every(Boolean), `empty option in ${f[6]}`);
            assert.equal(new Set(options).size, options.length, `duplicate options ${options}`);
            assert.ok(options.includes(f[5]), `default ${f[5]} not in options ${options}`);
            parameters.push({
                name: f[2],
                label: f[3],
                description: f[4],
                defaultValue: f[5],
                options,
            });
        } else {
            assert.fail(`unrecognized line in [${section}]: ${line.slice(0, 60)}`);
        }
    }
    const hostname = headers.get("mitm:hostname") || "";
    const hostSuffixes = hostname.split(",").map((h: string) => h.trim());
    return { amod, headers, rules, parameters, hostname, hostSuffixes };
}
