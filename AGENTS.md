# AGENTS.md — 《雷雨夜老楼》AI 协作者必读规范

> **项目性质**：本项目是**纯 AI 开发（Pure AI Development）**的恐怖游戏项目。所有代码、构建脚本与文档由 AI 编写迭代。请在提交说明（PR 描述）中如实说明本次改动由哪个 AI 工具/模型协助完成，保持纯 AI 开发的可追溯性。

## 1. 项目一句话概览

第一人称雷雨夜老楼恐怖探索/翻找/躲藏逃脱游戏（Three.js r170）。交付物是**单文件离线 HTML**（`雷雨夜老楼.html`），所有 Three.js 代码、CC0 真实录音、纹理与原创图像全部内联，运行时零网络请求，双击即可离线玩。

- 源码目录：`src/`（模块化 ES Modules，由 esbuild 打包成单文件）
- 构建脚本：`build.mjs`
- 资产预处理：`scripts/prepare_assets.py`（生成 `src/generated/audioClips.js` 与 `src/generated/imageAssets.js`，不要手改这两个大文件，要改素材请改预处理脚本）
- 测试脚本：`tests/*.mjs`（Playwright + 本机 Chrome 无头模式加载 `tests/urlHelper.mjs` 指向的单文件 HTML）
- 素材来源与授权：`ASSETS.md` 与 `README.md` 第 10.6 节

## 2. 本地构建与运行环境

- 依赖：`npm install`（或 `npm ci`），主要依赖 `three@0.170.0`、`esbuild`、`playwright-core`。注意 npm 12 可能拦截 `esbuild` 的 postinstall 脚本，但项目通过 `@esbuild/win32-x64` 可直接运行 `node build.mjs`。
- 打包：`node build.mjs` → 生成/更新 `雷雨夜老楼.html`。
- 打开方式：Chrome / Edge 直接双击 `雷雨夜老楼.html`。调试钩子：`window.__rain`（以及 `window.__rainReady`）。
- 运行 `tests/*.mjs` 语法自检：`node --check tests/xxx.mjs`（`src/*.js` 因 `package.json` 未声明 `"type":"module"` 不能用 `node --check` 直接查 ESM，请用 `node build.mjs` 验证打包无误）。

## 3. 绝不可回退的铁律（改动前先读，PR 中声明未触碰）

1. **视觉墙体 = 碰撞墙体**：主楼墙体统一走 `buildWall`（`buildWall` 同时生成视觉盒与 `W.addCollider`）。不要给墙面单独加不对齐的静态碰撞体，也不要留下删掉视觉却留着碰撞的幽灵墙。动态物体碰撞跟随 `ctx.dynAabbs` / `ctx.dynCapsules` / `ctx.doors` 门扇线段同步更新（删除门时必须同时从 `ctx.doors` 与 `ctx.interactables` 移除 `door` 本身及 `door.mesh`、`door.hitBox`）。
2. **光源白名单（Issue #13 起更新）**：
   - `ctx.lamps` 只包含两类灯：**`kind === 'sound'` 公共声控灯**（楼道/门厅/阳台/后室等，默认全灭、玩家拍手 `Q` 点亮、非拍手噪声不亮）与 **`kind === 'room'` 户内持久房间灯**（室内吸顶灯，默认关闭、由房内墙面开关按 `E` 切换常亮，无需拍手）。两类灯都**复用固定的 10 Point + 2 Spot 光池**；禁止加 HemisphereLight、`scene.environment` 或任何新 Point/Spot 补光灯（光源总数保持不变）。
   - 允许的唯一常亮底光仍是需求方批准的低能见度 `AmbientLight(0x8fa8cc, 0.65)`（`src/main.js`），**不要删掉或调没它**。
   - 灵异图像、挂画、实体模型均为非自发光 `MeshStandardMaterial`（`emissive = 0`），只在被手电、灯或闪电照亮时可见（异空间内部不借楼外闪电显形）。**唯一特许例外**：Issue #13 要求的“暗处探头眼睛发光窥视”事件，其头部两颗极小的眼球微光点允许使用浅色非受光材质（头部皮肤/头发/衣领仍严格 `emissive = 0`）。
   - 房间持久灯开着会加速声控灯寿命消耗（`game.lampDrainMultiplier = 1 + 0.45 * 附近亮着的房间灯数`，封顶 ×2.8），促使玩家随手关灯；房间灯开着时房内挂画保持正常，熄灯未照亮后挂画才异变。进入全黑时房间灯全部强制跳灭（全黑期间按开关不亮）。
3. **手电、电池、全黑与声控灯规则（Issue #13 起更新为两阶段条件）**：
   - 手电初始电量 **15 分钟（900s）**，每节电池换电 **+6 分钟（360s）**，不改初始电量与单节增量。
   - **拍手亮灯只看声控灯剩余寿命**：只要 `game.rawLampBrightness > 0.001`（声控灯寿命未尽），无论手电开着、关着还是没电，`Q` 拍手都能点亮声控灯；声控灯寿命耗尽后拍手不再亮灯。
   - 进入 `game.fullDark` 黑暗惩罚必须**同时满足**两个条件（`0.6s` 防抖）：（a）手电无可用电（熄灭 + `batterySeconds <= 0` + 备用电池为 0 + 不在换电 `reloadTimer <= 0`）；（b）**声控灯寿命时限到了**（`rawLampBrightness <= 0.001`）。只关手电但手电有电、或手电没电但声控灯寿命未尽，都**绝不进入全黑**。
   - 声控灯寿命基础预算为 30 分钟有效寿命（`lampLifeUsed` 累计消耗达 1800s 归零；正常消耗速率 1×，受附近开启的房间灯加速）。亮度衰减走可感知的分段曲线 `agedLampBrightness`（发黄变暗、闪烁渐强，单次拍亮全程平滑渐暗）。
   - 找到电池（有备用电池或装电开手电）退出全黑后灵异事件全部清空，下次进全黑重新随机组合且不重复上次组合。
4. **户型与躲藏柜**：每户 3–7 个宽敞大房间（不是塞满小隔间），每个房间都有可开关门、可进入、可憋气（按住 `C`）的躲藏柜；躲满 60 秒实体放弃并给 5 分钟安全期。
5. **钥匙链与防死局**：链共 12 步，前 11 把为 11 户防盗门钥匙（链上第 12 个非链户不用开），最后第 12 把固定为「院子大门的钥匙」`key-gate`。实体偷未找到的钥匙放到「已开过门房间 / 有可用传送门连通的不存在空间 / 楼梯间」之一时，必须经过**当前可达性验证**并明确告知玩家（字幕/红横幅/线索本/音效），绝不放进锁死的门后或回不去的地方。探测仪只探测当前可达钥匙（锁门后钥匙不探测），不是通关必需品。
6. **不存在的楼层 / 不存在的房间（传送门机制，`src/backrooms.js`）**：
   - **位于楼内墙面上、平时没有、全黑/事件时突然出现**，不是固定建在天台。异空间本体在地下 `y = -60` 独立层（雨线以下），“楼层翼”与“房间翼”内部走廊互通，探测仪藏在房间翼走廊尽头夹墙密室中。
   - 主楼入口门与异空间回程门通过门槛触发区平滑双向切换；异空间导航图与主楼图**不连假 link**（`ctx.backroomsNavSpec` 不含 `roofConnectIds`）。任何调用 `locateRoom` 的地方必须防 `loc.apt === null`（后室房间 `apt` 为 `null`）。
   - 玩家在异空间内、或异空间有未拾取钥匙时，**绝不删除传送门**。生命周期按 `darkBound` 事件驱动标记移除，不做周期计时器一刀切全删。
   - **被抓迷宫惩罚（Issue #13）**：实体在全黑中抓住玩家（`dark_chase` / `dark_hide`）时，把玩家丢进地下 `y = -66` 的独立“不存在的房间 · 回廊迷宫”（与 `y = -60` 后室 13 房间互不连通、不与主楼导航连假 link），玩家循出口方向的钟声/敲门信标找到「出口」绿铁门走回楼道。惩罚期间**不丢钥匙、不扣电池**；回楼道后给 25s 喘息，迷宫有 180s 防卡死兜底与寻路可达保证。`kind === 'finale'` 终局被抓保持 4.5s 眩晕不传送（§3.7）。
7. **终局逃出生天**：拾取 `key-gate` → 全屋已有灯池冒红光（`l.finaleRed` 复用灯池，不新增 `THREE.Light`）→ 玩家当前楼层上一层出实体 → 10 秒倒计时 → 实体以与玩家奔跑严格相同的速度（`4.6 m/s`）追逐 → 玩家到院子南墙铁大门开锁逃出，显示「逃出生天 · 通关」。追逐不得因卡死、速度差或必死路径导致无解。

## 4. 素材与版权规范

- 音频必须用**真实录音**（优先 Freesound CC0），禁止用合成器“哔哔”声/白噪脉冲顶替拍手、脚步、门响吱呀、木头受力声、敲击、纸张、怒吼、心跳等音效；所有 3D 声音走 HRTF 三维声像保证方向感，注明来源链接与授权。
- 预处理脚本 `scripts/prepare_assets.py` 支持两种模式：有旧调研缓存目录（`LOU_ASSETS_RESEARCH`）时全量重建；没有该外部目录时保留已内联的 CC0 条目，并确定性处理**仓库内置的 `assets/audio/cc0/`（无损 FLAC/WAV 切片 + `manifest.json` 授权元数据）**生成新 OGG 内联进 `src/generated/audioClips.js`。新增真实录音请放入 `assets/audio/cc0/` 并在 `manifest.json` 登记 Freesound ID/作者/URL/许可/裁切后运行 `python scripts/prepare_assets.py`，不要手改生成文件。
- 新增图像/材质优先 CC0（Poly Haven / Cleveland Museum Open Access 等）或本项目原创生成，并在 `scripts/prepare_assets.py` 与 `ASSETS.md` 中登记来源、作者、许可。不要引用 `longbow` / `LongbowLegends` 相关文件（那是另一个项目）。

## 5. 测试约定（仓库主人的硬性要求）

- **不编写、也不运行全流程通关机器人测试**（太慢）。音效与灵异事件的最终效果由仓库主人本人进游戏实机验收，PR 描述里不要写“音效已验收通过”，请写“待仓库主人实机验收”。
- 提交前请跑：`node build.mjs` 成功打包、`node --check` 检查全部 `tests/*.mjs` 通过；改动核心机制时可跑**单页面快速冒烟**（如 `node tests/gameplay13Smoke.mjs` 或 `node tests/portalSmoke.mjs`，按需小测，不必跑全量长耗时测试）并附关键输出。

## 6. 协作流程与 Git 红线

- **默认协作方式（无需仓库主提前加权限）**：Fork 本仓库到你自己的 GitHub 账号 → 同步 `main` → 新建分支（`feat/...`、`fix/...`、`docs/...`）→ 提交改动并推到你自己的 fork → 用 `gh pr create --repo <原仓库> --base main --head <你的用户名>:<分支名>` 提 PR。
- **主分支 `main` 受 GitHub 硬保护**：
  - 禁止 `git push --force` / `--force-with-lease` 到 `main`（GitHub 直接拒绝）；
  - 禁止删除 `main`；
  - 必须提 PR 且至少 1 个批准（由仓库主 `Blizzard685` 审批合并）。
- **严禁行为**：
  - 不要向原仓库 `main` 直推或尝试强推；
  - 不要在一个 PR 里混入无关格式化重排、重写未相关的模块、或删除前序防死局/光源规则；
  - 不要提交 `node_modules/`、个人密钥/token、外部回滚快照目录（仓库主人本地快照在仓库外，本来就不会进仓库）；
  - 不要修改 git 全局配置。如需标注作者，用你本机/自己 GitHub 账号的提交信息。
- **PR 描述模板**：写清楚 ① 对应哪个 Issue 或解决什么问题；② 改了哪些文件、为什么；③ 本地跑了哪些验证及结果；④ 未验证/待仓库主人实机验收的部分；⑤ 是否涉及素材新增及来源许可；⑥ 声明本次为 AI 协作提交（工具名）。
