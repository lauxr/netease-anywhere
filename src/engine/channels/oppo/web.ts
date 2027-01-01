import { asJson, type ChannelCtx, type JsonView } from "../types";
// OPPO channel section. Installed onto the shared channel context.
export function installOppoWeb(ctx: ChannelCtx) {
    const {
        CHANNEL_COMMON,
        HOP_HEADER_RE,
        OPPO_BRIDGE_RE,
        OPPO_WEB_RE,
        PANEL_BASE,
        PANEL_PATH,
        PENDING_LOGIN_TTL_MS,
        aes128CtrCrypt,
        base64DecodeBytes,
        base64DecodeUtf8,
        base64EncodeBytes,
        base64EncodeUtf8,
        bytesToUtf8,
        doneOnce,
        encodeForm,
        errLooksTransient,
        fetchDirect,
        findChannelCredById,
        findHeaderKey,
        formatErr,
        freshAgeMs,
        getChannelCfg,
        getChannelCred,
        getGame,
        getGameState,
        getHeader,
        getResponseStatus,
        hmacSha1Base64,
        isHostOrSubdomain,
        isOppoStaticUrl,
        isPlainObject,
        isTransientHttpStatus,
        jsonObj,
        jsonReply,
        loadState,
        markPrepareTransient,
        md5Hex,
        notify,
        parseCookieString,
        parseDerRsaSpki,
        qrPendingSid,
        qrPollIsCurrent,
        qrStaleResult,
        quoteStrict,
        randomHex,
        realnameJson,
        req,
        resolveGameId,
        resp,
        rsaOaepSha1Encrypt,
        safeHostUrl,
        safeJsonParse,
        saveChannelCred,
        saveState,
        secureRandomInt,
        serializeCookies,
        syntheticResponse,
        timingSafeEqual,
        urlHostOf,
        utf8ToBytes,
    } = ctx;
    const {
        ensureOppoDevice,
        oppoAuthorizeOpenAccount,
        oppoBuildVipHeaders,
        oppoCallGameSdkLatestRole,
        oppoCallGameSdkLogin,
        oppoFormatRoleAccounts,
        oppoPickSecondaryToken,
        oppoRefreshOpenAccount,
    } = ctx;
    function oppoBuildInjectScript(dev: unknown, gameId: string) {
        const devView = (dev || {}) as Record<string, unknown>;
        const oc = CHANNEL_COMMON.oppo;
        const ok = (data: unknown) => ({ code: 0, msg: "success!", data });
        const methodResults = {
            "accountExternalSdk.getSDKConfig": ok({
                bizk: oc.bizk,
                brand: "other",
                business: oc.pkgHost,
                country: "CN",
                envInfo: JSON.stringify({
                    appId: oc.appId,
                    deviceId: devView.deviceId,
                    envParam: "",
                    pkgName: oc.pkgAccountSdk,
                    pkgNameSign: oc.pkgNameSign,
                }),
            }),
            "vip.getClientContext": ok({
                ColorOsVersion: "0",
                GUID: devView.guid,
                appVersion: 0,
                buzRegion: "",
                deviceId: devView.guid,
                deviceRegion: "CN",
                fromPackageName: oc.pkgHost,
                isHTExp: false,
                language: "zh",
                languageTag: "zh-CN",
                locale: "zh_CN",
                model: "MI",
                openId: devView.guid,
                packagename: oc.pkgHost,
                payApkVersionCode: 0,
                romBuildDisplay: "V417IR release-keys",
                timeZone: "Asia/Shanghai",
            }),
            "account.getCurrentDomain": ok({ domain: oc.openAccountBase }),
            "vip.reportWebLog": ok({}),
            "vip.setClientTitle": ok({}),
            "accountExternalSdk.getSupportThirdLoginTypes": ok({ loginTypes: "[]" }),
            "accountExternalSdk.isOpLogin": {
                code: 5999,
                msg: "handleJsApi failed! exception",
                data: {},
            },
            "account.getClientHeader": { code: 1, msg: "unsupported operation!", data: {} },
            "vip.setTitle": { code: 1, msg: "unsupported operation!", data: {} },
            "vip.getToken": ok({
                accountName: "",
                classifyByAge: "",
                country: "",
                ssoid: "",
                ssoid_s: "",
                token: "",
                token_s: "",
            }),
            "vip.getHeaderJson": ok(oppoBuildVipHeaders(dev)),
        };
        const safeJson = (v: unknown) =>
            JSON.stringify(v)
                .replace(/</g, "\\u003c")
                .replace(/\u2028/g, "\\u2028")
                .replace(/\u2029/g, "\\u2029");
        return (
            "(function(){" +
            "if(window.__neteaseOppoBridge)return;window.__neteaseOppoBridge=1;" +
            "var UA=" +
            safeJson(oc.webviewUa) +
            ";" +
            "try{Object.defineProperty(Navigator.prototype,'userAgent',{get:function(){return UA;},configurable:true});}catch(e){try{Object.defineProperty(navigator,'userAgent',{get:function(){return UA;},configurable:true});}catch(e2){}}" +
            "var RES=" +
            safeJson(methodResults) +
            ";" +
            "var PANEL=" +
            safeJson(PANEL_BASE + "?game=" + encodeURIComponent(gameId)) +
            ";" +
            // bridge nonce 不进页面：由 HttpOnly cookie 携带，页面脚本读不到
            "try{if(document.currentScript)document.currentScript.remove();}catch(e){}" +
            "var isTop=(window===window.top);" +
            "var obsCb=null,execCb=null,execBiz='',submitting=false,authVerifying=false,pendingLoginResp=null,retryBtn=null,ov=null,ovFrame=null;" +
            "function sendCb(cb,obj){if(cb===undefined||cb===null||cb===''||cb==='null'||cb==='undefined')return;var s=JSON.stringify(obj);setTimeout(function(){try{if(window.HeytapJsApi&&typeof window.HeytapJsApi.callback==='function')window.HeytapJsApi.callback(String(cb),s);}catch(e){}},0);}" +
            "function toast(msg){if(!msg)return;try{var d=document.createElement('div');asJson(d).textContent=msg;asJson(d).style.cssText='position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#111827;color:#fff;padding:8px 14px;border-radius:999px;font-size:13px;z-index:2147483647;max-width:85vw;text-align:center;';document.body.appendChild(d);setTimeout(function(){if(asJson(d).parentNode)asJson(d).parentNode.removeChild(d);},3000);}catch(e){}}" +
            // bridge fetch 25 秒 AbortController 超时：服务端 complete
            // 含多次上游请求，超时后保留 loginResp 供手动重试，不无限挂起
            "function bridgeFetch(path,bodyObj){var ctrl=null;try{if(typeof AbortController!=='undefined')ctrl=new AbortController();}catch(e){}var timer=ctrl?setTimeout(function(){try{ctrl.abort();}catch(e){}},25000):null;var opts={method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(bodyObj)};if(ctrl)opts.signal=ctrl.signal;return fetch(location.origin+path,opts).then(function(r){if(timer)clearTimeout(timer);return r.json();},function(e){if(timer)clearTimeout(timer);throw e;});}" +
            "function hideRetry(){if(retryBtn&&retryBtn.parentNode)retryBtn.parentNode.removeChild(retryBtn);retryBtn=null;}" +
            "function showRetry(){if(retryBtn||!pendingLoginResp)return;var b=document.createElement('button');b.textContent='重试保存 OPPO 登录';b.style.cssText='position:fixed;bottom:72px;left:50%;transform:translateX(-50%);background:#1d4ed8;color:#fff;border:0;padding:10px 18px;border-radius:999px;font-size:14px;z-index:2147483647;';b.onclick=function(){finishLogin(pendingLoginResp);};document.body.appendChild(b);retryBtn=b;}" +
            "function closeOv(doRefresh){if(ov&&ov.parentNode)ov.parentNode.removeChild(ov);ov=null;ovFrame=null;if(doRefresh){try{if(typeof window.onRefresh==='function')window.onRefresh();}catch(e){}}}" +
            "function openOv(url,title){if(!/^https:\\/\\/(?:muc|safe|id|titan)\\.heytap\\.com(?:\\/|$)/i.test(String(url||'')))return;closeOv(false);var w=document.createElement('div');w.style.cssText='position:fixed;inset:0;z-index:2147483646;background:#fff;display:flex;flex-direction:column;';" +
            "var bar=document.createElement('div');bar.style.cssText='height:44px;background:#1d4ed8;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 12px;font-size:14px;font-family:-apple-system,sans-serif;';" +
            "var sp=document.createElement('span');sp.textContent=title||'OPPO 安全校验';" +
            "var bt=document.createElement('button');bt.textContent='返回';bt.style.cssText='background:rgba(255,255,255,.2);color:#fff;border:0;border-radius:6px;padding:5px 10px;font-size:13px;';" +
            "bt.onclick=function(){if(obsCb){var c=obsCb;obsCb=null;sendCb(c,{code:0,msg:'success!',data:{}});closeOv(false);}else{closeOv(true);}};" +
            "var fr=document.createElement('iframe');fr.src=url;fr.style.cssText='flex:1;width:100%;border:0;';" +
            "bar.appendChild(sp);bar.appendChild(bt);w.appendChild(bar);w.appendChild(fr);document.body.appendChild(w);ov=w;ovFrame=fr;}" +
            // loginResp 先保留再提交：失败/超时上游不会重发 onFinish，
            // 靠保留的 loginResp + 重试按钮可重试，不必重新登录
            "function finishLogin(loginResp){if(loginResp)pendingLoginResp=loginResp;if(submitting||!pendingLoginResp)return;submitting=true;hideRetry();toast('正在保存 OPPO 账号与角色...');" +
            "bridgeFetch('/__oppo_bridge/complete',{loginResp:pendingLoginResp})" +
            ".then(function(d){if(d&&asJson(d).ok){pendingLoginResp=null;hideRetry();location.replace(asJson(d).redirectUrl||PANEL);}else{submitting=false;toast((d&&asJson(d).error)||'OPPO 登录保存失败');showRetry();}})" +
            ".catch(function(e){submitting=false;toast(e&&asJson(e).name==='AbortError'?'保存超时，请重试':'请求异常：'+e);showRetry();});}" +
            "if(isTop){window.addEventListener('message',function(ev){if(!/^https:\\/\\/(?:muc|safe|id|titan)\\.heytap\\.com$/i.test(String(ev&&ev.origin||'')))return;if(!ovFrame||ev.source!==ovFrame.contentWindow)return;var d=ev&&ev.data;if(!d||!asJson(d).__oppoPopupFinish)return;var p=asJson(d).param||{};" +
            "if(obsCb){var c=obsCb;obsCb=null;sendCb(c,{code:0,msg:'success!',data:p});closeOv(false);return;}" +
            "var tk=p&&p.data&&p.data.ticket;if(String(p.code)==='200'&&tk&&execCb){var ec=execCb,eb=execBiz;execCb=null;execBiz='';sendCb(ec,{code:0,msg:'success!',data:{businessId:eb,code:'VERIFY_RESULT_CODE_SUCCESS',msg:'success',requestCode:'',ticket:tk}});closeOv(true);return;}" +
            "var op=p&&p.data&&p.data.operate;if(op&&op.operateType==='loginVerify'&&op.operateSuccess&&p.data&&p.data.needResult){closeOv(true);}});}" +
            "window.HeytapNativeApi={getNavBarType:function(){return 0;},invoke:function(method,paramStr,cb){" +
            "var p={};try{if(typeof paramStr==='string'&&paramStr)p=JSON.parse(paramStr);else if(paramStr&&typeof paramStr==='object')p=paramStr;}catch(e){}" +
            "if(method==='vip.makeToast'){toast(p.content||'');sendCb(cb,{code:0,msg:'success!',data:{}});return true;}" +
            "if(method==='vip.openAndObserveWebview'){if(!p.content){sendCb(cb,{code:5999,msg:'content is empty',data:{}});return true;}obsCb=cb;openOv(p.content,'OPPO 验证');return true;}" +
            // auth_verify 防重入：进行中不重复发起（不覆盖 execCb、
            // 不叠开校验层），失败/超时清掉回调并释放，可再次拉起
            "if(method==='account.CallMethodExecutor'){if(authVerifying){toast('安全校验正在进行，请稍候');return true;}authVerifying=true;execCb=cb;execBiz=String(p.businessId||'');toast('正在拉起安全校验...');" +
            "bridgeFetch('/__oppo_bridge/auth_verify',p)" +
            ".then(function(d){authVerifying=false;if(d&&asJson(d).ok&&asJson(d).verifyUrl)openOv(asJson(d).verifyUrl,'OPPO 安全校验');else{execCb=null;execBiz='';toast((d&&asJson(d).error)||'安全校验初始化失败');}})" +
            ".catch(function(e){authVerifying=false;execCb=null;execBiz='';toast(e&&asJson(e).name==='AbortError'?'安全校验超时，请重试':'安全校验异常：'+e);});return true;}" +
            // postMessage fail-closed：referrer 非 heytap 子域时不发送（绝不 '*')
            "if(method==='vip.onFinish'&&!isTop){try{var ro=new URL(document.referrer).origin;if(/^https:\\/\\/(?:muc|safe|id|titan)\\.heytap\\.com$/i.test(ro)){window.top.postMessage({__oppoPopupFinish:true,param:p},ro);}}catch(e){}return true;}" +
            "if((method==='vip.onFinish'||method==='accountExternalSdk.setToken')&&isTop){var lr=p.loginResp||p;if(lr&&lr.accountToken&&lr.accountToken.idToken){finishLogin(lr);}sendCb(cb,{code:0,msg:'success!',data:{}});return true;}" +
            "sendCb(cb,RES[method]||{code:-1,msg:'unknown method',data:{}});return true;}};" +
            "})();"
        );
    }

    function oppoInjectHtml(html: string, dev: unknown, gameId: string) {
        const scriptTag = "<script>" + oppoBuildInjectScript(dev, gameId) + "</script>";
        if (/<head(?:\s[^>]*)?>/i.test(html)) {
            return html.replace(/<head(?:\s[^>]*)?>/i, (m: unknown) => m + scriptTag);
        }
        return scriptTag + html;
    }

    function isOppoWebActive(state: Record<string, unknown>, url: string) {
        // 二次安全校验页（identify-engine-web）不注入网页登录脚本
        if (
            /^https:\/\/id\.heytap\.com(?::443)?\/identify-engine-web(?:[/?#]|$)/i.test(
                String(url || ""),
            )
        )
            return false;
        const po = state && state.pendingOppoWeb;
        return Boolean(
            isPlainObject(po) &&
                po.nonce &&
                getGame(po.gameId) &&
                freshAgeMs(po.createdAt, PENDING_LOGIN_TTL_MS),
        );
    }

    function oppoIsValidGameLogin(res: unknown) {
        const view = (res || {}) as Record<string, unknown>;
        return Boolean(res && (!view.code || view.code === "200") && view.ticket);
    }

    // 上游 v2.2.0：secondaryToken 直登，失败且允许时 refresh 后重试。
    // prepareOppoSession 保留本地更严的 identity/落盘/瞬时兜底逻辑，
    // 这里只供 completeOppoWebLogin（无 idToken 时）换票校验。
    async function oppoEnsureGameLogin(
        state: unknown,
        gid: string,
        pkgName: unknown,
        cred: Record<string, unknown>,
        dev: unknown,
        sdkVer: unknown,
        allowRefresh: unknown,
    ) {
        let curDev = dev;
        let secondaryToken = oppoPickSecondaryToken(cred);
        let loginRes: unknown = null;
        let lastErr: unknown = null;
        let diag = "cached";
        if (secondaryToken) {
            try {
                loginRes = await oppoCallGameSdkLogin(pkgName, secondaryToken, curDev, sdkVer);
            } catch (e) {
                lastErr = e;
            }
        }
        if (!oppoIsValidGameLogin(loginRes) && allowRefresh) {
            let refreshResp: unknown = null;
            try {
                refreshResp = await oppoRefreshOpenAccount(curDev, cred.loginResp);
            } catch (e) {
                lastErr = e;
            }
            if (
                refreshResp &&
                asJson(refreshResp).success === true &&
                isPlainObject(asJson(refreshResp).data)
            ) {
                const d = asJson(refreshResp).data;
                const loginResp = asJson(cred.loginResp);
                if (
                    asJson(d).ssoid &&
                    loginResp.ssoid &&
                    String(asJson(d).ssoid) !== String(loginResp.ssoid)
                ) {
                    return {
                        loginRes: null,
                        secondaryToken,
                        dev: curDev,
                        diag,
                        lastErr: new Error("OPPO 登录账号绑定校验失败"),
                    };
                }
                if (
                    isPlainObject(asJson(d).secondaryTokenMap) &&
                    Object.keys(asJson(asJson(d).secondaryTokenMap)).length > 0
                ) {
                    cred.secondaryTokenMap = Object.assign({}, asJson(d).secondaryTokenMap);
                    asJson(cred.loginResp).secondaryTokenMap = Object.assign(
                        {},
                        asJson(cred.loginResp).secondaryTokenMap || {},
                        asJson(d).secondaryTokenMap,
                    );
                }
                if (asJson(d).deviceId) {
                    asJson(cred.loginResp).deviceId = String(asJson(d).deviceId);
                    curDev = ensureOppoDevice(state, gid, asJson(cred.loginResp).deviceId);
                }
                secondaryToken = oppoPickSecondaryToken(cred);
                if (secondaryToken) {
                    try {
                        loginRes = await oppoCallGameSdkLogin(
                            pkgName,
                            secondaryToken,
                            curDev,
                            sdkVer,
                        );
                        lastErr = null;
                        diag = "rt_ok";
                    } catch (e) {
                        lastErr = e;
                    }
                }
            }
        }
        return { loginRes, secondaryToken, dev: curDev, diag, lastErr };
    }

    async function completeOppoWebLogin(
        state: Record<string, unknown>,
        gameId: string,
        loginResp: Record<string, unknown>,
    ) {
        const gid = resolveGameId(gameId);
        const game = getGame(gid);
        const cfg = getChannelCfg(gid, "oppo");
        if (!cfg) throw new Error("当前游戏未配置 OPPO 渠道");
        if (!isPlainObject(loginResp)) throw new Error("OPPO 登录响应为空");
        const accountToken = isPlainObject(loginResp.accountToken) ? loginResp.accountToken : {};
        const idToken = String(accountToken.idToken || "");
        const ssoid = String(loginResp.ssoid || "");
        if (!ssoid) throw new Error("OPPO 登录响应缺少 ssoid");
        const bindCandidates = [
            accountToken.ssoid,
            accountToken.ssoId,
            accountToken.userId,
            loginResp.userId,
            loginResp.ssoId,
        ].filter((v) => v !== undefined && v !== null && String(v) !== "");
        for (const cand of bindCandidates) {
            if (String(cand) !== ssoid) throw new Error("OPPO 登录账号绑定校验失败");
        }
        try {
            const parts = idToken.split(".");
            if (parts.length === 3) {
                const payloadJson = base64DecodeUtf8(
                    parts[1].replace(/-/g, "+").replace(/_/g, "/") +
                        "=".repeat((4 - (parts[1].length % 4)) % 4),
                );
                const claims = safeJsonParse(payloadJson, null);
                if (isPlainObject(claims)) {
                    const sub = claims.sub || claims.ssoid || claims.ssoId || claims.userId;
                    if (sub && String(sub) !== ssoid) throw new Error("OPPO 登录账号绑定校验失败");
                    const exp = Number(claims.exp || 0);
                    if (exp > 0 && exp * 1000 < Date.now() - 60000) {
                        throw new Error("OPPO 登录凭证已过期，请重新登录");
                    }
                }
            }
        } catch (e) {
            if (e && /绑定|过期/.test(String(asJson(e).message || e))) throw e;
        }

        let dev = ensureOppoDevice(state, gid, String(loginResp.deviceId || ""));
        if (idToken) {
            const authResp = await oppoAuthorizeOpenAccount(dev, idToken);
            if (!authResp || authResp.success !== true) {
                throw new Error("OPPO OpenAccount 授权失败");
            }
            const authSsoid = isPlainObject(authResp.data)
                ? String(authResp.data.ssoid || authResp.data.ssoId || authResp.data.userId || "")
                : "";
            if (authSsoid && authSsoid !== ssoid) throw new Error("OPPO 登录账号绑定校验失败");
            const serverDevId = isPlainObject(authResp.data)
                ? String(authResp.data.deviceId || "")
                : "";
            if (serverDevId) {
                loginResp.deviceId = serverDevId;
                dev = ensureOppoDevice(state, gid, serverDevId);
            }
        }

        const gs = getGameState(state, gid);
        const prevCred = findChannelCredById(gs, "oppo", ssoid) || {};
        const cred: Record<string, unknown> = {
            loginResp,
            authorized: Boolean(idToken),
            updatedAt: Date.now(),
        };
        const sdkVer = parseInt(String(cfg.sdk_version), 10) || 6070105;
        let secondaryToken = oppoPickSecondaryToken(cred);
        if (!idToken && !secondaryToken) {
            throw new Error("OPPO 登录响应缺少 accountToken 与 secondaryTokenMap");
        }
        let displayNick = String(loginResp.userName || loginResp.accountName || ssoid);

        if (secondaryToken && cfg.package_name) {
            const gRes = await oppoEnsureGameLogin(
                state,
                gid,
                cfg.package_name,
                cred,
                dev,
                sdkVer,
                !idToken,
            );
            dev = gRes.dev as JsonView;
            secondaryToken = gRes.secondaryToken;
            const loginRes = gRes.loginRes;
            if (!idToken && !oppoIsValidGameLogin(loginRes)) {
                const detail = loginRes
                    ? "code=" +
                      asJson(loginRes).code +
                      (asJson(loginRes).msg ? " " + asJson(loginRes).msg : "")
                    : formatErr(gRes.lastErr || "无返回");
                throw new Error("OPPO 游戏换票失败: " + detail);
            }
            if (loginRes) {
                try {
                    if (asJson(loginRes).userName) displayNick = String(asJson(loginRes).userName);
                    const roleRes = await oppoCallGameSdkLatestRole(
                        cfg.package_name,
                        secondaryToken,
                        dev,
                        sdkVer,
                    );
                    const acctList =
                        (asJson(roleRes).accounts as unknown[]).length > 0
                            ? asJson(roleRes).accounts
                            : asJson(loginRes).fallbackAccounts;
                    if ((acctList as unknown[]).length > 0) {
                        const fmt = oppoFormatRoleAccounts(acctList);
                        const sorted = (acctList as JsonView[])
                            .slice()
                            .sort((a, b) => Number(b.loginTime || 0) - Number(a.loginTime || 0));
                        // 重登录保留此前已选小号，不被最近登录角色覆盖；
                        // 已选小号不在列表时不静默切最近、不覆盖选择（H3）：
                        // 保留旧选择与旧列表，prepare 将拒绝会话待用户重选。
                        const preferred = String(prevCred.chosenAccountId || "");
                        const best = preferred
                            ? (acctList as JsonView[]).find((a) => a.accountId === preferred)
                            : sorted[0];
                        if (best) {
                            cred.subAccounts = asJson(fmt).subAccounts;
                            cred.chosenAccountId = best.accountId;
                            if (asJson(asJson(fmt).labelMap)[String(best.accountId)])
                                displayNick = String(
                                    asJson(asJson(fmt).labelMap)[String(best.accountId)],
                                );
                        } else {
                            // 已选小号不在新列表：subAccounts 更新为 fresh
                            // 列表供面板重选，chosen 保留旧选择不静默切换
                            // （下方 fallback 回填 chosenAccountId）。
                            cred.subAccounts = asJson(fmt).subAccounts;
                            if (prevCred.nick) displayNick = String(prevCred.nick);
                        }
                    }
                } catch (_) {}
            }
        }

        if (!cred.chosenAccountId && prevCred.chosenAccountId) {
            cred.chosenAccountId = String(prevCred.chosenAccountId);
            if (!Array.isArray(cred.subAccounts) && Array.isArray(prevCred.subAccounts)) {
                cred.subAccounts = prevCred.subAccounts;
            }
        }
        // 凭据完整性：无任何续期凭证（refresh/primary/secondary）的残缺
        // 凭据不保存、不报成功
        const renewable =
            String(accountToken.refreshToken || "") ||
            String(loginResp.primaryToken || "") ||
            secondaryToken;
        if (!renewable) throw new Error("OPPO 登录凭据不完整（缺少续期凭证），请重新登录");
        cred.nick = displayNick;
        saveChannelCred(gs, "oppo", cred);
        gs.activeMode = "oppo";
        state.panelGame = gid;
        state.pendingOppoWeb = null;
        if (!saveState(state)) throw new Error("OPPO 登录保存失败，请重试");
        notify((game ? game.name : gid) + " OPPO 登录成功", displayNick, "已切换当前模式为 OPPO");
        return {
            ok: true,
            nick: displayNick,
            redirectUrl: PANEL_BASE + "?game=" + encodeURIComponent(gid) + "&msg=oppo_ok",
        };
    }

    const OPPO_ID_V1 = {
        baseUrl: "https://id-cn.heytap.com",
        signKey: "4iAEb620alQ8s8c8ss8o0K8sS",
        signSecret: "80620774fE983aab1E8C564e3f213b62",
        acAppKey: "CuGsbe6HdAe6vDBHFew2Di",
        rsaPubSpki:
            "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDpgSW5VkZ6/xvh+wMXezrOokNdiupuvuMj4RVJy44byWDupl4H37z907A26RVdFzMeyLUQB4rsDIaXdxCODlljWW+/K96uF5MsDtOFUBw7VlOclIjcYTv/YDQEul8JoXoOuy1Yf3b5sbTpTuVTcl97tAuLJ8PoGe2K7N3B1eUQqQIDAQAB",
        sceneWeb: "7ZnczV5V9PmYBpMCKTiL",
        sceneAndroidSdk: "99m1eE15MAUPz7pEtMUw",
        captchaAppId: "4060aaa7cc8011b8664cb83cf655c3c0",
        captchaDomain: "https://captcha-sec.heytapmobi.com",
    };

    Object.assign(ctx, {
        oppoBuildInjectScript,
        oppoInjectHtml,
        oppoIsValidGameLogin,
        oppoEnsureGameLogin,
        completeOppoWebLogin,
        isOppoWebActive,
        OPPO_ID_V1,
    });
}
