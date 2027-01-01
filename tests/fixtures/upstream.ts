import { jsonHttp } from "../helpers/harness";

export function oauth4399(req: Record<string, unknown>) {
    if (String(req.url).includes("openapiv2/oauth.html")) {
        return jsonHttp(200, {
            code: "607",
            result: { login_url: "https://ptlogin.4399.com/oauth?x=1" },
        });
    }
    if (String(req.url).includes("oauth-callback.html")) {
        return jsonHttp(200, {
            code: "100",
            result: { uid: "u4399", state: "st4399", nick: "N4399" },
        });
    }
    return { status: 404, headers: [], body: new Uint8Array(0) };
}

export function vivoUnion(req: Record<string, unknown>) {
    if (String(req.url).includes("/h5/union/get")) {
        return jsonHttp(200, {
            code: 0,
            data: {
                openId: "ovivo",
                nickName: "NVivo",
                subAccounts: [{ subOpenId: "sub1", nickName: "小号1" }],
            },
        });
    }
    if (String(req.url).includes("/h5/union/use")) {
        return jsonHttp(200, { code: 0, data: "vivo-open-token" });
    }
    if (String(req.url).includes("/game-subaccount-login")) {
        return {
            status: 200,
            headers: [
                ["Content-Type", "text/html"],
                ["Set-Cookie", "vivo_ck=1; Path=/"],
            ],
            body: new Uint8Array(Buffer.from("<html>vivo</html>")),
        };
    }
    return { status: 404, headers: [], body: new Uint8Array(0) };
}

export function ucNeedRecheck() {
    return jsonHttp(200, {
        state: { code: 112, msg: "need recheck" },
        data: { authUrl: "https://example.com/recheck" },
    });
}
