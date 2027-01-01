export const QR = (() => {
    const EXP = new Uint8Array(512),
        LOG = new Uint8Array(256);
    for (let i = 0, x = 1; i < 255; i++) {
        EXP[i] = x;
        LOG[x] = i;
        x <<= 1;
        if (x & 256) x ^= 285;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
    const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
    const rsGenCache = new Map();

    function rsGen(n: number) {
        let p = rsGenCache.get(n);
        if (p) return p;
        p = [1] as number[];
        for (let i = 0; i < n; i++) {
            const q = new Array(p.length + 1).fill(0);
            for (let j = 0; j < p.length; j++) {
                q[j] ^= p[j];
                q[j + 1] ^= mul(p[j], EXP[i]);
            }
            p = q;
        }
        rsGenCache.set(n, p);
        return p;
    }

    function rsRem(data: number[], ec: number) {
        const gen = rsGen(ec),
            r = new Uint8Array(ec);
        for (const b of data) {
            const f = b ^ r[0];
            r.copyWithin(0, 1);
            r[ec - 1] = 0;
            if (f) for (let i = 0; i < ec; i++) r[i] ^= mul(gen[i + 1], f);
        }
        return r;
    }
    const VER: [number, number, number, number, number, number, number, number[]][] = [
        [1, 26, 7, 1, 19, 0, 0, []],
        [2, 44, 10, 1, 34, 0, 0, [6, 18]],
        [3, 70, 15, 1, 55, 0, 0, [6, 22]],
        [4, 100, 20, 1, 80, 0, 0, [6, 26]],
        [5, 134, 26, 1, 108, 0, 0, [6, 30]],
        [6, 172, 18, 2, 68, 0, 0, [6, 34]],
        [7, 196, 20, 2, 78, 0, 0, [6, 22, 38]],
        [8, 242, 24, 2, 97, 0, 0, [6, 24, 42]],
        [9, 292, 30, 2, 116, 0, 0, [6, 26, 46]],
        [10, 346, 18, 2, 68, 2, 69, [6, 28, 50]],
        [11, 404, 20, 4, 81, 0, 0, [6, 30, 54]],
        [12, 466, 24, 2, 92, 2, 93, [6, 32, 58]],
        [13, 532, 26, 4, 107, 0, 0, [6, 34, 62]],
        [14, 581, 30, 3, 115, 1, 116, [6, 26, 46, 66]],
    ];

    function bchFmt(d: number) {
        let r = d << 10;
        for (let i = 14; i >= 10; i--) if ((r >> i) & 1) r ^= 0x537 << (i - 10);
        return ((d << 10) | r) ^ 0x5412;
    }

    function bchVer(v: number) {
        let r = v << 12;
        for (let i = 17; i >= 12; i--) if ((r >> i) & 1) r ^= 0x1f25 << (i - 12);
        return (v << 12) | r;
    }
    const svgCache = new Map(); // text -> svg，重开 sheet/切 tab 复用，不重复编码渲染
    function renderSvg(text: string) {
        const hit = svgCache.get(text);
        if (hit) return hit;
        const bytes = Array.from(new TextEncoder().encode(text));
        let cfg: [number, number, number, number, number, number, number, number[]] | null = null;
        for (const v of VER) {
            const cap = v[3] * v[4] + v[5] * v[6],
                hdr = 4 + (v[0] < 10 ? 8 : 16);
            if (Math.ceil((hdr + bytes.length * 8) / 8) <= cap) {
                cfg = v;
                break;
            }
        }
        if (!cfg) throw new Error("QR text too long");
        const [ver, , ec, b1, d1, b2, d2, align] = cfg,
            size = ver * 4 + 17,
            cap = b1 * d1 + b2 * d2,
            bits: number[] = [];
        const push = (val: number, len: number) => {
            for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
        };
        push(4, 4);
        push(bytes.length, ver < 10 ? 8 : 16);
        for (const b of bytes) push(b, 8);
        for (let i = 0; i < 4 && bits.length < cap * 8; i++) bits.push(0);
        while (bits.length % 8) bits.push(0);
        const cw: number[] = [];
        for (let i = 0; i < bits.length; i += 8) {
            let v = 0;
            for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
            cw.push(v);
        }
        for (let p = 0; cw.length < cap; p++) cw.push(p & 1 ? 0x11 : 0xec);
        const blocks: number[][] = [],
            ecs: Uint8Array[] = [];
        let idx = 0;
        for (let i = 0; i < b1; i++) {
            const sl = cw.slice(idx, idx + d1);
            idx += d1;
            blocks.push(sl);
            ecs.push(rsRem(sl, ec));
        }
        for (let i = 0; i < b2; i++) {
            const sl = cw.slice(idx, idx + d2);
            idx += d2;
            blocks.push(sl);
            ecs.push(rsRem(sl, ec));
        }
        const fin: number[] = [],
            maxD = Math.max(d1, d2);
        for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) fin.push(b[i]);
        for (let i = 0; i < ec; i++) for (const e of ecs) fin.push(e[i]);
        const mat = Array.from(
                {
                    length: size,
                },
                () => new Int8Array(size),
            ),
            res = Array.from(
                {
                    length: size,
                },
                () => new Uint8Array(size),
            );
        const set = (r: number, c: number, v: unknown) => {
            if (r >= 0 && c >= 0 && r < size && c < size) {
                mat[r][c] = v ? 1 : 0;
                res[r][c] = 1;
            }
        };
        const finder = (r0: number, c0: number) => {
            for (let dr = -1; dr <= 7; dr++)
                for (let dc = -1; dc <= 7; dc++) {
                    const inb = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6,
                        on =
                            inb &&
                            (dr === 0 ||
                                dr === 6 ||
                                dc === 0 ||
                                dc === 6 ||
                                (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
                    set(r0 + dr, c0 + dc, on);
                }
        };
        finder(0, 0);
        finder(0, size - 7);
        finder(size - 7, 0);
        for (let i = 8; i < size - 8; i++) {
            set(6, i, i % 2 === 0);
            set(i, 6, i % 2 === 0);
        }
        for (const r of align)
            for (const c of align) {
                if (res[r][c]) continue;
                for (let dr = -2; dr <= 2; dr++)
                    for (let dc = -2; dc <= 2; dc++)
                        set(
                            r + dr,
                            c + dc,
                            Math.abs(dr) === 2 || Math.abs(dc) === 2 || (!dr && !dc),
                        );
            }
        set(size - 8, 8, 1);
        for (let i = 0; i < 9; i++) {
            res[8][i] = 1;
            res[i][8] = 1;
        }
        for (let i = 0; i < 8; i++) {
            res[8][size - 1 - i] = 1;
            res[size - 1 - i][8] = 1;
        }
        if (ver >= 7)
            for (let i = 0; i < 6; i++)
                for (let j = 0; j < 3; j++) {
                    res[size - 11 + j][i] = 1;
                    res[i][size - 11 + j] = 1;
                }
        const dataBits: number[] = [];
        for (const b of fin) for (let i = 7; i >= 0; i--) dataBits.push((b >> i) & 1);
        let bi = 0,
            up = true;
        for (let c = size - 1; c >= 1; c -= 2) {
            if (c === 6) c--;
            for (let k = 0; k < size; k++) {
                const r = up ? size - 1 - k : k;
                for (let dc = 0; dc < 2; dc++) {
                    const cc = c - dc;
                    if (!res[r][cc]) {
                        const bit = bi < dataBits.length ? dataBits[bi++] : 0;
                        mat[r][cc] = bit ^ ((r + cc) % 2 === 0 ? 1 : 0);
                    }
                }
            }
            up = !up;
        }
        const fmt = bchFmt(0x08);
        const fA = [
            [8, 0],
            [8, 1],
            [8, 2],
            [8, 3],
            [8, 4],
            [8, 5],
            [8, 7],
            [8, 8],
            [7, 8],
            [5, 8],
            [4, 8],
            [3, 8],
            [2, 8],
            [1, 8],
            [0, 8],
        ];
        const fB = [
            [size - 1, 8],
            [size - 2, 8],
            [size - 3, 8],
            [size - 4, 8],
            [size - 5, 8],
            [size - 6, 8],
            [size - 7, 8],
            [8, size - 8],
            [8, size - 7],
            [8, size - 6],
            [8, size - 5],
            [8, size - 4],
            [8, size - 3],
            [8, size - 2],
            [8, size - 1],
        ];
        for (let i = 0; i < 15; i++) {
            const v = (fmt >> (14 - i)) & 1;
            mat[fA[i][0]][fA[i][1]] = v;
            mat[fB[i][0]][fB[i][1]] = v;
        }
        if (ver >= 7) {
            const vb = bchVer(ver);
            for (let i = 0; i < 18; i++) {
                const v = (vb >> i) & 1;
                mat[Math.floor(i / 3)][size - 11 + (i % 3)] = v;
                mat[size - 11 + (i % 3)][Math.floor(i / 3)] = v;
            }
        }
        // 横向连续黑格合并成一段路径：子路径数约减半，SVG 体积与 iOS 解析/绘制成本随之下降
        const parts: string[] = [];
        for (let r = 0; r < size; r++) {
            let c = 0;
            while (c < size) {
                if (!mat[r][c]) {
                    c++;
                    continue;
                }
                let e = c + 1;
                while (e < size && mat[r][e]) e++;
                const len = e - c;
                parts.push("M" + c + "," + r + "h" + len + "v1h-" + len + "z");
                c = e;
            }
        }
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
            size +
            " " +
            size +
            '" shape-rendering="crispEdges"><path fill="#000" d="' +
            parts.join("") +
            '"/></svg>';
        if (svgCache.size >= 4) svgCache.delete(svgCache.keys().next().value);
        svgCache.set(text, svg);
        return svg;
    }
    return {
        renderSvg,
    };
})();
