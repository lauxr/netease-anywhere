// Build the panel and engine with esbuild, then pack modules/NetEaseAnywhere.amod.
// Run with Node's built-in type stripping; no extra runner is required.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import * as esbuild from "esbuild";
import moduleConfig from "../module.config.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "modules", "NetEaseAnywhere.amod");
const MAX_JSON = 900 * 1024;
const MARGIN = 64 * 1024;
const MAX_ICON = 64 * 1024;

async function bundlePanel() {
    const result = await esbuild.build({
        absWorkingDir: root,
        entryPoints: ["src/panel/main.ts"],
        bundle: true,
        format: "iife",
        platform: "browser",
        target: ["es2020"],
        minify: false,
        legalComments: "none",
        write: false,
        logLevel: "silent",
    });
    if (result.errors.length) throw new Error(result.errors.map((e) => e.text).join("\n"));
    const source = result.outputFiles[0].text;
    if (!source.includes("__PANEL_TOKEN_JSON__")) {
        throw new Error("panel bundle lost the runtime token placeholder");
    }
    new Function(source.replaceAll("__PANEL_TOKEN_JSON__", '"test"'));
    await mkdir(path.join(root, "dist"), { recursive: true });
    await writeFile(path.join(root, "dist", "panel.js"), source);
    return source;
}

async function bundleEngine() {
    await bundlePanel();
    const panelTextPlugin: esbuild.Plugin = {
        name: "panel-text",
        setup(build) {
            build.onResolve({ filter: /^panel-bundle$/ }, () => ({
                path: path.join(root, "dist", "panel.js"),
            }));
            build.onLoad({ filter: /dist[/\\]panel\.js$/ }, async (args) => ({
                contents: await readFile(args.path, "utf8"),
                loader: "text",
            }));
        },
    };
    const result = await esbuild.build({
        absWorkingDir: root,
        entryPoints: ["src/engine/index.ts"],
        bundle: true,
        format: "iife",
        globalName: "__NetEaseAnywhere",
        platform: "neutral",
        target: ["es2020"],
        minify: true,
        legalComments: "none",
        write: false,
        loader: { ".html": "text", ".css": "text" },
        plugins: [panelTextPlugin],
        logLevel: "silent",
    });
    if (result.errors.length) throw new Error(result.errors.map((e) => e.text).join("\n"));
    const source = `${result.outputFiles[0].text}\nvar process = __NetEaseAnywhere.process;\n`;
    new Function(source);
    await writeFile(path.join(root, "dist", "engine.iife.js"), source);
    return source;
}

function gzipDeterministic(text: string) {
    const gz = gzipSync(Buffer.from(text, "utf8"), { level: 9 });
    gz[4] = 0;
    gz[5] = 0;
    gz[6] = 0;
    gz[7] = 0;
    return gz;
}

async function loadIcon(iconPath: string) {
    const buf = await readFile(path.join(root, iconPath));
    const decoded =
        iconPath.endsWith(".png") || iconPath.endsWith(".jpg") || iconPath.endsWith(".jpeg")
            ? buf
            : Buffer.from(buf.toString("ascii").replace(/\s+/g, ""), "base64");
    if (!decoded.length) throw new Error(`empty icon ${iconPath}`);
    if (decoded.length > MAX_ICON) throw new Error(`${iconPath} exceeds 64 KB`);
    const png = decoded
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const jpeg = decoded[0] === 0xff && decoded[1] === 0xd8 && decoded[2] === 0xff;
    if (!png && !jpeg) throw new Error(`${iconPath} is not PNG or JPEG`);
    return decoded.toString("base64");
}

function estimateJsonBytes(
    loaderB64: string,
    hosts: string[],
    iconLight: string,
    iconDark: string,
) {
    const parameters = moduleConfig.parameters.map(([name, label, desc, def, options]) => ({
        type: 1,
        dataType: 0,
        name,
        label,
        description: desc,
        defaultValue: def,
        options,
    }));
    const est = JSON.stringify({
        id: "00000000-0000-0000-0000-000000000000",
        name: moduleConfig.name,
        description: moduleConfig.description,
        iconLight,
        iconDark,
        enabled: true,
        routingRuleSets: [],
        mitmRuleSets: [
            {
                id: "00000000-0000-0000-0000-000000000001",
                name: moduleConfig.name,
                enabled: true,
                domainSuffixes: hosts,
                rules: [
                    {
                        id: "00000000-0000-0000-0000-000000000002",
                        name: "",
                        enabled: true,
                        phase: 0,
                        urlPattern: moduleConfig.phase0,
                        operation: { script: { scriptBase64: loaderB64 } },
                    },
                    {
                        id: "00000000-0000-0000-0000-000000000003",
                        name: "",
                        enabled: true,
                        phase: 1,
                        urlPattern: moduleConfig.phase1,
                        operation: { script: { scriptBase64: loaderB64 } },
                    },
                ],
                parameters,
                parameterValues: Object.fromEntries(
                    moduleConfig.parameters.map(([name, , , def]) => [name, def]),
                ),
            },
        ],
        updatedAt: "2026-12-28T00:00:00Z",
    });
    return Buffer.byteLength(
        JSON.stringify(JSON.parse(est)).replace(/[\u007f-\uffff]/g, (ch) => {
            const hex = ch.charCodeAt(0).toString(16).padStart(4, "0");
            return `\\u${hex}`;
        }),
        "utf8",
    );
}

async function packAmod() {
    const source = await bundleEngine();
    const gzB64 = gzipDeterministic(source).toString("base64");
    const loader =
        'let process;try{const __src=Anywhere.codec.utf8.decode(Anywhere.codec.gzip.decode(Anywhere.codec.base64.decode("' +
        gzB64 +
        '")));process=eval(__src+"\\n;process;");}' +
        'catch(__e){process=async function(ctx){try{Anywhere.log.error("netease-anywhere loader failed: "+(__e&&__e.message||__e));}catch(_){}' +
        'try{return Anywhere.respond({status:500,headers:[["Content-Type","text/plain; charset=utf-8"]],body:"netease-anywhere module failed to load; please update the module"});}catch(_){return Anywhere.done();}};}';
    new Function(loader);
    const loaderB64 = Buffer.from(loader, "utf8").toString("base64");
    const iconLight = await loadIcon(moduleConfig.iconLight);
    let iconDark = "";
    try {
        iconDark = await loadIcon(moduleConfig.iconDark);
    } catch (err) {
        const code = err && typeof err === "object" && "code" in err ? err.code : "";
        if (code !== "ENOENT") throw err;
    }
    const lines = ["[Parameter]"];
    for (const [name, label, desc, def, options] of moduleConfig.parameters) {
        lines.push(`1, 0, ${name}, ${label}, ${desc}, ${def}, "[${options.join(", ")}]"`);
    }
    const amod =
        "[Module]\n" +
        `name = ${moduleConfig.name}\n` +
        `description = ${moduleConfig.description}\n` +
        `icon-light = ${iconLight}\n` +
        (iconDark ? `icon-dark = ${iconDark}\n` : "") +
        "\n[MITM]\n" +
        `name = ${moduleConfig.name}\n` +
        `hostname = ${moduleConfig.hostname.join(", ")}\n` +
        `0, 100, ${moduleConfig.phase0}, ${loaderB64}\n` +
        `1, 100, ${moduleConfig.phase1}, ${loaderB64}\n` +
        "\n" +
        `${lines.join("\n")}\n`;
    const est = estimateJsonBytes(loaderB64, moduleConfig.hostname, iconLight, iconDark);
    if (est + MARGIN > MAX_JSON) {
        throw new Error(`encoded module JSON ${est} + ${MARGIN} margin exceeds ${MAX_JSON}`);
    }
    return { amod, est };
}

async function atomicWrite(file: string, text: string) {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, text);
    await rename(tmp, file);
}

const mode = process.argv[2] || "pack";
if (mode === "build") {
    const source = await bundleEngine();
    console.log(`bundled dist/engine.iife.js (${source.length} chars)`);
} else {
    const { amod, est } = await packAmod();
    if (mode === "check") {
        const current = await readFile(OUT, "utf8");
        if (current !== amod) {
            console.error("modules/NetEaseAnywhere.amod is stale; run npm run pack");
            process.exit(1);
        }
        console.log(
            `OK ${path.basename(OUT)} is up to date (${amod.length} bytes, json est ${est})`,
        );
    } else {
        await atomicWrite(OUT, amod);
        const sha = createHash("sha256").update(amod).digest("hex").slice(0, 12);
        console.log(
            `packed ${path.basename(OUT)} (${amod.length} bytes, json est ${est}, sha ${sha})`,
        );
    }
}
