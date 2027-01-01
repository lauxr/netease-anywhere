import type { ChannelCtx } from "../types";
import { asJson } from "../types";
// Channel section installed onto the shared factory context.
export function installM233Login(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        aes128EcbDecrypt,
        aes128EcbEncrypt,
        base64DecodeBytes,
        base64EncodeBytes,
        bytesToUtf8,
        consumeSingleUseToken,
        credUpdatedWithin,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        formatErr,
        getChannelBucket,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        hasPersistentStore,
        isPlainObject,
        isTransientHttpStatus,
        localRateLimit,
        log,
        markPrepareTransient,
        notify,
        randomDigits,
        randomHex,
        randomUuid,
        realnameJson,
        removeChannelAccount,
        resolveGameId,
        resp,
        safeJsonParse,
        saveChannelCred,
        saveState,
        selectChannelAccount,
        sha256Hex,
        storeWrite,
        utf8ToBytes,
    } = ctx;
    const { ensureM233Device, m233AppPost, m233AppRequest, m233ExchangeSsoToken, m233PngDims } =
        ctx;
    function releaseSingleUseToken(scope: string, token: string) {
        const tk = String(token || "").trim();
        if (!tk || !hasPersistentStore()) return;
        try {
            storeWrite("", "netease_once_" + sha256Hex(scope + "\n" + tk).slice(0, 40));
        } catch (_) {}
    }

    async function m233CaptchaCreate(state: unknown, gameId: string) {
        const gid = resolveGameId(gameId);
        if (!getChannelCfg(gid, "m233")) return { ok: false, error: "当前游戏未配置 233 乐园渠道" };
        if (!localRateLimit("m233_captcha_create:" + gid, 20, 600000, 0)) {
            return { ok: false, error: "验证码获取太频繁，请稍后再试" };
        }
        const mc = CHANNEL_COMMON.m233;
        const dev = ensureM233Device(state, gid);
        const res = await m233AppRequest(
            dev,
            mc.pathCaptchaCreate,
            {
                bizCode: mc.captchaBizCode,
                type: mc.captchaType,
            },
            { encrypted: true },
        );
        if (res.code !== 200 || !isPlainObject(res.data)) {
            return {
                ok: false,
                error: res.message || "获取滑块验证码失败 (code=" + res.code + ")",
            };
        }
        const d = res.data;
        const param = isPlainObject(d.param) ? d.param : {};
        const image = String(d.image || "");
        const blockImage = String(param.blockImage || "");
        const token = String(d.token || "").trim();
        if (!image || !blockImage || !token) {
            return { ok: false, error: "滑块验证码数据不完整" };
        }
        // 图片体积上限（每张 base64 1Mi 字符 ≈ 768KiB）：正常滑块图
        // 远小于此，超限拒绝，避免巨图拖慢面板渲染/传输；先查长度
        // 再做字符集校验，不扫巨字符串
        const M233_CAPTCHA_IMAGE_MAX_B64 = 1024 * 1024;
        if (
            image.length > M233_CAPTCHA_IMAGE_MAX_B64 ||
            blockImage.length > M233_CAPTCHA_IMAGE_MAX_B64
        ) {
            return { ok: false, error: "滑块验证码图片过大，请重新获取" };
        }
        if (!/^[A-Za-z0-9+/=\s]+$/.test(image) || !/^[A-Za-z0-9+/=\s]+$/.test(blockImage)) {
            return { ok: false, error: "滑块验证码数据不完整" };
        }
        const bgDims = m233PngDims(image);
        const pieceDims = m233PngDims(blockImage);
        return {
            ok: true,
            token,
            bg: "data:image/png;base64," + image,
            piece: "data:image/png;base64," + blockImage,
            bgWidth: bgDims.width || 310,
            bgHeight: bgDims.height || 155,
            pieceWidth: pieceDims.width || 47,
            pieceHeight: pieceDims.height || 155,
        };
    }

    async function m233CaptchaVerify(state: unknown, gameId: string, token: string, x: unknown) {
        const gid = resolveGameId(gameId);
        if (!getChannelCfg(gid, "m233")) return { ok: false, error: "当前游戏未配置 233 乐园渠道" };
        const tk = String(token || "").trim();
        const numX = Number(x);
        if (!tk) return { ok: false, error: "滑块验证凭证缺失" };
        // 先校验 x 再动 token：位置无效不烧滑块 token，可修正重试；
        // 次数上限（20/10 分钟）保留防滥用。
        if (!isFinite(numX) || numX < 0) return { ok: false, error: "滑块位置无效" };
        if (!localRateLimit("m233_captcha_verify:" + gid, 20, 600000, 0)) {
            return { ok: false, error: "滑块验证太频繁，请稍后再试" };
        }
        // claim 防并发重放；校验失败释放，成功才真正消费
        if (!consumeSingleUseToken("m233_captcha", tk, 600000)) {
            return { ok: false, error: "滑块凭证已使用，请重新获取" };
        }
        const dev = ensureM233Device(state, gid);
        const rounded = Math.round(numX * 10) / 10;
        const xStr = Number.isInteger(rounded) ? rounded.toFixed(1) : String(rounded);
        let res;
        try {
            res = await m233AppRequest(
                dev,
                CHANNEL_COMMON.m233.pathCaptchaVerify,
                {
                    token: tk,
                    points: '{"x":' + xStr + ',"y":5.0}',
                },
                { encrypted: true },
            );
        } catch (err) {
            if (errLooksTransient(err)) releaseSingleUseToken("m233_captcha", tk);
            throw err;
        }
        if (res.code !== 200 || !isPlainObject(res.data)) {
            // 明确失败消费 token：同一滑块不许反复试位置，须重新获取
            return {
                ok: false,
                error: (res.message || "滑块验证失败 (code=" + res.code + ")") + "，请重新获取滑块",
            };
        }
        const vt = String(res.data.verificationToken || "").trim();
        if (!vt) {
            return { ok: false, error: "滑块验证未返回凭证，请重新获取滑块" };
        }
        // 成功保留 captcha token 消费标记，不主动释放（M9）
        return { ok: true, verificationToken: vt };
    }

    async function m233RenewAppToken(dev: unknown, accessToken: unknown, refreshToken: unknown) {
        const mc = CHANNEL_COMMON.m233;
        const rt = String(refreshToken || "").trim();
        if (!rt) throw new Error("233 乐园缺少 refreshToken");
        const data = await m233AppPost(
            dev,
            mc.pathAppTokenRenew,
            {
                accessToken: String(accessToken || "").trim(),
                refreshToken: rt,
            },
            { headers: { isAuthorizable: "false" } },
        );
        const newAt = String((data && data.accessToken) || "").trim();
        const newRt = String((data && data.refreshToken) || "").trim();
        const expire = Number((data && data.accessTokenExpire) || 0);
        if (!newAt) throw new Error("233 乐园刷新 accessToken 失败");
        return { accessToken: newAt, refreshToken: newRt, accessTokenExpire: expire };
    }

    async function m233RefreshViaAppToken(
        cfg: Record<string, unknown>,
        dev: unknown,
        accessToken: unknown,
    ) {
        const mc = CHANNEL_COMMON.m233;
        const appKey = String(cfg.app_key || "").trim();
        const pkg = String(cfg.package_name || "").trim();
        const at = String(accessToken || "").trim();
        if (!appKey || !pkg || !at) throw new Error("233 乐园缺少主 App 授权凭据");

        const checkResp = await fetchDirect(
            String(mc.ssoBaseUrl) + String(mc.pathEmpowerCheck),
            "POST",
            {
                "Content-Type": "application/json",
                Accept: "application/json",
                appKey,
            },
            JSON.stringify({ selfPkgName: pkg, biz: "game" }),
        );
        if (isTransientHttpStatus(checkResp.statusCode)) {
            throw new Error("233 乐园授权服务暂时不可用 (HTTP " + checkResp.statusCode + ")");
        }
        let checkRoot: unknown = null;
        try {
            checkRoot = safeJsonParse(checkResp.body || "{}");
        } catch (_) {}
        const tempToken = String(
            (checkRoot && asJson(checkRoot).data && asJson(asJson(checkRoot).data).tempToken) || "",
        ).trim();
        if (!checkRoot || Number(asJson(checkRoot).code) !== 200 || !tempToken) {
            throw new Error(
                "233 乐园授权校验失败 (" +
                    String(
                        (checkRoot && asJson(checkRoot).message) || "HTTP " + checkResp.statusCode,
                    ) +
                    ")",
            );
        }

        const tokResp = await fetchDirect(
            String(mc.ssoBaseUrl) + String(mc.pathEmpowerToken),
            "POST",
            {
                "Content-Type": "application/json",
                Accept: "application/json",
                appKey,
            },
            JSON.stringify({
                tempToken,
                userAuthToken: at,
                permissionList: ["user_info"],
            }),
        );
        if (isTransientHttpStatus(tokResp.statusCode)) {
            throw new Error("233 乐园授权服务暂时不可用 (HTTP " + tokResp.statusCode + ")");
        }
        let tokRoot: unknown = null;
        try {
            tokRoot = safeJsonParse(tokResp.body || "{}");
        } catch (_) {}
        const authToken = String(
            (tokRoot && asJson(tokRoot).data && asJson(asJson(tokRoot).data).authToken) || "",
        ).trim();
        if (!tokRoot || Number(asJson(tokRoot).code) !== 200 || !authToken) {
            throw new Error(
                "233 乐园换取授权码失败 (" +
                    String((tokRoot && asJson(tokRoot).message) || "HTTP " + tokResp.statusCode) +
                    ")",
            );
        }

        return m233ExchangeSsoToken(cfg, dev, authToken);
    }

    async function m233AppSendSms(
        state: unknown,
        gameId: string,
        mobile: string,
        verificationToken: unknown,
    ) {
        const gid = resolveGameId(gameId);
        if (!getChannelCfg(gid, "m233")) return { ok: false, error: "当前游戏未配置 233 乐园渠道" };
        const phone = String(mobile || "").trim();
        if (!/^1\d{10}$/.test(phone)) return { ok: false, error: "请输入正确的 11 位手机号" };
        if (
            !localRateLimit(
                "m233_sms:" + gid + ":" + sha256Hex(phone).slice(0, 16),
                5,
                3600000,
                60000,
            )
        ) {
            return { ok: false, error: "短信发送太频繁，请稍后再试" };
        }
        const dev = ensureM233Device(state, gid);
        const body: Record<string, unknown> = { phoneNumber: phone };
        const vt = String(verificationToken || "").trim();
        if (vt) {
            // verificationToken 一次性消费，面板残留旧值不能重放
            if (!consumeSingleUseToken("m233_vt", vt, 600000)) {
                return { ok: false, needCaptcha: true, error: "滑块验证已失效，请重新验证" };
            }
            body.verificationToken = vt;
        }
        let res;
        try {
            res = await m233AppRequest(dev, CHANNEL_COMMON.m233.pathAppSendSms, body);
        } catch (err) {
            if (vt && errLooksTransient(err)) releaseSingleUseToken("m233_vt", vt);
            throw err;
        }
        if (res.code === 151000) {
            // 上游要求重新滑块：vt 已失效，保留消费标记，面板走新验证
            return { ok: false, needCaptcha: true, error: res.message || "请完成滑块验证" };
        }
        if (res.code !== 200) {
            // 明确失败消费 vt，不释放供重放；面板重新滑块验证
            return {
                ok: false,
                needCaptcha: Boolean(vt),
                error: String(res.message || "发送验证码失败") + " (code=" + res.code + ")",
            };
        }
        if (!isPlainObject(res.data) || res.data.success === false) {
            return { ok: false, needCaptcha: Boolean(vt), error: res.message || "验证码发送失败" };
        }
        // M9：成功后保留 vt 消费标记，不主动释放——同一 vt 不得
        // 重放发短信，重发须重新滑块验证。
        return { ok: true, length: Number(res.data.length) === 4 ? 4 : 6 };
    }

    async function m233AppLoginBySms(
        state: Record<string, unknown>,
        gameId: string,
        mobile: string,
        smsCode: unknown,
    ) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "m233");
        if (!cfg) return { ok: false, error: "当前游戏未配置 233 乐园渠道" };
        const phone = String(mobile || "").trim();
        const code = String(smsCode || "").trim();
        if (!/^1\d{10}$/.test(phone)) return { ok: false, error: "请输入正确的 11 位手机号" };
        if (!code) return { ok: false, error: "请输入短信验证码" };
        if (
            !localRateLimit(
                "m233_login:" + gid + ":" + sha256Hex(phone).slice(0, 16),
                10,
                600000,
                0,
            )
        ) {
            return { ok: false, error: "登录尝试太频繁，请稍后再试" };
        }

        const dev = ensureM233Device(state, gid);
        const loginData = await m233AppPost(dev, CHANNEL_COMMON.m233.pathAppPhoneLogin, {
            phone,
            phoneCode: code,
            enableDoubleToken: true,
        });
        const accessToken = String((loginData && loginData.accessToken) || "").trim();
        const refreshToken = String((loginData && loginData.refreshToken) || "").trim();
        const accessTokenExpire = Number((loginData && loginData.accessTokenExpire) || 0);
        if (!accessToken) return { ok: false, error: "233 乐园登录未返回 accessToken" };

        // M9：empower 前先落盘 app token。empower 失败时短信码已
        // 消费，但 access/refresh token 还在，prepare 可重试 empower
        // 完成登录，不丢凭据。uuid 未知时以占位条目保存，empower
        // 成功后由下方完整凭据覆盖/合并。
        const gsPre = getGameState(state, gid);
        const loginUuid = String(
            (loginData && loginData.myInfo && asJson(loginData.myInfo).uuid) || "",
        ).trim();
        const prevEntry = loginUuid ? findChannelCredById(gsPre, "m233", loginUuid) : null;
        const prevActiveId = getChannelBucket(gsPre, "m233").activeId;
        saveChannelCred(
            gsPre,
            "m233",
            Object.assign({}, prevEntry || {}, {
                m233Uuid: loginUuid,
                m233AccessToken: accessToken,
                m233RefreshToken: refreshToken,
                m233AccessTokenExpire: accessTokenExpire,
                nick: String(
                    (loginData && loginData.myInfo && asJson(loginData.myInfo).nickname) || phone,
                ),
                updatedAt: Date.now(),
            }),
        );
        // 未补全条目（占位 acct_m233 或尚无 session 的 uuid 条目）
        // 不抢 active：empower 失败时原 active 账号不受污染；
        // 无原 active 时保留占位为唯一条目供 prepare 重试 empower。
        const preSavedId = loginUuid || "acct_m233";
        if (prevActiveId && prevActiveId !== preSavedId) {
            selectChannelAccount(gsPre, "m233", prevActiveId);
        }
        if (!saveState(state)) return { ok: false, error: "233 乐园登录保存失败，请重试" };

        const account = await m233RefreshViaAppToken(cfg, dev, accessToken);
        const nick =
            account.nickname ||
            String((loginData && loginData.myInfo && asJson(loginData.myInfo).nickname) || "") ||
            account.uuid;
        const gs = getGameState(state, gid);
        // 补全 uuid 后删占位与旧 id 残留，避免列表里留残缺账号
        removeChannelAccount(gs, "m233", "acct_m233");
        if (loginUuid && loginUuid !== account.uuid) {
            removeChannelAccount(gs, "m233", loginUuid);
        }
        saveChannelCred(gs, "m233", {
            m233Uuid: account.uuid,
            m233CombineToken: account.combineToken,
            m233SessionId: account.sessionId,
            m233AccessToken: accessToken,
            m233RefreshToken: refreshToken,
            m233AccessTokenExpire: accessTokenExpire,
            m233Nickname: account.nickname,
            m233IsRealName: account.isRealName,
            m233Age: account.age,
            nick,
            updatedAt: Date.now(),
        });
        gs.activeMode = "m233";
        state.panelGame = gid;
        if (!saveState(state)) return { ok: false, error: "233 乐园登录保存失败，请重试" };
        notify((game ? game.name : gid) + " 233 乐园 登录成功", nick, "已切换当前模式为 233 乐园");
        return { ok: true, gameId: gid, nick };
    }
    Object.assign(ctx, {
        m233AppLoginBySms,
        m233AppSendSms,
        m233CaptchaCreate,
        m233CaptchaVerify,
        m233RefreshViaAppToken,
        m233RenewAppToken,
        releaseSingleUseToken,
    });
}
