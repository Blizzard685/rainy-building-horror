# 《雷雨夜老楼》七项体验问题调研报告（仅调研，不含代码改动）

> 调研对象：`main` @ `b978728`「重做雨夜开场、楼道材质与线索本，精简提示并加入视线外的脚步 (#9)」
> 调研日期：2026-12-30
> 性质：**纯代码静态调研 + 已有实测数据核对**，本 PR 不含任何源码/素材/构建产物改动，供强模型评审后再决定实施范围。
> 说明：本文所有「现状」均标注 `文件:行号`；所有「实测数字」来自仓库已有的 `tests/quickCheck_result.json`、`README.md` 及代码常量，未做新的整局机器人测试（遵循 `AGENTS.md` §5）。

---

## 0. 结论摘要与必须先拍板的铁律冲突

### 0.1 一句话根因表

| # | 问题 | 一句话根因 |
| --- | --- | --- |
| 一 | 拍手音效假 | `src/audio.js:672-683` `clap()` 是纯合成白噪双脉冲，未用 CC0 真实录音；混响发送 1.4 直接进共享总线，无近场直达/早期反射层次 |
| 一 | 实体建模简陋 | `src/entityModel.js:23-156` 全部由圆柱/球体/方块拼装，无骨骼蒙皮、无布料形变、无详细面部/衣物层次，动画仅关节正弦摆动 |
| 一 | 被抓无惩罚 | `src/entity.js:334-366` `onPlayerCaught()` 只震屏 + 红闪 + 两声 clip + 提示「快跑」+ 40~45s 冷却后 `giveUp()`，玩家零实质损失 |
| 二 | 门穿模 | `src/apartments3.js:1120-1125` 室内门 `openMag: 2.85 rad ≈ 163°` 且铰链在墙中心线上；转过 90° 后门扇必然扫入相邻实墙（`placeDoorOnWall` `src/doors.js:297-345`），微动静再驱动它开关即暴露穿模 |
| 二 | 房间变大不自然 | 扩容主要靠放大单房间矩形（`tests/quickCheck_result.json` 最大单间 **167.2 m²**、均面积 59~96 m²），但家具密度封顶 `targetPieces = min(13, max(6, round(area/14)))`（`src/apartments3.js:1520`），墙面装饰仅在外墙随机贴海报，缺分区/软装/层高变化 |
| 三 | 恐怖画时机不对 | `src/anomaly.js:1204-1208` 所有画类（`dualImage`/`gaze`/`jumpscare`）**只在 `fullDark` 会话内动态刷出**，退出全黑 `cleanupAll()` 全部删除；房间开局没有任何持久挂画 |
| 四 | 小动静少且不持续 | `src/whispers.js:389` 唯一入口是 `ctx.hooks.clap`，`disturb()` 无任何定时调度；`pTrigger=0.36`、冷却 3.4~6.2s、`bigEventMaxPerRun=1` 且条件极苛刻（仅全黑 >38s 且 quietStreak≥2），拍几下没有后即彻底安静 |
| 五 | 拍手无法亮灯 | `src/atmosphere.js:93` `canLight` 要求 `!g.fullDark`；而 `enterFullDark()`（`src/gameplay.js:506-519`）把 `soundLampBrightness` 强制置 0，电池耗尽后拍手再也不亮灯，与「先耗手电、再耗声控灯」的直觉相反 |
| 五 | 黑暗惩罚条件不对 | `src/gameplay.js:895-903` 目前三条件为 `!flashOn && batterySeconds<=0 && spareBatteries===0 && reloadTimer<=0`，**完全没有判断声控灯寿命 `rawLampBrightness`**，提前 30 分钟就进全黑 |
| 五 | 黑暗惩罚不够恐怖 | 实体搜寻/追逐之外只有 `anomaly.js` 六类图像/空间事件；`roomMutation` 中式祭坛（`src/anomaly.js:821-909`）权重仅 `7/100`、需要「访问过的房间」，且所有材质 `emissive=0`、无烛光/纸钱动态、无音效叙事，玩家常常整局遇不到 |
| 六 | 房间内不该是声控灯 | `src/apartments3.js:1163-1170` 每个室内房间中央都挂 `kind:'sound'` 灯，默认全灭、只认拍手；`src/atmosphere.js:43-49` 非 sound 灯只建黑灯泡不发光 |
| 七 | 声控灯渐暗不明显 | `src/gameplay.js:849` 线性 30 分钟 `1→0`（**约 1.67%/分钟、0.033%/秒**），而单次拍手只亮 5.5s，单盏灯在一次点亮期间的亮度变化 <0.2%，叠加 Bloom/色调映射压缩后肉眼不可察觉；`l.timer<0.7` 才有关灯渐暗（`src/atmosphere.js:784`） |

### 0.2 与 `AGENTS.md` §3「绝不可回退的铁律」的冲突（请评审优先裁决）

| 铁律条款 | 本次哪一项目标会触碰 | 冲突性质与建议 |
| --- | --- | --- |
| §3.2 光源白名单：`ctx.lamps` **只包含 `kind === 'sound'`**；不得新增 Point/Spot 补光；灵异图像/挂画/实体均非自发光 | 目标六「房间持久灯」、目标五「中式祭台遗照真正起作用」、目标三「熄灯后画变恐怖」 | **硬冲突**。若房间灯要持久亮，必须扩展 `ctx.lamps` 允许 `kind:'room'`（或新增独立房间灯池），并同步放宽 `_assignLights` 的 `l.kind !== 'sound'` 过滤（`src/atmosphere.js:839`）；仍可保持「不新增 Three.js 光源总数、复用现有 10 Point + 2 Spot 池」，但铁律文本需改写。祭台/遗照若要有烛光，也需允许复用灯池或改为手电/闪电照亮的强对比构图。 |
| §3.3 全黑三条件：手电熄灭 + `batterySeconds<=0` + 备用电池 0；「只关手电但还有电不算全黑，拍手照常亮灯」 | 目标五「手电没电 **且** 声控灯时限到了才进黑暗惩罚」 | **口径变更**。新口径把 `rawLampBrightness > 0` 作为「不进黑暗惩罚」的第四道闸门，并把「拍手亮灯」从全黑状态解耦；应改写成新的四条件/两阶段状态机，旧断言需同步更新。 |
| §3.2 灵异图像非自发光 | 目标三「熄灯后变恐怖画」 | 不一定冲突：可用「双纹理切换 + 手电/闪电/房间灯照亮时显形」实现，但熄灯后若想看清恐怖形态，需要极低照度或短暂闪电配合，不能给材质加 `emissive`。 |
| §3.6 传送门按 `darkBound` 标记移除、玩家/钥匙在后室时绝不删门 | 目标一「被抓丢进不存在的房间走迷宫」 | 可复用后室，但**不能沿用全黑退出删门逻辑**；需要独立的「惩罚隔离模式」标记，保证惩罚期间出口门稳定存在、玩家出来后才恢复常规门生命周期。 |

**结论**：目标一（音效/实体/被抓惩罚）、目标二（门穿模/房间填充）、目标四（小动静持续化）、目标七（亮度渐变）基本不触碰铁律；**目标三、五、六必须在评审中先确认是否允许修改光源白名单与全黑状态机**。

---

## 1. 音效与实体

### 1.1 拍手音效「假」的精确根因

`src/audio.js:672-683`：

```js
clap() {
  for (const off of [0, 0.014]) {
    const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = 1350 + off * 50000; bp.Q.value = 1.3;
    const g = ac.createGain();
    g.gain.setValueAtTime(off === 0 ? 0.55 : 0.42, t + off);
    g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.032);
    ...
    const rev = ac.createGain(); rev.gain.value = 1.4; g.connect(rev); rev.connect(this.reverbSend);
  }
}
```

问题拆解：

1. **不是真实录音**：`AUDIO_CLIPS`（`src/generated/audioClips.js`）共 31 项全部是 Freesound CC0 录音，**没有一项是拍手**；唯一拍手实现是上述合成白噪。这与 `AGENTS.md` §4「音频必须用真实录音，禁止用合成器顶替」的精神相悖。
2. **声学形态失真**：真实拍手是「手掌空腔共振 + 瞬态爆裂 + 多反射拖尾」，频谱随手掌姿势变化，典型主峰在 1~3 kHz 但带明显谐波峰；此处只有固定 1350 Hz / 2150 Hz 两个 Q=1.3 的宽带噪声包，32 ms 指数衰减，没有任何手掌腔体共振，听感像「电子啪/纸片拍」。
3. **每次完全一样**：两次偏移、增益、频率全部写死，连音高/力度/时长的随机微扰都没有，连拍时机械重复感极强。
4. **混响不合理**：`reverbSend=1.4` 直接送到 `convStair`（2.3s，g=0.05）和 `convRoom`（0.65s，g=0.15）两个共享总线（`src/audio.js:41-55`），没有按玩家所在室内/楼道切换，也没有早期反射（early reflections）与预延迟，导致「干声很假 + 尾音不贴房间」。
5. **同类问题**：`woodCreak()`（`src/audio.js:697-707`）也是锯齿波振荡器合成，在 `whispers.js:181` 被叠加到真实门响上，可能导致门的听感发飘。

**建议方向（不限具体做法）**：
- 首选：补 2~3 条 Freesound CC0 真实拍手录音（不同手掌力度/空腔），登记进 `scripts/prepare_assets.py:AUDIO_SPECS` 与 `ASSETS.md`，在 `src/generated/audioClips.js` 生成后由 `game.clap()` 调 `ctx.audio.playClip(id)`；对每次拍手做 `rate` 0.94~1.08、`volume` 0.85~1.1 的随机微扰，并按 `resolveEnvironment` 选室内/楼道混响发送量。
- 注意 `scripts/prepare_assets.py:19` 硬编码 `RESEARCH = Path(r"D:\临时下载\lou_assets_research")`，且 `AUDIO_RAW` 目录当前 32 个 mp3 中**无拍手、无怒吼/尖叫**；新增素材要么引入外部 CC0 并调整脚本路径为可配置，要么在脚本内登记来源后重新生成（不要手改 `src/generated/audioClips.js`，见 `AGENTS.md` §2）。
- 若暂不能引入新素材，至少在 `clap()` 内加多段腔体共振 bandpass（~700 Hz / 1.6 kHz / 2.8 kHz）+ 随机参数 + 按房间尺度调整预延迟，改善 believable 程度，但**仍属合成**，需评审确认是否接受。

### 1.2 实体建模简陋

`src/entityModel.js:23-156` 是全部实现（156 行）：

- 躯干：1 个 `CylinderGeometry(0.21,0.135,0.72,12)` + 1 个压扁球体肩 + 1 个开口圆柱裙摆；
- 头：球体（头发）+ 长方体 `hairBack` + 一段 `CylinderGeometry` 弧面贴 `entity_face` 纹理；
- 四肢：每侧 4 段 8 边圆柱 + 3 根 5 边圆柱「爪」+ 脚方块；
- 动画（`animate` 128-152 行）：仅腿/肩/肘/膝绕 X 轴正弦摆动 + 躯干前倾 + 头部轻微歪斜；`freq` 仅 7.2 / 13.5 两档，行走与追逐只有幅度差异。

观感简陋的具体原因：
1. **低多边形圆柱感明显**（8~12 边），关节是硬接圆柱，无肩/肘/膝过渡与肌肉轮廓；
2. **长发是一块方盒**（`BoxGeometry(0.24,0.42,0.12)`，64-66 行），不随动作摆动；
3. **衣物是单一圆柱**，裙摆开口圆柱无褶皱、无破损边缘、无飘动；
4. **贴图利用率低**：`entity_body` / `entity_face` 均为单张静态图，无衣料褶皱法线/粗糙度贴图变化；
5. **无阴影层级/轮廓细节**：没有手指关节、没有颈部筋络、没有双脚与地面接触反馈。

**建议方向**：
- 保持 `MeshStandardMaterial` 且 `emissive=0`（遵守白名单），把模型拆成「头部+发丝帘（多片细长弯曲 Strips 随速度摆动）+ 肩颈锁骨 + 分层破损衣袍（多片裙摆随步频摆）+ 细长手指与关节 + 轻度不对称姿态」；
- 提升关键圆柱分段到 16~20，加入轻微顶点扰动做「瘦骨嶙峋 / 布褶」轮廓；
- 动画增加：非对称步态、头颈 180° 缓转凝视、追逐时衣摆/发丝滞后、停顿时呼吸起伏、靠近玩家时局部「抽搐」；
- 可复用 `buildEntityModel(ctx, opts)` 同一接口，让 `entity.js`、`whispers.js:317` `spawnBigEvent`、`anomaly.js` watcherPool 同时受益，且保持 3D 模型/非贴图假人约定。

### 1.3 被抓没有惩罚

`src/entity.js:334-366` `onPlayerCaught(kind)` 的全部后果：

- `state.caughtCount++`、震屏 `0.85s`、`flashHurt(0.95)`（红色渐隐遮罩）；
- 播放 `door_slam_heavy` + `laugh_evil` 两条录音；
- `dark_hide` / `dark_chase`：仅 `ctx.notify('［快跑。］')` + `giveUp('caught_player')` + 冷却 45s / 40s（**实体直接消失**）；
- `finale`：实体眩晕 4.5s，玩家不丢任何东西（`src/entity.js:358-365`）。

也就是说「被抓」不但没有代价，反而换来 40~45 秒安全期，是**负惩罚**。

**可行性调研：复用「不存在的房间」做迷宫惩罚**

仓库已有非常适合的基础设施：
- `src/backrooms.js:110-124` 定义 13 个互不重叠房间（楼层翼 8 + 房间翼 4 + 夹墙密室 1），地下 `y=-60` 独立层；
- `src/backrooms.js:233-250` 16 条门洞连通关系 + `src/backrooms.js:608-634` `waypoints`/`links` 导航图；
- `src/backrooms.js:382-423` 两扇回程门 `backdoor-floor-wing` / `backdoor-room-wing`，`src/backrooms.js:1121-1160` `returnToBuilding()` 与 `teleportPlayerFeet()` 已实现安全传送；
- `src/backrooms.js:1247-1491` 传送门生命周期、玩家/钥匙防困死守卫、探测仪密室。

**建议方案（供评审选择）**：
- **推荐：惩罚模式复用后室 + 临时迷宫化**。触发 `onPlayerCaught('dark_chase'/'dark_hide')` 时，把玩家传送到后室最远端（`br_r_secret` 或 `br_r_e3`，用 `teleportPlayerFeet` 同款逻辑），锁定/隐藏两扇回程门直到玩家走到指定「出口」；为惩罚单独生成一段迷宫化隔断（利用 `canPlaceRectKeepingConnected` 保证至少一条可通行路径，并做 A* 可达性断言），配中式灵堂/遗照走廊与低语/敲击声；玩家找到出口（或走满 N 个检查点）后自动回到主楼被抓楼层附近，实体给 30~45s 冷却，且**不丢钥匙、不丢电池**（避免触发 §3.5 防死局与钥匙链重定位）。
- **关键约束**：必须确保 (a) 惩罚空间在玩家/未拾取钥匙位于其中时不被 `cleanupPortalsOnDarkExit` 拆掉，需加 `punishment` 标记旁路（`src/backrooms.js:1186-1210`）；(b) 玩家暂停/读笔记/读线索本时计时冻结；(c) 被抓后玩家手电电量与备用电池不变（否则可能把玩家锁进全黑+无解的死局）；(d) 终局追逐 `kind==='finale'` 保持现有 4.5s 眩晕不传送（`AGENTS.md` §3.7 终局不得无解）。
- 备选轻量方案：不传送，改为「被抓后进入 8~12s 强制黑屏/贴脸特写 + 丢失一节备用电池（若有）+ 随机转移一把已找到但未用钥匙」，但压迫感与「有分量」远不如迷宫惩罚。

---

## 2. 物理与场景

### 2.1 门穿模（几何根因已定位，可定量证明）

涉及文件：`src/doors.js:297-345` `placeDoorOnWall`、`src/apartments3.js:1116-1133` 室内门、`src/whispers.js:150-192` `spawnKitchenDoor`、`src/entity.js:83-101` `openNearbyUnlockedDoors`。

**几何证明**（以 `axis='x', hingeSide='end', swingDir='N'` 的室内门为例）：
- `placeDoorOnWall` 把铰链放在 `hx = c + w/2 - 0.012, hz = fixed`（墙中心线上），`closedRotY = PI`，`openDelta = -openMag = -2.85`（`src/doors.js:328-330`）；
- 关门 `group.rotation.y = PI`，门扇沿 -X 填满门洞；
- 开门 `group.rotation.y = PI - 2.85 = 0.2916 rad`，门扇方向 `(cos 0.2916, -sin 0.2916) ≈ (+0.958, -0.287)`；
- 也就是说门扇从铰链向 **+X** 伸出，而 `x > c + w/2` 正是**门洞右侧的实墙段**（`buildWall` 在 `src/builder.js:455-459` 建了从 `oe` 到 `hi` 的完整墙体 + 碰撞）；
- 转过 `π/2`（90°）后就开始穿墙，163° 时几乎平贴并陷入墙内。

`axis='z'` 同理：西户 `hingeSide='start', swingDir='W'` → `closedRotY=-PI/2, openDelta=-2.85` → 开后 `rot ≡ 1.863 rad`，门扇方向 `(-0.288, -0.958)`，从铰链向 -Z 伸入实墙段。防盗门 `openMag=2.75`（`src/apartments3.js:1101-1109`）同样超过 90°。

**为什么微动静会放大它**：
1. `src/apartments3.js:1124` 所有室内门 `initialFrac: 1.0`、`openMag: 2.85`，**开局就已经处于穿墙角度**；玩家平时不易察觉，但 `whispers.js:170-175` 驱动它从 2.85→0→2.85 转动时，整扇门从墙里「刮」出来再「刮」回去。
2. `spawnKitchenDoor` 的厨房门池只要求 `|d.hy - player.pos.y| < 3.5`（`src/whispers.js:157`），而楼层高正好 3.0m，**会误选上下层的门**，表现为「隔壁/楼上的门自己从墙里开」。
3. 候选门完全不检查门扇扫掠路径上是否有墙/家具/门框（`src/whispers.js:155-167` 只按距离排序），也不检查视线 LOS；`door.spoofUntil`（`src/whispers.js:175`）**全仓库只写不读**，起不到防重复扰动作用。
4. `src/entity.js:93` `d.targetAngle = d.openDelta || d.mag || 1.5` 同样以 2.85 rad 推门，实体经过时也会把门推进墙里。
5. `src/doors.js:267-291` `resolveDoorCollisions` 用的是门扇实时线段，玩家碰撞本身与视觉一致，所以问题**纯粹是门扇网格与墙体/家具的几何穿插**（不是碰撞不同步）。

**建议修法**：
- **首选最小改动**：把室内门 `openMag` 从 `2.85` 降到 `1.42~1.52 rad`（81°~87°），防盗门从 `2.75` 降到 `1.50`；在 `placeDoorOnWall` 内硬钳制 `|openDelta| <= Math.PI/2 - 0.05`，从源头杜绝穿墙。同步把 `initialFrac: 1.0` 改为 0 或 1（角度本身已安全）。
- **在 `spawnKitchenDoor` / `openNearbyUnlockedDoors` 加扫掠校验**：同层判定收紧到 `|d.hy - player.pos.y| < 1.2`；从 `d.hx,d.hz` 到门尖 `tip` 按 0.08m 采样，用 `W.queryGrid(W.colGrid, ...)` 检查 `tag==='wall'` 且高度重叠的碰撞体，以及 `ctx.dynAabbs`；若扫掠受阻则换下一扇门或跳过。
- **同步修正 `spoofUntil`**：在 `spawnKitchenDoor` 记录 `door.spoofUntil`，选门池过滤掉未过期的门，避免同一扇门反复开关。
- 风险：改 `openMag` 会影响 `tests/round4ContractAudit.mjs`、`tests/connectAudit.mjs`、`tests/portalSmoke.mjs` 中的门洞通行与 A* 可达性，需回归验证 90° 开门后门扇不挡通道（当前 `placeDoorOnWall` 注释「guaranteeing open leaf does not block doorway」，降到 87° 后门扇更贴近墙，通行反而更宽）。

### 2.2 房间变大但不自然、空旷

**实测数据**（`tests/quickCheck_result.json`，种子 `20261225`）：
- 12 户总体积比 `4.04~5.44×`（`README.md` §2.2），**部分户型未达 5× 下限**（202/301/502 为 4.04/4.19/4.20，602 为 4.58）；
- 单户房间数 5~7、非密室房间 4~7、最小房间面积 14.6 m²，**最大单间面积 167.2 m²**，各户平均单间面积 58.8~96.1 m²；
- 跨户重叠 0，75/75 房间有躲藏柜，连通性良好。

**空旷的代码根因**：
1. `src/apartments3.js:1520` `targetPieces = Math.min(13, Math.max(6, Math.round(area / 14)))`：一个 167 m² 的房间最多也只补到 13 件家具，平均 **12.8 m² 才 1 件**，且每件家具尺寸仍是 0.9~1.7m 的「小户型尺度」；加上 `frontClear: 0.45` 与 `roomKeep`/`approachKeeps` 占位，实际成功落位可能更少。
2. 扩容方式是**把单房间矩形拉大**（`src/constants3.js:10-19` 外壳扩到 `|X|=27`、北立面 `Z=-10.5`），而不是增加隔墙/功能分区；层高仍是 `STORY_CLEAR_H=2.86m`（`src/constants3.js:22`），大平面 + 矮层高 = 典型「空旷大厅」观感。
3. 每间只有 1 盏中心声控灯（`src/apartments3.js:1163-1170`），照度半径 6.5~7.5m，大房间中央亮、四角死黑，更凸显空。
4. 墙面装饰只布在**北外墙与山墙**（`src/apartments3.js:1805-1821`），且是随机 70%/55% 概率的 0.42×0.6m 海报；内隔墙只有 5 处随机霉斑（`src/apartments3.js:1826-1831`），没有挂画/相框/护墙线/窗帘/地毯/顶梁/管线。
5. 家具摆放算法 `placeFurnitureInRoom`（`src/apartments3.js:1393-1428`）一律「贴墙沿边排」，没有「房间中心岛/会客区/工作台/供桌区」的布局语义。

**建议方向（保持 5~8× 体积）**：
- 不缩小体积，而是**在超大房间内做「软分区」**：用半通透隔断/屏风/矮柜/书架/帘幕划出会客区、睡眠区、储物区，保留 ≥1.1m 主通道并通过 `computeRoomWalkGrid` 与 A* 断言；
- 提高大房间的家具与静态软装密度：地毯、窗帘、墙裙、踢脚线、吊扇/顶灯、晾衣绳、纸箱堆、旧报纸、墙挂日历/相框/中式年画；`targetPieces` 改为按面积分段（例如 40 m² 以上每 9~11 m² 一件，上限 18），并区分「可交互容器」与「纯装饰静态件」以避免搜索体验变味；
- 对 4.04~4.20× 的户型微调 `REF_VOLUME` 基准或房间切分，使 12 户全部落在 5~8×（与用户目标一致，同时更新 `tests/quickCheck.mjs` 统计口径）；
- 重要约束：任何新增静态碰撞必须走 `W.addCollider` 或 `Batcher` 无碰撞软装，遵守「视觉墙体 = 碰撞墙体」（`AGENTS.md` §3.1），并避免破坏 `computeRoomWalkGrid` 连通性（见 `README.md` §5.2 血泪教训）。

---

## 3. 恐怖画出现时机

**现状**：房间开局**没有**持久挂画。所有「画」都由 `src/anomaly.js` 在全黑会话里动态生成，退出全黑即销毁：
- `spawnDualImage`（`src/anomaly.js:473-543`）：`dual_1/2/3_normal` 与 `dual_1/2/3_horror` 双纹理，暗处 0.7s 且视线偏离 >64° 时切成 horror，重新照亮后保持 2.6~4s 再恢复；
- `spawnGaze`（`src/anomaly.js:546-609`）：CMA 古典肖像 + 可跟随玩家偏移的瞳孔圆片；
- `spawnJumpscare`（`src/anomaly.js:395-470`）：`js_ghost/js_tall/js_red` 平面，手电/闪电照到才显形 0.26~0.48s；
- 激活闸门：`src/anomaly.js:1204-1208` `if (!g.fullDark) { cleanupAll(); return; }`，会话首刷 `4.5~7.5s`、后续 `11~19s` / `14~24s`（`src/anomaly.js:1041-1042, 1247, 1255`）；
- 开局房间墙上的唯一装饰是 `details.js:290-296` 的 14 格程序化 `poster`（`src/apartments3.js:1805-1821`），**与恐怖画系统完全无关**。

**为何时机不对**：玩家在亮灯探索阶段从未见过这些画，全黑后墙上「凭空多出一幅画」，破坏了「它一直挂在那里，只是熄灯后变了」的恐怖逻辑。

**建议方向**：
1. **开局常驻挂画**：在 `emitApartment` 阶段把 `dual_1..3_normal` / `gaze_1..3`（CMA 公版油画，已内联于 `src/generated/imageAssets.js`）作为**普通室内装饰**挂到房间内墙上（优先内隔墙与客厅/卧室主墙，用 `makeFramedPainting` 同款非自发光相框 + `buildMountCatalog` 同款墙面法线约定，绝不挡门窗、不新增碰撞）；同时可在部分房间放「遗照位/空相框」做中式氛围。
2. **状态机改为「常驻画 → 熄灯异变」**：把画从 `anomaly.js` 的临时 `activeRecords` 提升为持久 record（或新增 `roomPaintings` 注册表）。定义明确的三态：
   - `normal`：开局/亮灯状态，普通肖像或风景画；
   - `darkHorror`：全黑或照明熄灭后（包括手电没电 + 声控灯熄灭），在视线外/暗处切换为 `horror` 纹理（或眼球开始跟随），重新照亮后延迟 2.6~4s 才恢复 `normal`（沿用 `updateDualImage` 现有节奏，别改成瞬间恢复）；
   - `punishment/ritual`：进入中式祭典/黑暗惩罚时进一步异变（如叠加遗照、血字、歪斜）。
3. **与现有 `anomaly.js` 去重**：若常驻画已覆盖 `dualImage`/`gaze` 的体验，`WEIGHTS` 可下调这两类的动态刷新权重，把名额让给 `roomMutation`/`impossibleRoom`，但保留 `force()` 调试接口与 `tests/round4ContractAudit.mjs` 的 6 类契约（或明确更新契约）。
4. 保持 `emissive=0`；「熄灯后才变恐怖」靠纹理切换 + 闪电/手电/房间灯照亮时的对比呈现，不新增自发光。

---

## 4. 恐怖小动静（重点）

### 4.1 现状全貌

`src/whispers.js`（450 行）是唯一实现。统计其触发链：

- 唯一自动注册：`src/whispers.js:389` `ctx.hooks.clap.push((pos, strength) => { disturb(pos, 'clap'); });`
- 另一入口：`src/detector.js:112` 探测仪发声时 `ctx.whispers3.disturb(p, 'detector', null)`（固定 `pTrigger=0.85`，需要玩家先找到探测仪并按 `G`）；
- `disturb()`（`src/whispers.js:365-386`）：`t < cooldownUntil` 直接返回；`pTrigger = 0.36`（clap）/ `0.85`（detector）；触发后冷却 `3.4~6.2s`，未触发冷却 `0.9s`；`g.phase === 'finale'` 直接返回 null；
- 四类普通事件权重：`doSpawn`（354-362 行）`footsteps 38%` / `voice 26%` / `kitchenDoor 17%` / `objectTrace 19%`；
- 大事件 `spawnBigEvent`（290-344 行）：`bigEventMaxPerRun = 1`，且 `isBigMoment`（346-352 行）要求 `sourceType==='clap'` + `fullDark && fullDarkHoldTime > 38 && (unlockedRooms>=3 || fullDarkTotalTime>150) && quietStreak>=2` —— 在正常游玩中几乎不可能同时满足，且**仅限一次**，没有「怒吼 / 暗处探头 / 发光眼睛窥视」这类升级表现（只有闪电 + 1.25s 显形的实体立像 + 重摔门/金属/女笑）；
- `update(dt)`（403-435 行）只推进已完成事件的计时器、杯子倾倒动画与移动脚步声源，**没有任何周期性/背景级小动静调度**；
- 事件记录 `state.history` 保留最近 120 条，`ctx.fireHook('whisperEvent', ...)` 已存在，可作为扩展钩子。

**结论**：玩家拍手后 3.4~6.2s 内至多 1 次小动静，之后永久静默（除非再拍手或开探测仪）；拍得越多也不会累积升级，反而因为 0.9s 防抖和 3.4~6.2s 冷却被大量吞掉，与「持续、有节奏、可累积、超额升级」的目标完全相反。

### 4.2 建议重构为「扰动值（agitation）驱动的分层调度器」

在不改动现有四类事件实现的前提下，新增一个**持续运行的状态机**（挂在 `whispers.js:update`，由 `main.js:800` 每帧调用）：

1. **累积变量 `agitation`（0~100）**
   - 每次拍手 `+k`（例如 `k=12~18`，随连拍略增），拍手间隔越短增量越高；
   - 探测仪发声 `+25`；被实体发现/追逐 `+30`；
   - 随时间自然衰减（例如 `-2.5/s`），玩家躲柜憋气或退出全黑时加速衰减；
   - 强度分级：`0~25` 轻（远处脚步/杯子倒了）、`25~55` 中（背后低语/门自开/抽屉自滑）、`55~80` 重（怒吼、暗处探头、发光眼睛窥视、贴耳喘息）、`80+` 爆发（实体短暂贴近 + 灯全灭 + 重击）。
2. **持续但非连续的事件节拍**
   - 只要 `agitation > 阈值` 就持续排程，但用**复合随机间隔**（基础间隔 `6~14s` + 按 agitation 缩短到 `3~8s` + 泊松/指数抖动 + 事件后强制 `冷却 4~7s` + 长 quiet window 概率），保证「一直在发生，但绝不连成一片」；
   - 引入「假安静」：连续 2~3 次安静后才放一次重事件，利用反差制造恐惧；避免固定 timer 被玩家摸清节奏。
3. **新增事件种类（全部沿用 CC0 真实录音 + HRTF + 非自发光实体）**
   - **怒吼**：需补 1~2 条 Freesound CC0 成人怒吼/尖叫录音（现有 31 项无此素材），按 `agitation` 分级播放；
   - **暗处探头 + 发光眼睛窥视**：在玩家视线边缘（`relAngleDeg 60°~140°`）、门缝/柜角/墙角后的可站立点，复用 `buildEntityModel` 只露出头部 + 一双眼球（**注意**：白名单禁止自发光材质，眼睛可为「浅色高反差材质 + 手电/闪电照亮时短暂显形」，或由评审决定是否豁免极小面积的眼球自发光；建议优先不豁免，靠 `ambient 0.65` 与闪电/残灯显形，实在太暗时让玩家拍手照见）；停留 0.8~2.2s 后在玩家转头前缩回；
   - **门缝阴影/指痕/血手印**（CanvasTexture 非自发光贴片）、**天花板拖拽声 + 灰尘落下**、**多声部耳语从两侧包夹**、**钟摆/收音机突然播报**、**与玩家同步的脚步（玩家停它也停）**。
4. **防穿模与可玩性护栏**
   - 所有新增物理扰动门走 §2.1 的「同层 + 扫掠清空 + 角度钳制」校验；
   - 探测仪/终局/藏柜憋气成功 5 分钟安全期期间抑制或降权；
   - 以 `state.history` 记录 `agitation` 与每次触发，便于轻量测试断言「拍 N 次后事件数单调增、最小间隔 ≥X、非连续」。

---

## 5. 手电筒 / 声控灯 / 黑暗惩罚

### 5.1 拍手无法亮灯：逻辑断链

现有链路：
- `game.clap()`（`src/gameplay.js:421-428`）→ `ctx.triggerClapLamps(player.pos, 1.35)`（`src/atmosphere.js:88-110`）；
- 半径 `3.0 + 1.35*3.0 ≈ 7.05m`，点亮时长 `4.3 + 1.35*0.9 ≈ 5.52s`；
- 但闸门 `canLight = !(g && (g.soundLampBrightness <= 0.001 || g.fullDark))`（`src/atmosphere.js:93`）；
- `enterFullDark()`（`src/gameplay.js:506-519`）执行 `game.soundLampBrightness = 0`；`stepGameplay` 在全黑期间每帧再次置 0（`src/gameplay.js:907`）；
- 而 `enterFullDark` 的条件是 `!player.flashOn && batterySeconds<=0 && spareBatteries===0 && reloadTimer<=0`（`src/gameplay.js:897`）。

因此：
- **手电有电、按 F 关手电**：`fullDark=false`，拍手**能**亮灯（`tests/quickCheck.mjs:70-83` 已验证）；
- **手电真没电（0 且无备用电池）**：立刻 `fullDark=true` 且声控灯被锁死为 0，拍手**永远不能**亮灯，哪怕声控灯寿命还剩 25 分钟。

这正是用户说的「手电筒熄灯后拍手无法让灯亮起，逻辑不对」，也是目标五「手电没电且声控灯时限到了才进黑暗惩罚」的另一面。

**建议**：把「拍手亮灯」只与**声控灯剩余寿命 `rawLampBrightness > 0`** 绑定，不再与 `fullDark` 绑定；`fullDark` 期间若声控灯寿命未尽，拍手仍可点亮声控灯并**提供短暂喘息/退出全黑惩罚的窗口**（或至少是"黑暗里唯一的光源"），直到 `playTime >= soundLampMaxLife` 才彻底失效。

### 5.2 黑暗惩罚触发条件不对

`src/gameplay.js:895-912`：进入全黑只看手电/电量/备用电池三个条件，**完全不看声控灯寿命**；`playTime` 到 1800s 后 `rawLampBrightness=0` 只是让拍手不再亮灯（`src/gameplay.js:849-854`），并不参与 `fullDark` 判定。

按用户目标应重构为**两阶段状态机**：

| 阶段 | 条件 | 表现 |
| --- | --- | --- |
| `flashlightDead`（手电没电） | `!flashOn && batterySeconds<=0 && spareBatteries===0 && reloadTimer<=0` 持续 0.6s，**且** `rawLampBrightness > 0` | 允许拍手点亮声控灯；小动静/实体搜寻可渐进升级；房间持久灯若未关则加速声控灯老化（目标六） |
| `fullDark`（黑暗惩罚） | `flashlightDead` **且** `rawLampBrightness <= 0.001`（声控灯寿命到期） | 拍手彻底无光；黑暗惩罚全套启动（实体、祭台、后室传送门、持续压迫音效）；找到/换上电池退出 |

退出条件沿用：`player.flashOn && batterySeconds>0` 或 `spareBatteries>0`，且 `fullDarkHoldTime >= 1.5s`；退出后 `anomaly.cleanupAll()` 与后室传送门清理照旧。

> 注意：这样会变更 `AGENTS.md` §3.3 与 `tests/round4ContractAudit.mjs:58-98` 的核心契约，必须由评审拍板。若不想改 `fullDark` 语义，也可保留 `fullDark` 原名但把「声控灯寿命」作为第 4 个进入条件，效果等价。

### 5.3 黑暗惩罚不够恐怖、中式元素存在感弱

**现有黑暗惩罚组成**：
- `src/anomaly.js` 六类事件：`WEIGHTS = { jumpscare:30, dualImage:26, gaze:22, backroomsEntity:8, impossibleRoom:7, roomMutation:7 }`（第 22 行）；`activeRecords` 上限 5（1233 行）；首刷 4.5~7.5s、之后 11~19s / 18~30s；
- `src/entity.js` 全黑搜寻：首次 9~14s，之后 34~48s，搜寻预算 115s，暗追逐 4.1 m/s（玩家跑 4.6），抓到只「快跑」+ 冷却；
- `src/backrooms.js` 楼内墙面传送门 + 地下异空间；
- `src/landingTrace.js` 落足痕迹；
- 音效：`audio.js` 雨/雷/风/水滴/电视低语 + 各事件零散 clip，**没有持续的黑暗压迫层**（没有低频 drone、没有心跳、没有随满黑时长上升的呼吸/心跳/木板应力声）。

**中式元素为什么弱**（`src/anomaly.js:821-909` `buildRitualAltar`）：
- 已建了供桌、红布、灵屏、遗照（`gaze_2` 肖像）、「奠/祭」匾、挽联（音容宛在 / 笑貌长存 / 祖宗庇佑 / 香火绵长）、白烛、香炉、纸钱、符纸等，**素材其实很全**；
- 但 `roomMutation` 权重仅 **7/100**，且要求「玩家访问过的房间 + 未锁户门 + 非玄关/阁楼/密室 + `findAltarSpot` 通过 `computeRoomWalkGrid`」，**经常整局不出现**；
- 全部材质 `emissive=0`（`shared.flameMat` 注释写明「NO emissive — lit by flashlight」），在全黑且手电没电时**几乎完全看不见**；唯一声音是生成瞬间的 `metal_hit` 降速钟声 + `wind_interior`（930-934 行），之后祭台完全静止；
- 遗照用的是 `gaze_2` 同一张 CMA 肖像，无「遗照」专属黑白/花边/黑纱质感，与恐怖画未形成区分。

**建议系统性改造方向**（用户允许大幅修改）：
1. **把中式祭典从「低概率异变」提升为「黑暗惩罚的主线舞台」**：进入 `fullDark` 后按距离/访问史，在玩家附近已访问房间或走廊尽头**稳定**布设至少一处灵堂（权重从 7 提到 25~35，或改为必选开场事件），并让「遗照/祭台」在玩家靠近时**渐进显形**（走到 6m 内低语起、3m 内钟声/纸钱响、1.5m 内目光/遗照异变）。
2. **持续压迫感（无需新增光源）**：加一条随 `fullDarkHoldTime` 渐强的音频层——低频房间嗡鸣/心跳/木梁吱呀/衣料摩擦 + 不定期近场耳语；视觉上用**雾密度微涨**（`FogExp2` 现有对象，不改光源池）、闪电频率/亮度略升、屏幕边缘暗角随压迫值收缩（CSS overlay，无新灯）、实体脚步声由远及近但不现身。
3. **让祭台「活起来」**：烛火/纸钱轻微摆动（几何动画，非自发光）、香炉青烟粒子复用现有 `_buildSteamMist`、遗照在视线外切换为恐怖版本、挽联被风吹动、每次玩家路过触发一次纸钱落地声 + 低语；配合「祭台方向出现脚步声但回头空无一人」的定向 HRTF 误导。
4. **与「被抓迷宫惩罚」联动**：迷宫通道中布置灵堂/遗照走廊，把中式元素从可选彩蛋变成核心体验。
5. 素材侧：若需「怒吼 / 中式哭丧 / 唢呐 / 铜铃」等，需按 `AGENTS.md` §4 补 CC0 真实录音并登记 `AUDIO_CREDITS`/`ASSETS.md`。

---

## 6. 房间内的灯

**现状**：`src/apartments3.js:1163-1170` 每个室内房间（含密室 1577 行、楼梯间 795 行、后室 227 行）都通过 `ctx.addLamp({ kind: 'sound', ... })` 注册；`src/atmosphere.js:43-49` 对 `kind !== 'sound'` 的调用只建一个不亮的黑灯泡几何并返回 null；`src/atmosphere.js:839` `_assignLights` 再次硬过滤 `l.kind !== 'sound'`；`src/main.js:555, 592-593` 墙上开关的提示固定是「只认拍手声」。

**目标**：房间内应是**持久灯**（进屋即亮或开关可常亮），但**房间灯开着会加速声控灯熄灭（×1.1 或评审自定倍率）**，促使玩家随手关灯。

**实现调研与建议**：
1. **灯池扩展（需评审批准铁律调整）**：`ctx.addLamp` 支持 `kind: 'room'`，`lamp.timer = Infinity`（或 `l.keepOn = true`），`l.level = 1`；`_assignLights` 放开到 `l.kind === 'sound' || l.kind === 'room'`，仍复用现有 10 Point + 2 Spot 池，**不新增 Three.js 光源对象**。为避免 12 户 × 6 间 = 72 盏房间灯同时抢 10 个光池，按 `d2` 只取玩家附近/同层最近若干盏；室内分区仍以池化方式渲染。
2. **开关交互**：给房间灯挂可交互墙面开关（`ctx.interactables` + `makeHitBox` 同约定，`visible:false` 的 `MeshBasicMaterial`），按 `E` 切换 `roomOn`；同时保留「楼道/公共区声控灯只认拍手」的设定，避免混淆；HUD/提示文案改为「[E] 关掉房间灯（开着会加速楼道声控灯老化）」。
3. **加速倍率的具体接法**：在 `src/atmosphere.js:781` 的 `l.timer -= dt` 处，按「当前所在房间的房间灯是否开启」把 `dt` 乘以 `accel`（默认 1.0；房间灯开 ×1.1），或在 `gameplay.js` 增加 `lampDrainMultiplier` 供 `atmosphere` 读取。建议只加速**声控灯的倒计时 `timer`**，不改 `rawLampBrightness`（30 分钟总寿命），这样「随手关灯」影响的是单次拍手能亮多久，语义清晰且可测；若评审希望也加速总寿命，则把 `stepGameplay` 的 `rawLampBrightness` 衰减分母按倍率缩减，但需同步更新 1800s 测试。
4. **与黑暗惩罚联动**：房间灯开着时，玩家能看清环境、但声控灯更快耗尽，从而更早触发 §5.2 的第二阶段；房间灯本身**不能**阻止 `fullDark`（否则永远进不了惩罚），所以全黑触发时强制关闭所有房间灯（并保证有明确的「啪、全屋灯灭」音效与黑屏瞬间）。
5. **测试影响**：`round4ContractAudit.mjs:50` 断言 `nonSoundLamps === 0` 和 `PointLight=10 / SpotLight=3 / Ambient=1` 必须更新为「房间灯计入 lamp 池但光源总数不变」。

---

## 7. 声控灯亮度渐暗不明显

**代码现状**：
- `src/gameplay.js:849` `rawLampBrightness = 1 - playTime / 1800`，线性 30 分钟 → 每秒仅降 `0.000556`（0.033%/s，约 1.67%/min）；
- `src/atmosphere.js:784-786` 单盏灯 `baseLv` 在 `timer>=0.7` 期间恒为 `0.96 + 0.02*sin(...)`，直到 `timer<0.7` 才在最后 0.7s 内从 `0.96` 降到 `0.01`；
- `target = baseLv * decayB * flick`，其中 `flick` 仅在 `decayB < 0.4`（即 18 分钟后）才出现明显老化闪烁（`src/atmosphere.js:783`）；
- 一次拍手点亮 `5.5s`，期间 `decayB` 仅下降 `0.003`（0.3%），再经 `InstancedMesh` 灯泡颜色 `hdr=3.4*glow` 与 Bloom/色调映射高光压缩，肉眼完全分辨不出「比上次暗」；
- HUD 只有 `lampLifeText` 一行百分比 + 寿命倒计时（`src/gameplay.js:813-816`）与纸条本里的百分比（`670` 行），**没有与灯光本身绑定的可感知反馈**。

**为什么 0.7s 的关灯渐暗也不明显**：`_assignLights` 的 `slot.fade` 以 `dt*8/10` 上升、`l.level` 以 `dt*13` 逼近 target，`l.timer` 从 0.7→0 时光强衰减很快，但只在断开瞬间发生，玩家往往已经移开视线；且 relayClick 在 `l.level > 0.06` 触发一次（`src/atmosphere.js:789-794`），没有「慢慢老化」的连续听感。

**建议方向**：
1. **把「光强缓降」从单次拍手内就能感知**：每次拍手点亮时，故意让 `timer` 轨迹从 100% 平滑单调降到 0（例如 `baseLv = clamp((l.timer - 0.25) / (dur - 0.25), 0, 1) * 0.96`，取消最后 0.7s 才跌的台阶），把 5.5s 的渐暗拉长成完整可观察过程；可加极轻的「荧光管老化」亮度抖动随 `decayB` 增大。
2. **跨拍手的阶跃感**：把 30 分钟线性衰减改为**分段非线性**（例如前 5 分钟 1.0→0.85，5~15 分钟 0.85→0.55，15~25 分钟 0.55→0.2，25~30 分钟 0.2→0，并叠加随 `decayB` 上升的闪烁幅度与色温偏红/偏黄），让每 3~5 分钟拍手时都能明显感到「又暗了一截」，同时保留 30 分钟寿命总时长与 1800s 归零契约。
3. **多感官反馈**：随 `decayB` 下降，调高 `relayClick` 的「启动失败/继电器咔哒」概率与老化嗡鸣；HUD 的 `lampLifeText` 从纯数字改为带档位文案（「稳定 / 发黄 / 频繁闪烁 / 随时熄灭」），并在跨越档位时 `ctx.notify` 一次。
4. **与房间灯加速联动**：房间灯开着时 `timer` 消耗 ×1.1，渐暗过程也相应加快 10%，玩家能直接感受到「忘关灯 → 灯更快灭」。

---

## 8. 影响面、测试与验收清单

### 8.1 会受影响的现有契约测试

| 测试文件 | 受影响断言 | 说明 |
| --- | --- | --- |
| `tests/round4ContractAudit.mjs:58-98` | 电池 900/+360、全黑三条件、`g.fullDark===true && soundLampBrightness===0`、1805s 拍不亮 | 若改 §5.2 两阶段状态机，需把「全黑三条件」改为「手电没电 + 声控灯寿命耗尽」，并新增「手电没电但灯寿未尽时拍手仍亮」断言 |
| `tests/round4ContractAudit.mjs:50, 152` | `nonSoundLamps===0`、PointLight=10 / SpotLight=3 / Ambient=1@0.65 | 若改 §6 房间持久灯，需明确放宽 `kind` 白名单但**保持光源总数不变**并断言 |
| `tests/round4ContractAudit.mjs:210-273` | 拍手冷却 3.4~6.2s、概率 0.36、`bigEvent` 触发、厨房门不动户门锁 | §4 持续化/累积化后，冷却与概率断言需重写为「最小间隔下界 + 累积事件数 + 非连续」 |
| `tests/quickCheck.mjs:70-90` | 「关手电有电拍手亮灯」「30 分钟拍不亮」 | 基本可保留，需补充「手电 0 电但灯寿未尽拍手亮灯」 |
| `tests/portalSmoke.mjs` / `tests/connectAudit.mjs` | 门洞通行、A* 可达、传送门退出全黑恢复原墙 | 改门 `openMag` 与房间软分区后必须回归；被抓惩罚复用后室时须新增「惩罚期间不删门、出来后安全」专项 |
| `tests/round4VisualShots.mjs` | 截图基线（灵堂、凝视、双画面等） | 常驻挂画与灵堂强化后需重新目检截图 |

### 8.2 构建与素材约束

- 任何源码/素材改动后必须 `node build.mjs` 重打 `雷雨夜老楼.html` 与 `bundle.js`（`AGENTS.md` §2、§6）；
- 新增真实录音须经 `scripts/prepare_assets.py` 生成 `src/generated/audioClips.js`，并同步更新 `AUDIO_CREDITS`、`ASSETS.md`、`README.md` §10.6，注明 Freesound CC0 来源/作者/链接；
- 新增图像须 CC0 或原创，登记 `IMAGE_CREDITS` 与 `IMAGE_CREDITS` 在 `Tab` 面板的展示（当前 49 项）；
- 遵守 `AGENTS.md` §5：**不写、不跑全流程通关机器人测试**，音效与恐怖效果最终由仓库主本人实机验收；PR 描述写「待仓库主人实机验收」。

### 8.3 建议实施顺序（供强模型评审排期）

1. **P0 低风险、收益最高**：§2.1 门穿模（钳制 `openMag` + 门扫掠校验 + 同层过滤）→ §1.1 拍手真实录音 → §7 声控灯渐暗曲线 → §4 小动静持续化与累积（可先不动光源白名单）。
2. **P1 需要口径拍板**：§5.1+§5.2 拍手亮灯与黑暗惩罚两阶段状态机 → §6 房间持久灯与加速倍率 → §3 常驻恐怖画与熄灯异变（同时改 `AGENTS.md` §3.2/§3.3 与契约测试）。
3. **P2 大改、需独立 PR**：§1.3 被抓迷宫惩罚（复用后室 + 惩罚隔离模式）、§1.2 实体模型重做、§2.2 大房间软分区、§5.3 中式灵堂主线化与持续压迫音频层。

**本轮未做的事**：未修改任何 `src/`、`scripts/`、`tests/`、`bundle.js`、`雷雨夜老楼.html`、`AGENTS.md`、`README.md`；未运行整局机器人；未引入任何新素材。所有结论供评审决策。
