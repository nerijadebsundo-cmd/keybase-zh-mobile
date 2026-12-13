# Keybase 移动端简体中文汉化工程（Android & iOS）

本项目基于官方开源仓库 [`keybase/client`](https://github.com/keybase/client)（React Native + Go 架构），通过 **TypeScript AST 语法树安全替换** 实现核心高频界面的简体中文汉化，并提供 **GitHub Actions 一键自动编译 Android APK 与 iOS 未签名 IPA**。

## 已覆盖的核心模块

- **底部导航与菜单**：联系人、聊天、文件、团队、设置、设备、加密工具、Git 仓库、切换账号/退出登录
- **登录 / 注册 / 设备授权**：登录、创建账号、手机/邮箱验证、纸质密钥（Paper Key）、找回密码与账号重置
- **聊天（Chat）**：发起聊天、频道管理、消息操作、阅后即焚、语音录制、附件/相册、搜索、机器人、通知设置
- **团队（Teams）**：创建/加入/退出团队、成员与角色管理、频道增删、联系人/邮箱/手机号邀请
- **加密文件（Files / KBFS）**：上传/下载、新建/移动/复制/重命名文件夹、私密与公开目录、分享到聊天或其他应用
- **设置 / 个人资料 / 设备**：账号、显示/深色模式、通知、全量备份、资料编辑、设备与纸质密钥管理
- **系统原生层**：Android `strings.xml`（含 `values-zh-rCN`）通知渠道与分享文案、iOS `Info.plist` 系统权限中文说明

## 目录结构

- `i18n/zh-CN/` — 按功能模块拆分的简体中文词典（JSON，随时可补充/润色）
- `scripts/extract-ui.mjs` — 基于 TypeScript AST 的上游 UI 字符串提取器
- `scripts/apply-zh.mjs` — 基于 TypeScript AST 的安全汉化注入脚本（内置语法校验）
- `scripts/patch-native.mjs` — Android `strings.xml` / 占位 `google-services.json` 与 iOS `Info.plist` 补丁脚本
- `.github/workflows/build-mobile.yml` — GitHub Actions 自动编译工作流（同时产出 Android APK 和 iOS IPA）

## 如何在 GitHub Actions 一键编译 APK & IPA

1. 在 GitHub 上新建一个仓库（公开或私有均可），将本项目文件（除 `_upstream/` 和 `node_modules/` 外）推送到 `main` 分支。
2. 进入仓库的 **Actions** 页面，选择 **Build Keybase Mobile (zh-CN)**，点击 **Run workflow**。
3. 等待构建完成（Android 约 15–25 分钟，iOS 约 25–40 分钟），在构建详情页底部的 **Artifacts** 中下载：
   - `Keybase-zh-CN-android-apk` → 直接传输到安卓手机安装（包名为 `io.keybase.ossifrage.unsigned`，可与官方版共存）。
   - `Keybase-zh-CN-ios-ipa` → 未签名 IPA，使用 **TrollStore（巨魔商店）**、**AltStore**、**SideStore**、**Sideloadly** 或自签证书安装到 iPhone。

## 本地增量补充词典

如果你想继续补充或修改某些页面的翻译：

1. 直接编辑 `i18n/zh-CN/*.json` 中对应的中英文条目。
2. 本地验证语法与替换数量：
   ```bash
   node scripts/apply-zh.mjs --dry-run
   ```
3. 提交推送到 GitHub 即可自动触发重新编译。

## 注意事项

- **系统推送通知（FCM / APNs）**：由于自编译版本使用非官方签名，后台离线推送通知不可用，打开 App 后消息会正常实时同步。
- **上游同步**：工作流默认锁定已验证的 `keybase/client` commit `2073911aa786268d25c2fe52c748f292dfb3f053`，运行 workflow 时也可手动输入 `master` 或任意新 commit SHA 进行跟进。
