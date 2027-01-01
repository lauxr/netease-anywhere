# netease-anywhere

基于 [Naptila/netease-android](https://github.com/Naptila/netease-android) 的 [Anywhere](https://github.com/NodePassProject/Anywhere) `.amod` 模块，在 iOS 上切换网易游戏安卓官服与全渠道服。

## 导入

- 一键导入：`anywhere://add-module?link=https%3A%2F%2Fraw.githubusercontent.com%2Flauxr%2Fnetease-anywhere%2Fmain%2Fmodules%2FNetEaseAnywhere.amod`
- 订阅链接：`https://raw.githubusercontent.com/lauxr/netease-anywhere/main/modules/NetEaseAnywhere.amod`

## 使用

1. Anywhere 开启 MITM，安装并信任根证书，导入并开启本模块。
2. 开启 Anywhere 连接，Safari 打开 `https://mgbsdk.matrix.netease.com/netease-panel`。
3. 选游戏与渠道登录，点「打开游戏」。游戏若在后台，先划掉再开。
4. 登录过一次后，可在模块详情页用参数下拉切渠道，默认「跟随面板」。
5. 备份：面板「通用设置 → 备份登录数据」，用至少 8 位口令导出 `.json`；删模块或换机后导入该文件，会覆盖现有数据。
6. 清除全部登录数据：面板「通用设置」内二次确认。数据损坏时也可用它重置。

凭证在设备上加密保存。备份用口令加密，口令忘记无法恢复。删除模块会清除凭证。

## 面板打不开 / 404

1. Anywhere 连接已开，且不是 Strict 模式。
2. 模块、模块内 MITM 规则集、MITM 总开关都已开启。
3. 根证书已安装，并在 iOS「证书信任设置」里完全信任。
4. 地址是 `https://mgbsdk.matrix.netease.com/netease-panel`。关掉旧标签页重开。
5. 停用占用相同域名后缀的其它模块。
6. 刚更新过就刷新订阅。不要删掉重新导入，会清凭证。
7. 看 Anywhere 请求日志，确认该域名被 MITM。
8. 面板提示数据损坏时，用「清除全部登录数据」后重新登录。

## 支持范围

- 游戏：光·遇、明日之后、第五人格、阴阳师、蛋仔派对、实况足球，及其他网易 MPay 游戏（通用扫码）
- 渠道：官服 iOS / 安卓、4399、B站、华为、荣耀、VIVO、OPPO、应用宝（微信/QQ）、九游（含《明日之后》）、快手、233 乐园

## 构建

```bash
npm ci
npm run pack
npm run pack:check
npm test
npm run test:e2e
npm run test:panel
npm run check
```

## 开源协议与致谢

[GPL-3.0-only](LICENSE)。协议逻辑源自 [Naptila/netease-android](https://github.com/Naptila/netease-android)（更早来源包括 [KKeygen/idv-login](https://github.com/KKeygen/idv-login)），感谢原作者。本项目与网易及各渠道方无关。
