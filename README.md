# 雷雨夜老楼 · 项目交接文档

> **纯 AI 开发声明（Pure AI Development）**：本项目的玩法设计、程序源码、美术/音效资源整合代码、测试脚本与技术文档均**由 AI 编写与迭代完成**，无人工手写业务代码。音频与第三方纹理素材采用 CC0 / 公共领域真实素材，部分图像与模型贴图为本项目原创 AI 生成，完整来源与授权见 [ASSETS.md](ASSETS.md) 与本文第 10.6 节。
>
> **协作方式**：本项目以公开仓库协作组方式协同开发。外部协作者（含各类 AI agent）请阅读 [AGENTS.md](AGENTS.md) 与 [协作邀请.md](协作邀请.md)，通过 **fork + 分支 + Pull Request（合并请求）** 提交修改；主分支 `main` 已开启强制保护（禁止 force push、禁止删除、必须 PR 经仓库主审批合并）。

本项目是一个基于 **Three.js r170** 的第一人称雷雨夜老楼探索/翻找生存游戏。成品是**单个 HTML 文件**，Three.js、后处理与游戏代码全部内联，**不依赖任何网络请求或本地服务器**，双击即可离线运行。

仓库里除了可直接玩的 `雷雨夜老楼.html`，还附带了完整源码（`src/`）、打包脚本（`build.mjs`）、依赖锁文件（`package-lock.json`）以及自动化验收脚本（`tests/`），方便后续开发者直接接手修改与复测。

---

## 1. 快速上手

### 1.1 直接游玩（无需装环境）

双击打开本目录下的 `雷雨夜老楼.html`（推荐最新版 Chrome / Edge 桌面浏览器），选择「进入院子」开始游戏并锁定鼠标。操作说明、设置和观景点分别收在子菜单中。按 Esc 返回菜单时暂停探索计时。

想看雨夜院落的倒影，可以走到单元门前的台阶附近按一次 `Q`，再退几步看水面。门灯会随声控计时熄灭。高画质与均衡档使用画面深度计算接触阴影，流畅档保留小方砖、旧漆和雨水反射，跳过全屏后处理。可用 `node tests/wetNightSmoke.mjs` 检查画质切换和离线渲染。

| 按键 | 功能 |
| --- | --- |
| `W A S D` | 移动（推开未上锁的门、走进门洞） |
| 鼠标移动 | 视角（点击画面锁定鼠标；`Esc` 释放鼠标） |
| `Shift` | 快走 / 奔跑（追逐时与实体同速，靠转弯和关门甩开） |
| `Q` | **拍手**：触发附近声控灯短暂亮起（有声音，可能引来远处的微动静或实体） |
| `F` | 开关手电筒（开启消耗电量；无电但包里有备用电池时自动装一节） |
| `E` | 翻找 / 拉抽屉、开合柜门与冰箱门、掀床垫与沙发垫、推开暗墙或杂物、开锁防盗门、拾取物品、阅读纸条；对准**躲藏柜**进出柜子；终局对准院门开锁开门 |
| `R` | 消耗 1 节备用电池换电（电量 `+6` 分钟（360 秒）并点亮手电） |
| `C`（或 `T`） | **柜内按住憋气**（停止呼吸声，憋气条缓慢下降，松开恢复；憋不住会大口喘气） |
| `G` | **开关盖革探测仪**（在“不存在的房间”的密室中拾取后获得；靠近可探测钥匙点击变密，开启发声会惊动附近的东西；不拿也能通关） |
| `B` | 展开或收起安居里勘查图，查看本局已走过的房间、标注和足迹。也可按 `Esc` 收图。 |
| `Tab` | 打开「线索本与钥匙串」（户门锁状态、读过的纸条与便签、被拿走的钥匙去向，按分类与本局记录时间回查已知线索，以及可展开的 **51 项图像/音频素材来源与许可清单**） |
| `H` | 在精简和详细提示间切换，菜单「设置」中也可以切换。默认只常显电池图标和准星。 |
| 纸条或线索本打开时 `Esc` / `E` / `Enter` / `Space` | 关闭当前弹窗 |

<details>
<summary>展开查看主菜单、楼道和线索本实机对照</summary>

以下为本项目在 Chrome 中的本地截图，使用固定种子 20261225。楼道采用同一观景机位，新版等开场字幕淡出后拍摄。线索本填入示例记录以展示排版。

| 改动前 | 改动后 |
| --- | --- |
| ![旧版主菜单](docs/noir/beforemenu.webp) | ![新版主菜单](docs/noir/finalmenu.webp) |
| ![旧版三楼](docs/noir/beforehall.webp) | ![新版三楼](docs/noir/finalhall.webp) |

![线索本示例](docs/noir/finalnotes.webp)

</details>

#### 雨夜界面与楼道异响

开场先读单元门旁木架上的纸条。忘了去处可以按 Tab，线索本顶端写着当前目标。已开门牌划掉，有钥匙的门牌用红框标记。随身记录和素材清单收在左页下方。钥匙失窃、躲藏呼吸和南院门倒计时不依赖详细提示。

菜单与显示逻辑见 `src/noir.js`、`src/noir.css`。全黑时的楼道足印见 `src/landingTrace.js`。它只在楼层平台产生，不占用六类事件的抽签位。视野内的落点会等待玩家移开目光，结束全黑时清理。开场和灰泥两张 WebP 的许可及打包方法见 [ASSETS.md](ASSETS.md)。

#### 安居里勘查图

步行时按 **B** 暂停查看院落、六层住宅和天台。先看院落图上的三处翻找点，图上不会指出钥匙在哪一处。回到楼里，斜线表示尚未勘查，走进房间后才绘出轮廓。两边都到过的室内门洞用金线标出。复式阁楼画在入户层的独立附图中。图纸省略家具，仅供辨向。

- 点图上的房间或下方房间名，在「待查」「已查」「未标」间切换。标记只代表自己的判断，房间里的物品不会自动列出来。
- 拖动时间条或点「回放足迹」跟随最近的步行路线自动换层。回放跳过静止时间，仅回看位置和朝向，门锁、已绘房间和标记保持当前状态。点「回到现在」返回当前位置。
- 足迹每走约 0.6 米采样一次，最多保留 4096 个点，满后分批移除最旧的 512 个点。跨层、传送和离开可记录区域时断开。观景飞行、未解锁的观景户、异空间、柜内与终局追逐不提供勘查图。
- 图纸和标记只留在本局内。刷新前可用「导出本页 PNG」保存 1440 × 740 的图纸，含本局种子和足迹时间。导出图片不能恢复进度。

### 1.2 核心玩法循环

1. **开局**：12 户防盗门里 **11 户初始上锁**（链式主线），另有 **1 户链外第 12 户初始未上锁**（`game.freeApartmentIndex`，里面可找到额外补给）。站在雷雨庭院中，先在**户外**寻找第一把钥匙。当前目标栏会提示三个候选容器：**砖花坛（旧盖板下）**、**绿铁信箱（柱上小门内）**、**晾衣绳下防雨布杂物箱**；单元门旁木架上也有一张起点提示纸条。
2. **院子三箱规则**：第一把钥匙随机藏在 3 个箱子中的某一个；另外两个箱子里放有 **1 节电池 + 一张指路纸条**，纸条会明确告诉你钥匙在剩下哪个箱子里（不会让人在院子里瞎找）。
3. **逐户开锁链**：11 把链户钥匙（`key-apt-*`）依次开启 Hamilton 链上的 11 户防盗门。注意：游戏过程中**搜寻实体可能偷走你尚未找到的房间钥匙**，把它转移到已开房、不存在的房间或楼梯间——被偷时会有**文字横幅 + 音效 + `Tab` 线索本记录**，且新位置经过可达性校验，始终拿得到。
4. **房内线索**：进入一户后，玄关内侧墙上的木信报袋按 `E` 阅读可得到下一把钥匙的**明确位置纸条**（房号 + 房间名 + 家具名 + 具体隔层 + 黄色便签提示）。全黑时若找不到电池，靠拍手声音和声音方位判断周围的动静，必要时进躲藏柜憋气避险。
5. **第 12 把钥匙（院子大门钥匙）**：链上最后一户（`chainOrder[10]`）的房间容器里放着第 12 把钥匙 **`key-gate`（院子大门钥匙）**，而不是普通户门钥匙。
6. **终局与通关**：拿到院门钥匙后整栋楼声控灯**冒红光**，实体出现在你所在楼层的**上一层**，给 **10 秒**准备时间后开始**同速（4.6 m/s）追逐**。一路跑下楼、穿出单元门到院子南墙，用院门钥匙按 `E` 打开大铁门并走出大门线，弹出**通关结算面板**（可选择继续自由探索或重新开局）。

---

## 2. 各模块实现要点与验收状态

> 说明：§2.1–2.5 是第 1～3 轮打下的**基础规则与成果**（碰撞一致性、光源白名单、钥匙链防死局等，本轮均保留不回退，个别口径按用户拍板调整）；§2.6 是**本轮（第 4 轮）新交付的四大恐怖玩法模块**。完整通关手感与耳机音效体验由用户本人实机验收（见 §3）。

### 2.1 光照基础规则（模块一，已实测通过）

- **声控灯只认拍手**：
  - 玩家走近不亮、跑步/脚步不亮、按墙面开关也不亮（开关只响一声并提示“只认拍手声”）。
  - 按 `Q` 拍手后，听觉半径内的声控灯亮起，持续约 `5.5s` 后平滑熄灭。**只关手电但电量仍大于 0（或有备用电池）时不进入全黑，拍手照常亮灯。**
  - 拍手同时触发 `ctx.hooks.clap` 回调与浏览器 `rain-clap` 事件，并接入微动静“惊动”概率判定（见 §2.6 模块二）。
- **平时只有手电一小圈 + 极低微光（用户特许例外）**：
  - 手电是窄角聚光 `SpotLight(0xfff1d4, 0, 22, 0.36, 0.62, 1.5)`（半角 `0.36 rad`），开启强度 `26`。
  - 场景保留**一盏极低能见度微光** `AmbientLight(0x8fa8cc, 0.65)`（用户明确特许，让全黑时能勉强看见轮廓），它**不进入**逻辑声控灯池 `ctx.lamps`。`scene.environment = null`，所有新建家具与钥匙材质均为**非自发光** `MeshStandardMaterial`。
  - 另外两种瞬时/特殊光：**闪电**（雷暴短暂照亮）与**终局红光**（复用原声控灯池，不新增灯、不改 `l.kind`，见 §2.5）。
- **30 分钟声控灯衰减**：
  - `game.rawLampBrightness = max(0, 1 - playTime / 1800)` 线性衰减，实测 `t=300s → 0.833`、`900s → 0.5`、`1500s → 0.167`、`1800s → 0`。
  - 衰减到后期带轻微老化闪烁；满 30 分钟后亮度归零，**此后拍手完全不再亮灯**。HUD 左上「声控灯寿命衰减」进度条同步显示剩余百分比与寿命倒计时。

### 2.2 房间扩容与内部细节（模块二）

- **体积与户型差异化**（`src/constants3.js` + `src/apartments3.js`）：
  - 当前版本每户为 **3～7 个大房间**口径（实测总房间数（含密室/夹层）`5～7` 个、非密室房间 `4～7` 个、非密室地面层房间 `4～6` 个，最小非密室房间面积 `14.6 m²`），各户空间体积约为原单户的 **`4.04～5.44` 倍**（在 `3～8` 倍要求内）。
  - 户型类型：
    - `suite`（宽敞多室大宅，如 101、401、602）：多个宽敞大房间与合理走道；
    - `loft`（复式，如 102、201、402、501）：`5.72m` 挑高客厅、内部木楼梯爬上 `y0+3.0m` 阁楼卧室，阁楼另有护栏；
    - `flat`（大平层，如 302、601）：约 `2.85m` 层高的大面积房间；
    - `enfilade`（串堂房，如 202、301、502）：大套间互相穿堂连通。
  - 跨户房间几何重叠为 **0**；复式竖井 `V = BAY` 被上层楼板扣除（`rectSubtract`），不同楼层的复式不会重叠。
- **外壳扩容后的建筑自洽**：
  - 楼梯核心保持原样：`X ∈ [-2.1, 2.1], Z ∈ [-6, 6]`，6 层（`y0 = k*3`, `k=0..5`），天台 `y=18`，户门仍在 `X = ±2.1, Z = 1.1`。
  - 侧山墙扩到 `|X| = 27.0`（院墙 `|X| = 29` 之间留约 `1.8m` 侧巷），北立面扩到 `Z = -10.5`，南立面保持在 `Z = 6.0`（单元门、庭院、雨棚、街道关系不变）。
  - 南立面新增外挑阳台（世界中心 `|X| = 15.0`，带铁栏杆碰撞与阳台声控灯）。屋顶楼板、女儿墙、落水管、电线杆与乱拉电线都已随新外壳位置移动（`world.js` / `exterior.js`）。
- **可交互物件（全部真实 `E` 射线交互，非文字假动作）**（`src/interact3.js`）：
  - 多层抽屉独立拉合（拉出 `0.42m`），内部有独立隔间；
  - 柜门 / 冰箱门 / 衣柜门独立开合（开合角约 `1.82 rad`），内有隔板、挂衣杆、瓶罐装饰，也能藏道具；
  - 床垫与沙发垫可沿床尾/靠背铰链翻起约 `78°`（配细条纹床垫布材质与枕头）；
  - 纸箱杂物堆可向前推动 `1.45m`，尾部露出暗格；
  - 地板活门可掀开，内部升降托盘从坑底升到地面齐平（关闭时盖板可正常踩踏承重）。
- **内容分配与随机密室**：
  - 大量容器内部是**空的**（实测统计：约 336 个抽屉柜、77 个衣柜、86 张可掀床、10 组可掀沙发、10 台冰箱、74 个铁柜、23 堆可挪杂物，主链钥匙与电池只放一部分容器里），有真实翻找感。
  - **密室数量与位置随机**（默认 5 个种子下均为 7 处密室分布在不同户型中，不要求每户都有），类型有三种：
    - 滑动夹墙 `pushWall`（颜色略深、带松动的墙板，按 `E` 横向滑开）；
    - 衣柜后暗门 `wardrobePassage`（挡在墙洞前的旧衣柜，按 `E` 推开）；
    - 地板活门 `floorHatch`（藏升降托盘暗格）。
  - 非活门密室里保底放了一个**带盖铁木盒**（`暗室地上的带盖铁木盒`）装奖励电池或暗室纸条。密室只放额外奖励，**主通关链不依赖任何密室**。

### 2.3 钥匙与通关链（基础钥匙链 + 第 4 轮改动）

- **初始上锁与不可硬闯**：11 扇链户防盗门初始 `locked: true`；第 12 户（链外户 `freeApartmentIndex`）初始 `locked = false`，明确标注为未上锁。玩家推撞未上锁的门会自动推开，上锁门只会晃动并发声响提示。
- **防死局数学结构（非常重要，改代码时不要破坏）**：
  - 12 户索引 `0..11` 被洗牌成一条固定的 **Hamilton 链** `game.chainOrder = [a0, a1, ..., a11]`。
  - **第 0～10 把钥匙**（共 11 把 `key-apt-*`）依次开 `a0..a10`：第 `0` 把放在院子三箱之一；第 `j` 把（`j>=1`）放在前一户 `a_{j-1}` 的普通地面非密室房间容器（`apt.chainSlots`）。
  - **第 11 把（第 12 把总钥匙，`key-gate`，院子大门钥匙）** 放在链上最后一户 `chainOrder[10]` 的普通房间容器里（`DOOR_CHAIN_COUNT = 11`），不在链外第 12 户上，也不在密室/活门/杂物堆里。
  - 链外第 12 户 `a11`（`game.freeApartmentIndex`）**初始未上锁**，玩家随时可进，属于额外探索空间而非通关门槛；**拿齐 12 户门钥匙不再直接触发通关**，通关只看终局从院子大门逃出（§2.6 模块四）。
  - **实体偷钥匙也不破坏可达性**（`src/keyRelocation.js`）：只偷尚未被玩家持有的房内链式钥匙，候选落点通过 `isCandidateReachable` 过滤（排除锁着的户门内和未打开过的房间），优先选已开房、不存在的房间（开启时）或楼梯间；偷动时**保留原 item 对象**只改坐标与容器关联，并更新黄色便签说明、`Tab` 线索本、`#stolenBanner` 横幅与音效提示。
- **提示机制**：
  - 藏有链式钥匙的家具门板上贴一张**亮黄色便签**（非自发光材质，手电/声控灯下显眼）；
  - 每户玄关信报袋放一张纸条，写出该户所藏钥匙的目标房号 + 房间名 + 家具名 + 具体隔层，以及拿到钥匙后去哪里开门。

### 2.4 资源、时间与恐惧（基础电量/全黑规则，含第 4 轮拍板口径）

- **电量与电池**：
  - 初始电量 `batterySeconds = 900` 秒（**15 分钟**），只在手电开启时扣减（HUD 显示 `MM:SS` 剩余时间与彩色进度条，低电量变橙/变红）。
  - 容器内藏有电池，拾取后 `spareBatteries += 1`；按 `R` 调用 `game.loadBatteryNow()` 消耗一节，**增加 `360` 秒（+6 分钟，`game.batterySecondsPerCell = 360`）**并自动打开手电（用户拍板：初始 15 分钟、每节换电 +6 分钟）。
  - 手电电量耗尽自动熄灭；若还有备用电池，按既有自动换电计时恢复照明。
- **完全黑暗状态机（三条件缺一不可）**：
  - 进入条件：`!player.flashOn && game.batterySeconds <= 0 && game.spareBatteries === 0 && game.reloadTimer <= 0` 持续 `0.6s`（防抖），另有 `1.5s` 最小锁存防闪退。**只按 `F` 关手电但还有电（或还有备用电池）时绝不进入全黑，此时按 `Q` 拍手照常亮声控灯。**
  - 锁存与维持：进入 `game.fullDark = true` 后强制压灭所有声控灯（拍手只有声音没有光），视觉只剩极低微光 `AmbientLight(0.65)`、闪电与灵异现象自身的显影机制。
  - 退出条件：锁存满后，玩家装电打开手电（`reason: 'flashlight_on'`）或身上重新有了备用电池（`reason: 'battery_found'`）即退出全黑，全黑灵异事件与传送门同步清理（见 §2.6 模块一）。
  - 30 分钟寿命归零后（`playTime >= 1800`），声控灯亮度衰减到 0，拍手彻底拍不亮。

### 2.5 前几轮成果不回退核查

| 前几轮指标 | 当前状态与实测情况 |
| --- | --- |
| 视觉墙体 = 碰撞墙体（无假墙/无幽灵碰撞） | 内墙统一走 `buildWall`（每个门洞前后区间切分后才建墙），墙体同时生成可见网格与 `W.addCollider`；家具动态碰撞走 `dynAabbs` / `dynCapsules` 跟随实时位置，不留原位幽灵盒。“不存在的房间”传送门**贴在楼内真实墙面外侧（不切原墙网格与碰撞），通过门洞交互传送进出异空间**，找到电池退出全黑后从原墙面拆除消失；玩家或钥匙仍在异空间内时暂缓拆除、出来后即拆，不会留黑块或把玩家/钥匙/探测仪困在异空间（`tests/portalSmoke.mjs` 实测通过）。 |
| 无巨大纯黑块 / NaN 画面 | 保留退化三角形与零法线清洗（`sanitizeGeometry`）以及 Bloom 前 NaN 屏障。第 4 轮契约与传送门冒烟测试在软件渲染下无 `pageErrors`；音频 3D 定位新增 `_setPos` 非有限坐标保护，杜绝非法坐标抛错中断生成逻辑。 |
| 光源白名单（声控灯 / 手电 / 雷电 + 用户特许微光） | 逻辑灯池 `ctx.lamps` 全部为 `kind === 'sound'`，终局红光与闪烁**只复用这些灯池对象**（实测红光开启前后 PointLight=10、SpotLight=3、AmbientLight=1 数量完全不变）。场景实测 Three.js 灯数：PointLight 10（全部在声控灯池）、SpotLight 3（2 盏声控灯池聚光 + 1 玩家手电）、DirectionalLight 1（雷电）、AmbientLight 1（`0x8fa8cc`、强度 `0.65` 的用户特许微光，不进 `ctx.lamps`）。无自发光灯泡/屏幕/招牌。 |

### 2.6 第 4 轮新增四大恐怖玩法模块（全部实现）

#### 模块一：全黑灵异事件六类（`src/anomaly.js`、`src/backrooms.js`、图像在 `src/generated/imageAssets.js`）

- **只在完全黑暗（`game.fullDark`）激活**；找到电池装电或拿到备用电池退出全黑时 `cleanupAll()` 清掉全部活动记录与异变网格，传送门标记 `pendingRemoval` 并拆除：门体贴面、交互盒、门列表与装饰网格全部移除，原墙面网格与碰撞本身未被切改（传送门贴在原墙外侧，靠门洞交互传送进出异空间），因此拆除后完全恢复原墙面。若玩家或未拾取钥匙还在异空间内，`removePortal` 的安全守卫会暂缓拆除（`pendingRemoval` 保留），等玩家安全出来后才拆门，**绝不会把人或钥匙困死在异空间**。退出全黑并记录上次组合签名，**下一次进入全黑的组合不重复**（`comboSignature !== lastCombo` 已断言）。
- 六类与权重：图像类（静态跳杀图 `jumpscare`、光影双画面 `dualImage`、挂画凝视 `gaze`）为高概率主力；空间/实体类（后室实体 `backroomsEntity`、不存在的房间/楼层 `impossibleRoom`、去过房间的异变 `roomMutation`）为低概率。`sampleWeights(600)` 实测视觉/空间权重比 > 2 且单次会话内 0 重复。
- 各类表现与触发细节：
  - **静态跳杀图**：手电锥内 < 9m 直视或雷电照亮时才 `revealed` 显形（手电 0.48 秒，闪电 0.26 秒），随后消散；
  - **光影双画面**：同一画框两幅内联纹理，暗处满 0.7 秒且视线偏离超过 64 度时切到 `horror` 恐怖皮，重新开灯后仍保持 2.6～4s（`horrorHoldTimer`）再恢复，玩家能亲眼看到“灯亮后它变了”；
  - **挂画凝视**：CMA 真实古典肖像画，画内眼球层 `offsetX` 随玩家站在画左/右侧向对应方向偏移；
  - **后室实体**：3D 女鬼立像，靠近玩家（< 4.2m）或被手电持续直射（> 1.6s）会主动消失；
  - **不存在的房间/楼层**：**直接出现在楼内熟悉墙面上（传送门式开口）**，而不是天台或楼外独立门；门内是异空间房间，退出全黑后从原墙面消失、恢复墙面外观与碰撞；已做防困死处理（位置查询失败自动收回/不卡墙）。传送门内的密室藏有**探测仪**（见模块三）；
  - **去过房间的异变**：在玩家已经访问过的房间内生成中式灵堂异变（奠字、遗像、挽联、白烛、满地纸钱），不是随机找没进过的房。
- **墙面挂载修复（重要历史 bug）**：`W.groundAt` 取 `<= feetY+stepH` 最高地板且**无下界**。原先 `anomaly.js` 传了 `c.minY+1.6, 1.5`（上限 `c.minY+3.1`），抓到上方 `c.minY+3.0` 楼板后被高度检查拒绝，导致全楼有效墙面只剩 52 个并跨层乱刷。现已改为 `groundAt(fx, fz, 0.16, c.minY+0.2, 0.3)`，并在 `pickMount` 初始池与放宽池都强制**同层（`|floorY - p.y| <= 1.5`）+ 优先 LOS + 避开未解锁户门**（锁户动态实时查 `entryDoors3[aptIndex].locked`）。修复后挂载目录 **1923 个**（原 52 个），只开 101 户时在 101 内与楼梯间均可稳定同层刷出。
- **素材统一画风与分辨率**：18 项图像资产（9 幅 Cleveland Museum of Art 公版油画 + 4 幅后室风格化/灵异处理图像 + 5 项原创纹理/改造）统一裁切缩放与做旧调色，全部 base64 内联。每项的标题、作者、馆藏编号/链接、许可都写入 `IMAGE_CREDITS`、根目录 `ASSETS.md` 和游戏内 `Tab` 线索本的“素材来源与许可清单”折叠面板（点击展开可见全部 49 项，无 undefined）。

#### 模块二：拍手概率微动静（`src/whispers.js`、音频在 `src/generated/audioClips.js` 与 `src/audio.js`）

- **真实现成录音、非合成**：31 项音频全部来自 **Freesound 的 CC0 录音**（脚步声、口哨、喘息、男女笑声、耳语、木门吱呀/摔门、金属敲击等），内联 base64 解码播放，来源与作者逐项标注在 `AUDIO_CREDITS`、`ASSETS.md` 和 `Tab` 面板。原第 3 轮程序合成音效不再作为微动静素材。
- **统一空间感与混响**：3D 声源使用 WebAudio `PannerNode`（HRTF 方位模型）+ 统一 `ConvolverNode` 混响发送（`reverbSend`），远处与近处、背后与侧面的响度/直达混响比不同。音频定位入口 `AudioEngine._setPos` 对 `NaN/Infinity` 做了非有限值保护。
- **四类轻量微动静 + 极稀有重击**：
  - 方位脚步（移动声源由远及近或渐行渐远，6.2～8.4s）；
  - 口哨 / 喘息 / 笑声（明确区分 `far / near / behind_near / above` 等方位标签，代码记录 `dirTag` 与 `relAngleDeg` 一致）；
  - 厨房门自开/自关（只挑未上锁的厨房门，播放门轴/门碰声并小幅驱动角度，**绝不修改户门 `locked` 状态**）；
  - 物件痕迹（空罐滚动/金属碰响等声源 + 对应小物件位移痕迹）。
- **频次克制**：拍手触发基础概率 `0.36`（探测仪发声 `0.85`），触发事件后冷却 `3.4～6.2s`，未触发也有 `0.9s` 防连拍防抖。重击大场面（`bigEvent`：女笑+闷响+低语组合）每局最多 **1 次**（`bigEventMaxPerRun: 1`），不滥用跳吓音效。

#### 模块三：定时搜寻、躲藏柜、偷钥匙、6 分钟换电与盖革探测仪（`entity.js` / `entityNav.js` / `entityModel.js` / `hideCabinets.js` / `keyRelocation.js` / `detector.js`）

- **全黑定时搜寻**：进入全黑后实体按冷却计时来楼里搜寻（首次约 9～14s 到场，之后每轮间隔 34～48s 全黑时间）；优先顺着最近的拍手/探测仪声源排查（`entityNav` A* 寻路 + 门扇交互），有持续全黑时间预算，安全期内或玩家离开全黑后按规则撤离。3D 实体模型为建模骨骼式女鬼立像（`entityModel.js`），非贴图假人。
- **躲藏柜（户内房间 100% 覆盖 + 后室藏柜）**：每个户内房间都有 1 个可开关门、可进入的躲藏柜（种子 `20261225` 实测 `75 / 75` 房间有柜；`connectAudit` 各被测种子均为 `N / N` 且 `missingHideCab: []`，另有 13 个后室藏柜）。对准柜子按 `E` 进入，柜内视角在柜内、门缝可见外面；按住 `C`（或 `T`）**憋气**（约 14s 憋气槽上限，憋尽会喘气并暴露），实体靠近时不憋气会有呼吸声被听见的危险。
  - 在柜内累计躲满 **60 秒**（`hiddenSeconds >= 60`）：`rewarded = true`，实体执行 `giveUp('hide_60s')` 放弃本次搜寻，并给予 **5 分钟（300s）安全期**（`safeUntil = playTime + 300`，安全期内不主动搜寻）。实测 3 个不同柜子躲满 60s 玩家位置零漂移、出柜落点可站立。
  - 按 `E`（或 `Esc`）出柜；进入终局追逐后按提示禁止躲柜拖延（提示直接跑去院门）。
- **实体偷未找到的钥匙**：见 §2.3。偷钥匙后玩家能通过 `#stolenBanner` 黄色提示条、提示音和 `Tab` 线索本知道“哪把钥匙被拿到了哪里”（如“已被它拿走 · 放在已开房 XXX / 不存在的房间 / 楼梯间”），且位置保证可达。
- **电池续航**：初始手电 15 分钟（900s），换一节备用电池 `+6` 分钟（360s）。
- **盖革探测仪**（`detector.js`）：
  - 藏在“不存在的房间”异空间内的**密室**中（实测在密室 `_worldBounds` 内，12 把主链钥匙均不会刷在后室/异空间导致拿不到）；
  - 拿到后按 `G` 开关。只探测**可达且所在户门未锁、未打开房间限制满足**的未持有钥匙（`recomputeTargets` 排除 `taken`、已持有、锁门内钥匙与寻路不可达钥匙）；
  - **盖革点击间隔随最近可探测钥匙距离增大而单调变大**（越近响得越快：1.5m 约 0.097s，18m 约 1.35s，无目标约 1.9s，已断言）；
  - 开启时会发出较大的盖革连响（`emitLoudBurst`），按 `0.85` 概率触发周围微动静/惊动（`whisperTriggersFromDetector` 实测增加）；
  - **不拿探测仪也能正常走钥匙链通关**（契约测试不拿探测仪完成了院门钥匙→终局→开门→通关全链路）。

#### 模块四：院门钥匙终局与追逐通关（`src/finale.js`）

- 拿到 `key-gate` 时（`game.collectLoot` 内分发）自动调用 `finale.start()`：
  1. 全屋逻辑声控灯池进入红光模式（`ctx.atmosphere.setFinaleRed(true)`，复用原灯对象，不新增灯，不改 `kind`），屏幕横幅提示“全院冒红光！它就在上一层 —— 10 秒后开始追逐”；
  2. 实体生成在玩家当前楼层的**上一层**（`entityFloorY` / `upperFloorSpawnPos`）；
  3. **10 秒倒计时**（`countdown` 从 10 递减，实测前 4.5s 未追、9.5～11.0s 之间 `chaseStarted = true`）后进入 `finaleChase`；
  4. **追逐速度上限 4.6 m/s**，玩家奔跑速度与其同速（实测 `speed <= 4.65` 且 cap 为 4.6），实体走寻路与门洞追击，**不穿墙、不生成黑块、不额外加光源、不卡死钥匙链**。玩家可靠拐弯、关门拉开距离。
- **通关判定**：必须用院门钥匙在院门按 `E` 开锁（真实 E 射线交互，`gateDoors` 角度张开或 `gateOpened`），玩家物理位置越过大门线（`z > 26.25`、`|x| < 2.25`、`y < 1.2`）时触发 `escape()` → `game.triggerEscape()`（`won = true`，显示 `#winOverlay` 通关结算面板）。

---

## 3. 自动化实测结果与留给用户实机验收的范围

### 3.1 验收方式约定（用户拍板）

用户明确：**不用长时间机器人跑完整通关**（太费时间），只做轻量冒烟、截图、多种子静态与短规则检查；**完整手动通关流程、耳机下音效方位与恐怖手感由用户本人实机验收**。此前仓库里的 `chainBot.mjs` / `chainClean.mjs` 长通关机器人不再作为本轮验收手段，也不建议后续接手者优先重跑它们。

### 3.2 最新构建已实测通过的轻量测试

测试目标统一通过 `tests/urlHelper.mjs` 指向**工作区根目录刚打包出来的 `../雷雨夜老楼.html`**（`gameUrl(seed, extra)` 自动拼 `?test=1&seed=...`），不再使用旧版写死的外部 `d:\临时下载\雷雨夜老楼.html` 路径。

- **第 4 轮跨模块契约审计 `tests/round4ContractAudit.mjs`**（45 项断言 + 负向自检器）：
  - 在种子 `20261225` 和 `777777` 上均 **45/45 全部通过（`RESULT: ALL PASSED`，`pageErrors = []`）**；
  - 覆盖：首屏 DOM 版式、49 项图像/音频 credits 完整（CMA 标题非空、音频全 CC0）、灯池白名单基线（point 10 / spot 3 / amb 1@0.65）、电池 900/+360 与全黑三条件/1805s 拍不亮、挂载数 >300、六类 `force` 全非 null、只开 101 时三类各 8 次全同层、权重抽样无重复且图像为主、凝视偏移方向、双画面暗换亮持、拿电池退出全黑清空传送门且下次组合不重复、11+1 钥匙链与链外第 12 户未锁、拍手冷却与概率区间、方位标签与 CC0 音频键、厨房门不动户门锁、bigEvent 触发、3 个不同藏柜憋气掉 breath/61s 零漂移/5 分钟安全期/实体放弃/出柜可站、偷 4 把钥匙同对象与可达与横幅提示与锁门候选负向拒绝、探测仪位置与单调间隔与锁门排除与发声惊动、主链钥匙不进异空间、终局真实 `collectLoot(key-gate)`→红光且灯池数量不变→上一层实体→10s 倒计时→4.6 m/s 限速→真实 `R.interact()` E 射线开院门→物理跑出大门线触发 `escaped && won` 和 `#winOverlay`。
- **传送门专项冒烟 `tests/portalSmoke.mjs`**：楼内墙面出现/进入/防困死/退出全黑后原墙恢复与碰撞恢复全通过（`ALL PASSED`），配套截图 `portal_*.png` / `smoke_*.png` 画面干净无黑块。
- **轻量规则与截图 `tests/quickCheck.mjs`**：电池参数（900 / 360）、房间统计（总 5～7 个、非密室 4～7 个、最小面积 14.6 m²、重叠 0）、75/75 藏柜覆盖、关手电有电拍手亮灯（不进全黑）、30 分钟拍不亮、Ambient 0.65，以及微光对比、3D 实体、祭坛、凝视截图全部生成，`PAGE ERRORS: []`。
- **5 种子连通审计 `tests/connectAudit.mjs`**：5 个种子所有普通地面房间 A* 可达、复式阁楼夹层可达、跨户重叠 `0`、页面报错 `0`。
- **视觉截图目检**（`D:\临时下载\.screenshots\`）：首屏、跳杀显形、双画面正常/恐怖两态、凝视、后室 3D 实体、灵堂祭坛、Tab 49 项素材清单展开、终局红光横幅共 9 张均已人工看图确认内容与版式正常。

### 3.3 明确未覆盖 / 留给用户本人实机验收的项目

1. **完整手动从开局翻到院门钥匙并跑出大门的整局体验**（节奏、路线、被实体追赶时的紧张感与可逃脱手感）——只做了终局段与规则的自动化实测，未用机器人整局代跑。
2. **耳机下 HRTF 方位感与真实录音恐怖氛围**（脚步远近、背后口哨/笑声、混响大小、盖革频率手感）——自动化只验证了声源坐标、方位标签、素材 CC0 与触发概率，听感需人耳确认。
3. **长时段（30 分钟以上）老化后压力平衡**——只验证了 1800s 后拍手灯灭与全黑切换逻辑，未实测长时段存活体验。

---

## 4. 源码结构与模块职责（`src/`）

入口是 `src/main.js`（Three.js 场景、渲染器、Bloom 后处理、主循环、键盘鼠标、射线交互 `doInteract`、调试接口 `window.__rain`）。

| 文件 | 职责与关键内容 |
| --- | --- |
| `main.js` | 应用装配与主循环。`ctx.round3 = true` 开启扩容分支；从 URL `?seed=` 读取随机种子；注册 `Q/F/E/R/C(T)/G/Tab/H` 按键；装配第 4 轮各子系统（灵异 `anomaly`、微动静 `whispers`、藏柜 `hideMgr`、实体 `entity3`、偷钥匙 `keyRelocation3`、探测仪 `detector3`、后室 `backrooms3`、终局 `finale3`）；暴露 `window.__rain`（含各子系统引用与 `simulate`/`gameStep`/`interact`/`clap` 等测试接口）、`window.__rainHooks`、`window.__game`。 |
| `constants3.js` | 第三轮扩容的坐标常量、户型参数与随机数工具 `makeRng(seed)`（带 `range/int/pick/chance/shuffle`）。包含 `FOYER`、`BAY`、阳台参数、`aptIndexFor(k, side)`、`aptInfo(index)`、`planToWorldX(side, u)`。 |
| `apartments3.js` | **扩容核心**。`generateApartmentData` 纯数据生成每户 3～7 个大房间的房间划分、门图 BFS、房型标签；`emitApartment` 建内外墙/门洞/户门（11 户初始锁、1 户链外未锁）、复式内楼梯与阁楼板、楼梯声控灯、家具与交互槽位、密室开口与机关、禁放区 `roomKeep` 与前缘避让区 `approachKeeps`，并输出 `apt.chainSlots` / `apt.bonusSlots`。末尾有连通网格 `computeRoomWalkGrid`（按真实碰撞与地面高度做连通分量标号）。 |
| `interact3.js` | **翻找与容器引擎**。`GeoPack` 把单个活动部件合并成一个顶点着色网格减少 draw call；抽屉、柜/冰箱/衣柜、床垫/沙发、挪动杂物、地板活门、滑动夹墙与衣柜暗门、带盖盒、`spawnLoot`（钥匙/电池/纸条/老物件）、黄色便签 `attachStickyNote`、`mgr.update(dt)` 驱动动画与动态碰撞。 |
| `gameplay.js` | **玩法状态机与 UI**。院子三处起点容器、`DOOR_CHAIN_COUNT = 11` + 第 12 把 `key-gate` 的链分配、链外第 12 户未锁、线索纸条写入信报袋、电量与换电（`loadBatteryNow` +360s）、30 分钟衰减、三条件完全黑暗状态机、拿 `key-gate` 触发终局、偷钥匙提示同步、HUD 更新、`Tab` 线索本（含 49 项素材清单折叠面板）与通关结算 `triggerVictory`（别名 `triggerEscape`）。 |
| `anomaly.js` | **模块一核心**：六类全黑灵异事件调度、权重与上次组合去重、`force` 调试接口；墙面挂载目录 `buildMountCatalog`（1923 个同层可用墙面点）、`pickMount` 同层/LOS 选点、跳杀显形/双画面切换/凝视眼球偏移/后室实体生成与自动消失/异变灵堂；退出全黑统一 `cleanupAll()`。 |
| `backrooms.js` | 异空间（“不存在的房间”）几何与**楼内墙面传送门**生成/回收，门碰撞与玩家防困死保护；异空间内的探测仪密室。 |
| `whispers.js` | **模块二核心**：拍手概率微动静（脚步、口哨/喘息/笑声、厨房门自开关、物件痕迹）、方位标签、冷却与防抖、探测仪惊动、每局最多 1 次的大重击 `bigEvent`。 |
| `entity.js` / `entityNav.js` / `entityModel.js` | **实体搜寻与追逐**：全黑定时搜寻状态机、声源兴趣点排查、寻路与门交互、躲藏柜 60s 放弃与安全期、终局上一层生成与 4.6 m/s 限速追逐；3D 女鬼立像建模与动画。 |
| `hideCabinets.js` | **躲藏柜**：每个户内房间（及后室部分房间）放置可开合/可进入的藏衣柜，柜内视角、按住 `C/T` 憋气与喘息暴露、60s 奖励与 300s 安全期状态、柜内 HUD。 |
| `keyRelocation.js` | **偷钥匙重定位**：实体偷取未找到的房间钥匙并迁移到已开房/不存在的房间/楼梯间，`isCandidateReachable` 可达性过滤，保留同一 item 对象，同步便签、线索本与 `#stolenBanner` 提示。 |
| `detector.js` | **盖革探测仪**：异空间密室放置与拾取，`G` 开关，可探测钥匙过滤（排除锁门内/不可达/已拿），点击间隔随距离单调变化，发声惊动。 |
| `finale.js` | **终局追逐与通关**：红光模式（复用灯池）、上一层实体生成、10s 倒计时、等速追逐、院门 `key-gate` 解锁开门与越线逃生判定。 |
| `generated/imageAssets.js` | 18 项 base64 内联图像与 `IMAGE_CREDITS`（CMA 公版油画、后室/灵异处理图、原创纹理，含 `source/author/license/pageUrl/role/w/h` 等）。由 `scripts/prepare_assets.py` 生成。 |
| `generated/audioClips.js` | 31 项 base64 内联 CC0 真实录音（Freesound）与 `AUDIO_CREDITS`（`title/author/license/source_page_url/trim` 等）。 |
| `atmosphere.js` | 声控灯工厂（`createLampFactory`，`ctx.triggerClapLamps` 只认拍手）、灯光池分配 `_updateLamps`、终局红光模式 `setFinaleRed`、雷雨闪电、雨水与积水涟漪着色器、雾效与老化衰减挂钩。 |
| `player.js` | 第一人称控制器（胶囊推离静态 `W.colGrid` 与动态 `ctx.dynAabbs`/`dynCapsules`、台阶跨越 `stepH 0.42`、门扇自动推开仅限未上锁门、手电 `SpotLight` 与开关/换电逻辑、奔跑速度配置）。 |
| `doors.js` | 门扇对象 `createDoor`、门位置放置 `placeDoorOnWall`、门扇转动 `updateDoors`、门扇线段胶囊碰撞 `resolveDoorCollisions`、`interactDoor`（`locked` 时先调 `ctx.tryUnlockDoor`，成功才打开并设 `everOpened = true`）。 |
| `builder.js` | `Batcher`（静态几何合批以控制 draw call）、`SpatialWorld`（`colGrid` 空间哈希碰撞、`flrGrid` 地面高度 `groundAt`（注意：`<= feetY+stepH` 取最高板、无下界），地板带 `enabled` 字段供活门切换支撑，`addCollider` 即时写入哈希）、`buildWall` 带碰撞墙板、几何清洗 `sanitizeGeometry`。 |
| `world.js` | 建筑外壳与楼梯核心、天台核心。`ctx.round3 === true` 时跳过旧的 `buildApartment` 单户分支（旧分支保留用于回退对比），只保留楼梯核心与天台连接；负责屋顶楼板、女儿墙、落水管。 |
| `exterior.js` | 庭院地面与围墙、铁门雨棚、街道与积水、电线杆/空调外机/自行车等外部陈设（位置已适配扩容后楼体）。 |
| `openings.js` / `props.js` | 窗户组件（含防盗网）与通用道具/杂物小件工厂。`props.js` 的 `Placer` 被 `interact3.js` 用来把静态箱体框架合批进 `Batcher`（注意：`Placer` 生成的是静态几何，不可动的部分才用它）。 |
| `textures.js` | 程序化 `CanvasTexture` 与共享材质库 `M`（墙面斑驳、水渍、墙纸、护墙裙、木纹、花布、砖墙、铁皮等，均为非自发光材质）。 |
| `audio.js` | WebAudio 音频引擎：内联录音 `playClip`（HRTF `PannerNode` + `ConvolverNode` 统一混响发送）、雷雨/脚步/拍手/雷暴等音效，以及程序化兜底音效。`_setPos` 对非有限 `NaN/Infinity` 坐标做了跳过保护，防止 `AudioParam` 抛错中断刷怪逻辑。 |
| `template.html` | 单文件 HTML 模板（含全部 CSS 与 HUD DOM、开始遮罩与操作说明卡、纸条/线索本/通关弹窗、`#stolenBanner` 等、`/*__BUNDLE__*/` 脚本占位符）。 |
| `apartments.js` / `households.js` / `details.js` | 第一、二轮的旧户型内部生成与道具细节模块。**在第三轮 `ctx.round3 = true` 时不被主楼调用**，但 `world.js` 静态 `import` 了 `apartments.js`（`apartments.js` 又依赖 `households.js` / `details.js`），所以打包时必须保留在 `src/` 中，不要误删。 |

---

## 5. 核心架构约定与容易踩的坑（改代码前请看完）

### 5.1 坐标体系（`u` 平面坐标）

第三轮扩建平面使用 `(u, z)` 坐标系而不是直接写世界 `X`：

- 世界 `X = planToWorldX(side, u) = side * (2.2 + u)`，其中 `side = -1` 表示西户（`X` 为负），`side = +1` 表示东户（`X` 为正）。
- 因此反算 `u = |X| - 2.2`（不是 `X / side - 2.2` 写错成其他常数，统一用 `Math.abs(x) - 2.2`）。
- 楼层高度：第 `k` 层（`k = 0..5`）地面 `y0 = k * 3`。户型号与索引换算用 `aptIndexFor(k, side)` 与 `aptInfo(index)`。
- `Z` 就是世界 `Z`（不镜像），室内净范围 `u ∈ [0.08, 24.65]`、`z ∈ [-10.35, 5.85]`。
- 复式竖井在 `u` 约 `13.5～19.5` 一带（`BAY = { u0: 13.5, u1: 19.5, z0: -5.2, z1: 2.4 }`），内楼梯在西侧 `P.u0 + 0.22` 起（爬升方向沿 `-z`），具体以 `apt.loftStair` 里的 `bottomX/bottomZ/topX/topZ/floorY/mezzY` 为准。

### 5.2 为什么改了家具就动 `computeRoomWalkGrid` 要格外小心

我们刚修过三个连环 bug，血泪教训写在这里避免重踩：

1. **连通分量标号不能给每个门锚点分配不同颜色编号再查 1 号**。正确做法是对所有可通行格做一次标准的连通分量标号（同一连通区域共享一个编号），取**面积最大的连通块**为 `mainLabel`，然后检查所有门锚点最近的自由格都属于 `mainLabel`。
2. **`roomDoorAnchors` 这张 `Map` 是在 `L.rooms` 里还没有 `loftMezzRoom` 时初始化的**。后来加阁楼卧室时必须用 `roomDoorAnchors.set(loftMezzRoom.id, [...])` **直接 `set`**，不能写 `if (map.has(...)) map.get(...).push(...)`（判断为 `false` 会静默跳过，导致阁楼门锚点为空数组，连通检查形同虚设）。
3. **放置时检查的通行条件必须和最终 A* / 物理条件一致**：要同时考虑 `W.colGrid`（含墙、静态家具底座碰撞盒）、`ctx.dynAabbs`（杂物堆等动态盒）、门扇当前位置的线段胶囊、以及 `W.groundAt` 的地面高度（楼梯踏步比 `floorY` 高，不能算作平地通行格）。如果放置时只拿矩形列表近似，实际跑起来就会出现“放置时说通、人走不通”。

### 5.3 可交互物品的射线命中

- 所有透明点击盒必须放进 `ctx.interactables` 才会被 `doInteract()` 打到。`interact3.js` 里的 `makeHitBox(...)` 会自动 push 进去；如果你手写新交互件没走 `makeHitBox`，务必手动 `ctx.interactables.push(mesh)`。
- 点击盒材质统一用 `new THREE.MeshBasicMaterial({ visible: false })`（不可见但仍可被射线检测，也绝不自发光）。
- 关着的抽屉里，内部物品的 `group.visible = false` 且 `hitMesh.userData.active = false`，射线打不到；只有拉开超过 `frac > 0.42` 才会 `isRevealed()` 为真。
- `isBlockedLOS` 会检查视线上是否有墙碰撞盒或上锁门，防止玩家隔着墙/防盗门直接摸走里面的东西。

### 5.4 碰撞的双轨制

- **静态碰撞**：墙体、柜体底座、床板底座等通过 `W.addCollider(...)` 直接写入空间哈希 `colGrid`，一旦放好不变。
- **动态碰撞**（`ctx.dynAabbs` 和 `ctx.dynCapsules`）：抽屉拉出的盒子、滑开的暗墙、推走的衣柜和杂物用 `dynAabbs`；开合的柜门/冰箱门扇、掀起的床垫、掀开的活门立盖用线段胶囊 `dynCapsules`。`player.js` `stepWalk` 每帧直接读它们的最新几何推离，不修改空间哈希（所以没有旧位置残留）。
- **可踩支撑面**：`W.addFloor(...)` 返回的对象有 `enabled` 字段。地板活门关闭时 `lidFloor.enabled = true` 让玩家站在盖板上，打开后 `lidFloor.enabled = false` 并把 `trayFloor.enabled = true`（托盘升起与地板齐平）。

### 5.5 单文件打包原理

`build.mjs` 用 esbuild 把 `src/main.js`（连同 `three` 及其 `addons/postprocessing/*`）打包成一个 **IIFE** 的 JS 字符串，再把字符串里的 `</script` 替换为 `<\/script`（防止提前闭合 HTML 的 `<script>` 标签），最后替换 `src/template.html` 中的 `/*__BUNDLE__*/` 占位符写出 HTML。

---

## 6. 开发与构建指南

### 6.1 从零安装依赖并构建

```bash
# 在项目根目录（包含 package.json 的目录）执行
npm ci        # 或 npm install（需要能访问 npm registry；锁文件锁定 three@0.170.x / esbuild@0.28.x）
node build.mjs
# 或者直接：npm run build
```

执行后会在**当前项目根目录**生成新的 `雷雨夜老楼.html`（同时也会生成中间文件 `bundle.js`）。`build.mjs` 使用的是 `esbuild` 的官方 JS API（`buildSync`），跨 Windows / macOS / Linux 通用（`npm install` 会自动安装对应平台的 esbuild 二进制），不像旧版脚本写死了 `win32-x64\esbuild.exe` 路径。

每次修改 `src/` 下的代码或素材后都必须重新执行 `node build.mjs`（或 `npm run build`），否则根目录的 `雷雨夜老楼.html` 还是旧包（本项目经常遇到“改了 src 忘了 build，测试还在跑旧 HTML”的问题）。

### 6.2 调整随机种子复现同一栋楼

游戏 URL 支持查询参数：

- `?seed=777777`：固定随机种子，可以 100% 复现户型切分、家具摆放、密室位置、钥匙链顺序和院子藏钥匙箱。
- 不带 `seed`：每次开局随机生成新种子（在 `main.js` 里 `(Math.random() * 1e9) >>> 0`）。
- `&test=1`：自动化测试专用参数，禁止因为浏览器 pointer-lock 丢失而自动弹出暂停遮罩，正常玩家游玩不需要加。

### 6.3 浏览器里的调试入口

打开游戏按 `F12` 打开控制台：

- `window.__rain`：包含 `scene`、`camera`、`renderer`、`player`、`game`、`interactMgr`、`apartments3`、`entryDoors3`、`secrets3`、`ctx`、`physicsStep(dt)`、`interact()` 等核心引用。
- `window.__game`：当前玩法状态（`playTime`、`batterySeconds`、`spareBatteries`、`keysHeld`、`usedKeys`、`unlockedRooms`、`fullDark`、`soundLampBrightness`、`chainOrder`、`notesLog` 等）。
- 固定种子复现示例：`雷雨夜老楼.html?seed=20261225`。

---

## 7. 灵异事件与“惊动”钩子说明（第 4 轮已接入实现）

所有钩子注册表挂在 `ctx.hooks` 上，浏览器全局可通过 **`window.__rainHooks`**（或 `window.__game.hooks`）直接访问。它是一个 `{ 名称: 回调数组 }` 的结构，用 `.push(fn)` 即可挂载多个监听器；回调内部抛错会被 `ctx.fireHook` 捕获并打印 `console.error`，不会卡死主循环。

| 钩子名 / 事件名 | 触发时机与参数 |
| --- | --- |
| `clap` 回调 / `rain-clap` 事件 | 每次玩家按 `Q` 成功拍手时触发（即使 30 分钟后声控灯已全灭或处于完全黑暗中也会触发，因为声音照出）。回调参数 `(pos, strength, litCount)`：`pos = { x, y, z }` 玩家位置，`strength` 拍手强度（`game.clap` 传入约 `1.35`），`litCount` 本次被点亮的声控灯数量（全黑/灯寿尽时为 `0`）。 |
| `noise` | `ctx.onSoundAt(pos, strength)` 被外部调用时触发（回调参数 `(pos, strength)`）。注意：**脚步声已经不再触发亮灯，也没有接入 `onSoundAt`**；拍手请直接监听 `clap`，不要用 `noise` 等拍手。 |
| `fullDarkEnter` / `rain-fulldark`（`detail.phase === 'enter'`） | 首次确认进入完全黑暗状态时触发一次。回调参数 `(info)`：`info = { playTime, pos, enterCount }`。适合做“黑暗中第一次异响/低语/远处脚步声”的入场事件。 |
| `fullDarkTick` | 完全黑暗锁存期间**每帧**调用。回调参数 `(dt, holdTime, pos)`：`dt` 本帧秒数，`holdTime` 已累计的全黑持续时间（秒），`pos` 当前玩家位置。**下轮“完全黑暗期间随机刷灵异事件”最适合挂在这里，用定时器倒计时触发即可。** |
| `fullDarkExit` / `rain-fulldark`（`detail.phase === 'exit'`） | 退出完全黑暗时触发一次。回调参数 `(info)`：`info = { reason, playTime, pos }`，`reason` 为 `'battery_found'`（找到电池退出）或 `'flashlight_on'`（装电开手电退出）。适合做怪物/灵异现象退散的收尾逻辑。 |
| `unlockRoom` | 用钥匙打开一扇户门时触发 `(aptIndex, num)`（如 `num = '602'`）。 |
| `pickupKey` | 拾取钥匙时触发 `(keyId, roomTarget)`（如 `'key-apt-11'`, `'602'`）。 |
| `win` / `rain-win` 事件 | 通关时触发 `(stats)`（`stats` 含用时、拍手数、剩余电量、拾电池数、线索数、密室发现数等统计）。 |

**第 4 轮已接入的回调关系**（以下均已实现，不再需要按上面的占位骨架新写一套）：

- `clap`：由 `src/whispers.js`（概率微动静 `disturb(pos, 'clap')`）与实体声源感知消费——拍手可能亮声控灯（非全黑、灯寿未尽时），也可能引来脚步声/口哨/笑声或实体排查。
- `fullDarkEnter` / `fullDarkTick` / `fullDarkExit`：由 `src/anomaly.js`（六类全黑事件调度与清理）和 `src/entity.js`（全黑搜寻计时）接管。退出全黑（拿到电池或装电开灯）会立即清理所有全黑专属灵异现象并恢复传送门处的原墙面。
- 控制台手动测试单个事件示例：

```js
const R = window.__rain;
// 手动进入全黑并强刷某一类事件（type 取值见 R.anomaly.types 的 6 个值）
R.game.fullDark = true; R.game.batterySeconds = 0; R.game.spareBatteries = 0; R.player.flashOn = false;
const rec = R.anomaly.force('gaze', 0);       // 'jumpscare' | 'dualImage' | 'gaze' | 'backroomsEntity' | 'impossibleRoom' | 'roomMutation'
console.log(R.anomaly.stateInfo(), rec && rec.type);
// 恢复亮灯退出全黑（会触发 anomaly 的清理）：
R.game.spareBatteries = 2; R.game.batterySeconds = 360; R.player.flashOn = true; R.game.fullDark = false; R.anomaly.cleanupAll();
```

---

## 8. 自动化测试说明（`tests/`）

用 `node tests/noirSmoke.mjs` 单页验证菜单、提示开关、素材清单、11 条入户后线索和足印停步与清理。

用 `node tests/surveySmoke.mjs` 在普通模式单页验证 `src/survey.js` 的采样、回看与标注，以及 `src/surveyPlan.js` 的图纸交互和 PNG 导出。脚本用固定观察点检查东西户及阁楼，不走通关流程。

测试依赖 **Node.js** 与 **`playwright-core`**（已在 `package.json` 依赖里）。测试全部调用本机已安装的 **Google Chrome**（通过 CDP 驱动，不下载 Chromium），路径默认写为 `C:\Program Files\Google\Chrome\Application\chrome.exe`（macOS/Linux 接手时改成 `which google-chrome` / `chromium` 的路径即可）。

### 8.1 运行测试的通用注意事项

1. **浏览器参数**：`tests/urlHelper.mjs` 统一导出 `CHROME_PATH`（可用环境变量 `CHROME_PATH` 覆盖）与 `CHROME_ARGS`（含 `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --enable-webgl --no-sandbox`），让无头 Chrome 用软件渲染跑 WebGL。
2. **目标 URL 统一走 `urlHelper`**：新测试请 `import { gameUrl, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs'`，用 `gameUrl(seed)` 加载**项目根目录当前的 `雷雨夜老楼.html`**。部分旧脚本若还写死了外部路径，跑之前先核对它们打开的是不是刚 build 的文件。
3. **加载超时必须放宽**：单文件内联约 4.5MB（含 base64 图像与录音），Three.js 编译大量材质着色器在无头软件渲染下很慢（首次 `__rainReady` 往往需要 **20～60 秒**）。`page.goto` 用 `{ waitUntil: 'commit' }` 并长超时等待 `window.__rainReady === true`，不要用默认的 `domcontentloaded`。
4. **代理与超时（Windows 本机注意）**：若系统设了 HTTP 代理导致 Playwright 连不上本机页面，运行时前加 `NO_PROXY=localhost`；Bash 长测试建议外包 `timeout -k 5s <秒数>` 防挂死。
5. **暂停主循环再单步**：就绪后执行 `window.__loopPaused = true; R.start();`，避免页面自己跑渲染帧与测试脚本手动步进叠加。之后用 `R.physicsStep(dt)`（只跑门与玩家物理）、`R.gameStep(dt)`（只跑 `game.step`）、`R.anomaly.update(dt)`、`R.composer.render(dt)` 做精确单步与截图。
6. **结束后清理残留 Chrome**：跑长测试中断后容易留无头浏览器占 CPU，可在 PowerShell 执行（只杀带 `--headless` 的进程，不影响你自己的正常浏览器）：
   ```powershell
   Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*--headless*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
   ```

### 8.2 各脚本用途与当前状态

| 脚本 | 测什么 | 备注 / 当前已知状态 |
| --- | --- | --- |
| `urlHelper.mjs` | 统一导出 `gameUrl(seed, extra)`、`CHROME_PATH`、`CHROME_ARGS` | 第 4 轮新脚本都引用它，自动指向项目根目录当前的 `雷雨夜老楼.html`。 |
| `round4ContractAudit.mjs` | 第 4 轮四模块 45 项契约断言 + 负向自检（全黑三条件、六类事件与同层挂载、权重、组合不重复、51 项素材来源、灯池白名单、拍手冷却与方位、3 柜躲满 60s 安全期、偷钥匙可达、探测仪规则、终局红光/上一层/10s/4.6 限速/E 射线开院门/跑出通关） | **种子 20261225 与 777777 均 `RESULT: ALL PASSED`（45/45，0 报错）**。可用 `SEED=xxx NO_PROXY=localhost node tests/round4ContractAudit.mjs` 换种子（结果写入 `tests/round4ContractAudit_result.json`）。 |
| `portalSmoke.mjs` | “不存在的房间”楼内墙面传送门出现、进入、碰撞与退出全黑恢复原墙 | 最新构建 `ALL PASSED`，输出截图 `portal_*.png` / `smoke_*.png`。 |
| `quickCheck.mjs` | 电池参数、房间数与面积、重叠数、藏柜房间覆盖、关手电有电拍手亮灯、30 分钟拍不亮、Ambient 微光与 4 张场景截图（含凝视） | 最新构建 `PAGE ERRORS: []`，结果写 `tests/quickCheck_result.json`。 |
| `connectAudit.mjs` | 5 个固定种子的房间 A* 可达、复式夹层可达、跨户重叠、体积比审计 | 5 种子全过（`allFloorRoomsReachable / allMezzOk` 全 `true`，重叠 0，报错 0）。 |
| `offlineCheck.mjs` | 拦截全部网络请求，加载后触发六类灵异事件、模拟步进与清理，断言无任何 `http(s)` 外部请求 | **实测 `OFFLINE CHECK: PASSED`**（`externalRequests: []`、`pageErrors: []`、六类强刷全成功，结果写 `tests/offlineCheck_result.json`）。 |
| `round4VisualShots.mjs` | 生成第 4 轮各模块代表截图（`r4v_00`～`r4v_08` 到 `D:\临时下载\.screenshots\`） | 最新构建完整重跑 `rc=0`、`PAGE ERRORS: []`，9 张截图全部重新生成并目检通过（含侧站凝视偏移与楼道红光机位）。 |
| `portalShots.mjs` | 传送门外观与内部截图工具 | 截图工具脚本。 |
| `rules3.mjs` / `interactTest5.mjs` / `secretsAudit3.mjs` / `check_loftstairs.mjs` / `wall_and_roomwalk.mjs` / `soakR3.mjs` / `furniture_census.mjs` | 第 2～3 轮旧脚本（部分断言按旧口径写，如“12 户初始全锁”“换电 +20 分钟”“12 户全开通关”） | **历史参考**：这些旧脚本里的规则口径已被第 4 轮新规则覆盖，跑前需自行更新断言，不要拿旧断言失败当成产品 bug。 |
| `chainBot.mjs` / `chainClean.mjs` | 旧全流程通关机器人 | **用户已明确叫停长机器人测试**，不再作为验收手段保留说明于此仅供考古。 |

---

## 9. 一条快速维护建议

- 如果只想改 UI 样式、文案或键位：优先改 `src/template.html` 和 `src/main.js`、`src/gameplay.js`，改完运行 `node build.mjs` 再刷新浏览器即可。
- 如果改家具样式或新加家具：优先在 `src/interact3.js` 里加工厂函数（复用 `GeoPack` + `woodMat/fabricMat` 或非自发光材质 + `makeHitBox`），再到 `src/apartments3.js` 的各 `role` 分支里通过 `placeFurnitureInRoom` 放置（**一定要走 `placeFurnitureInRoom`**，它会自动检查禁放区、重叠和房间门连通网格，保证不会把路堵死）。
- 改墙面挂载或地面查询时注意 `W.groundAt` **没有下界**：`stepH` 给大了会抓到上一层楼板，务必限制查询高度窗口（参考 `anomaly.js` 的 `c.minY+0.2, 0.3` 写法）。
- 不要往场景里随意加常亮灯、补光或 `emissive > 0` 的材质：光源白名单是硬约束——只允许声控灯池（`kind === 'sound'`，终局红光也复用它）、手电、雷电，以及用户明确特许的唯一一盏 `AmbientLight(0x8fa8cc, 0.65)` 微光。
