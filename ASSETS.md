# 素材来源与许可清单（ASSETS.md）

本项目所有图像、材质与音频素材均已**内联进单个 HTML 文件**（base64 data URI），游戏运行时**零网络请求**、完全离线可玩。所有第三方素材均为 **CC0 / 公共领域开放获取**（可商用、可修改、无署名强制要求，本文件仍完整标注作者与来源链接以便追溯）。

## 1. 六类灵异事件与实体的图像/模型素材来源（对应模块一）

| 灵异类别 / 用途 | 内嵌键名 | 画面与处理 | 素材来源与作者 | 许可 | 来源链接 |
| --- | --- | --- | --- | --- | --- |
| ① 静态跳杀图 | `js_ghost` | 1024×948，藏在房间暗处，被手电或雷电照到瞬间显露 | 为本项目原创 AI 生成恐怖图像（无第三方版权，统一暗调胶片颗粒写实风） | 项目自有原创素材 | 项目本地原创生成 |
| ① 静态跳杀图 | `js_tall` | 1024×948，同上 | 为本项目原创 AI 生成恐怖图像（无第三方版权，统一暗调胶片颗粒写实风） | 项目自有原创素材 | 项目本地原创生成 |
| ① 静态跳杀图 | `js_red` | 1024×948，同上 | 为本项目原创 AI 生成恐怖图像（无第三方版权，统一暗调胶片颗粒写实风） | 项目自有原创素材 | 项目本地原创生成 |
| ② 光影双画面 | `dual_1_normal` | 512×640 正常画作（亮时显示） | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Woman (1635 or earlier)》；作者：Rembrandt van Rijn (Dutch, 1606–1669); Studio | CC0 1.0 | [来源页](https://clevelandart.org/art/1944.90) |
| ② 光影双画面 | `dual_1_horror` | 512×640 同构图恐怖加工版（暗时切换） | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Woman (1635 or earlier)》；作者：Rembrandt van Rijn (Dutch, 1606–1669); Studio | CC0 1.0 | [来源页](https://clevelandart.org/art/1944.90) |
| ② 光影双画面 | `dual_2_normal` | 512×640 正常画作（亮时显示） | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Woman (c. 1550)》；作者：Agnolo Bronzino (Italian, 1503–1572) | CC0 1.0 | [来源页](https://clevelandart.org/art/1972.121) |
| ② 光影双画面 | `dual_2_horror` | 512×640 同构图恐怖加工版（暗时切换） | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Woman (c. 1550)》；作者：Agnolo Bronzino (Italian, 1503–1572) | CC0 1.0 | [来源页](https://clevelandart.org/art/1972.121) |
| ② 光影双画面 | `dual_3_normal` | 512×640 正常画作（亮时显示） | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Man (c. 1620)》；作者：Tanzio da Varallo (Italian, c. 1575/80–1635) | CC0 1.0 | [来源页](https://clevelandart.org/art/1985.143) |
| ② 光影双画面 | `dual_3_horror` | 512×640 同构图恐怖加工版（暗时切换） | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Man (c. 1620)》；作者：Tanzio da Varallo (Italian, c. 1575/80–1635) | CC0 1.0 | [来源页](https://clevelandart.org/art/1985.143) |
| ③ 挂画凝视 | `gaze_1` | 512×640 古典肖像 + 局部瞳孔微移网格 | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Woman (1635 or earlier)》；作者：Rembrandt van Rijn (Dutch, 1606–1669); Studio | CC0 1.0 | [来源页](https://clevelandart.org/art/1944.90) |
| ③ 挂画凝视 | `gaze_2` | 512×640 古典肖像 + 局部瞳孔微移网格 | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Woman (c. 1550)》；作者：Agnolo Bronzino (Italian, 1503–1572) | CC0 1.0 | [来源页](https://clevelandart.org/art/1972.121) |
| ③ 挂画凝视 | `gaze_3` | 512×640 古典肖像 + 局部瞳孔微移网格 | 克利夫兰艺术博物馆开放获取（CMA Open Access）：《Portrait of a Woman (c. 1490-95)》；作者：Master of the Holy Kinship (German) | CC0 1.0 | [来源页](https://clevelandart.org/art/1962.259) |

### 其他 3D 与空间视觉素材

- **④ 后室题材实体 / 追逐与搜寻实体**：三维人形模型由 `src/entityModel.js` 用 Three.js 几何体程序化拼装（非贴脸纸片），面部与衣物贴图使用下面两张本项目原创生成的 768×768 贴图，配合统一手电/灯光物理光照：
  - `entity_face`（768×768）：3D 实体面部贴图（灰白女鬼脸，四周黑发纯黑边） — 为本项目原创 AI 生成材质贴图（无第三方版权），许可：项目自有原创素材。
  - `entity_body`（768×768）：3D 实体躯体材质（暗色破烂织物与霉斑肌理） — 为本项目原创 AI 生成材质贴图（无第三方版权），许可：项目自有原创素材。
- **⑤ 不存在的房间/楼层（楼内墙面传送门 + 后室异质空间）与⑥ 去过房间异变（中式灵堂祭坛等）**：异空间墙面/地面/天花使用 Poly Haven CC0 真实材质纹理（512×512 WebP，见下表）；中式灵堂供桌、白烛、挽联（「音容宛在 / 笑貌长存 / 奠」）、遗像框与红布由 `src/anomaly.js` 程序化建模与 Canvas 书法贴图生成，材质均为非自发光 `MeshStandardMaterial`，守光照白名单。

| 内嵌键名 | 用途 | 尺寸 | 来源 | 作者 | 许可 | 来源链接 |
| --- | --- | --- | --- | --- | --- | --- |
| `carpet_dirty` | 后室/不存在楼层墙地顶材质 | 512×512 | Poly Haven 材质库 | Poly Haven contributors | CC0 1.0 | [来源页](https://polyhaven.com/a/dirty_carpet) |
| `ceiling_interior` | 后室/不存在楼层墙地顶材质 | 512×512 | Poly Haven 材质库 | Poly Haven contributors | CC0 1.0 | [来源页](https://polyhaven.com/a/ceiling_interior) |
| `wallpaper_decrepit` | 后室/不存在楼层墙地顶材质 | 512×512 | Poly Haven 材质库 | Poly Haven contributors | CC0 1.0 | [来源页](https://polyhaven.com/a/decrepit_wallpaper) |
| `wall_plastered` | 后室/不存在楼层墙地顶材质 | 512×512 | Poly Haven 材质库 | Poly Haven contributors | CC0 1.0 | [来源页](https://polyhaven.com/a/plastered_wall_04) |

## 2. 微动静与音效素材来源（对应模块二、三）

- **全部微动静与探测仪音效均来自 Freesound 上的真实录音（非合成音）**，原始录音许可均为 **CC0 1.0**。
- 统一处理：用 ffmpeg 裁切有效片段、单声道 44.1kHz、响度归一化（loudnorm 至 -14~-20 LUFS、真峰值 -1.5 dBTP）并加首尾淡入淡出，编码为 OGG Vorbis（q2）内联。
- 统一空间感：所有微动静经 WebAudio `PannerNode`（`panningModel = HRTF`）输出方向感，并按玩家所在区域（楼梯间/室内/后室）送入共享 `ConvolverNode` 房间混响总线，保证音色与空间混响一致。盖革单发咔哒声从同一段真实盖革管录音中截取 3 个独立脉冲（约 53ms），由代码按与钥匙距离控制触发间隔（这是计数器的工作原理，不是合成音效）。

| 内嵌键名 | 用途 | 原始录音标题 | Freesound 作者 / ID | 许可 | 裁切与时长 | 来源链接 |
| --- | --- | --- | --- | --- | --- | --- |
| `step_wood_walk` | 微动静：木地板脚步声（由远及近/由近及远循环） | Freesound - Walking On A Wooden Floor by ralph.whitehead | ralph.whitehead / #331452 | CC0 | 0.2s + 4.0s（内联时长 4s） | [Freesound 来源页](https://freesound.org/people/ralph.whitehead/sounds/331452/) |
| `step_wood_single` | 微动静：单步落脚声 | Freesound - Footstep_Wood_Toe_1.wav by GiocoSound | GiocoSound / #421153 | CC0 | 0.0s + 0.22s（内联时长 0.22s） | [Freesound 来源页](https://freesound.org/people/GiocoSound/sounds/421153/) |
| `step_concrete_walk` | 微动静：水泥地脚步声 | Freesound - Footsteps on concrete by florianreichelt | florianreichelt / #459964 | CC0 | 0.4s + 4.0s（内联时长 4s） | [Freesound 来源页](https://freesound.org/people/florianreichelt/sounds/459964/) |
| `step_far_neighbour` | 微动静：隔墙/远处邻居脚步与动静 | Freesound - neighbour's footsteps by Yuval | Yuval / #210592 | CC0 | 8.0s + 7.0s（内联时长 7s） | [Freesound 来源页](https://freesound.org/people/Yuval/sounds/210592/) |
| `whistle_happy` | 微动静：口哨声 A | Freesound - Human Happy Whistle by schinew.de | schinew.de / #532754 | CC0 | 1.0s + 3.0s（内联时长 3s） | [Freesound 来源页](https://freesound.org/people/schinew.de/sounds/532754/) |
| `whistle_02` | 微动静：口哨声 B | Freesound - Whistle 02 by HOrvi64 | HOrvi64 / #832320 | CC0 | 1.5s + 2.5s（内联时长 2.5s） | [Freesound 来源页](https://freesound.org/people/HOrvi64/sounds/832320/) |
| `breath_agitated` | 微动静：急促喘息声 | Freesound - Respiración agitada (heavy breathing).wav by Amekiano | Amekiano / #516696 | CC0 | 0.5s + 3.0s（内联时长 3s） | [Freesound 来源页](https://freesound.org/people/Amekiano/sounds/516696/) |
| `breath_heavy` | 微动静：沉重呼吸声 | Freesound - heavy_breathing_1.wav by ShaneF91 | ShaneF91 / #386573 | CC0 | 1.0s + 3.0s（内联时长 3s） | [Freesound 来源页](https://freesound.org/people/ShaneF91/sounds/386573/) |
| `laugh_evil` | 微动静/终局：阴森笑声 | Freesound - Evil Laugh.wav by timtube | timtube / #169826 | CC0 | 1.0s + 4.0s（内联时长 4s） | [Freesound 来源页](https://freesound.org/people/timtube/sounds/169826/) |
| `laugh_woman` | 微动静：女人诡笑与回声 | Freesound - Creepy woman laughter with echo by Feveryfox | Feveryfox / #779213 | CC0 | 1.0s + 4.0s（内联时长 4s） | [Freesound 来源页](https://freesound.org/people/Feveryfox/sounds/779213/) |
| `door_creak` | 微动静/门：木门吱呀开合 | Freesound - Door_wood_creak_2.wav by o_ciz | o_ciz / #475484 | CC0 | 0.0s + 1.9s（内联时长 1.9s） | [Freesound 来源页](https://freesound.org/people/o_ciz/sounds/475484/) |
| `door_squeak` | 微动静/终局：生锈铁门/长吱呀声 | Freesound - opening squeaky wooden door.wav by CastIronCarousel | CastIronCarousel / #216881 | CC0 | 0.0s + 3.5s（内联时长 3.5s） | [Freesound 来源页](https://freesound.org/people/CastIronCarousel/sounds/216881/) |
| `door_slam_heavy` | 重击事件/终局：沉重摔门声 | Freesound - Wooden Door Slamming Open.wav by krnash | krnash / #389811 | CC0 | 0.0s + 2.4s（内联时长 2.4s） | [Freesound 来源页](https://freesound.org/people/krnash/sounds/389811/) |
| `door_slam_interior` | 微动静：室内关门声 | Freesound - InteriorDoorSlam.wav by jmdh | jmdh / #136537 | CC0 | 0.0s + 1.7s（内联时长 1.7s） | [Freesound 来源页](https://freesound.org/people/jmdh/sounds/136537/) |
| `cup_saucer` | 微动静：杯碟碰撞（物件被动过痕迹） | Freesound - Cup and Saucer 2.wav by bowlingballout | bowlingballout / #568758 | CC0 | 0.0s + 0.7s（内联时长 0.7s） | [Freesound 来源页](https://freesound.org/people/bowlingballout/sounds/568758/) |
| `cup_tap` | 微动静：杯子轻磕声 | Freesound - cup_01.wav by Nightflame | Nightflame / #368614 | CC0 | 0.0s + 0.5s（内联时长 0.5s） | [Freesound 来源页](https://freesound.org/people/Nightflame/sounds/368614/) |
| `chair_drag` | 微动静：拖椅子摩擦地板声 A | Freesound - chair dragged.wav by jar jar vince | jar jar vince / #186437 | CC0 | 0.0s + 2.8s（内联时长 2.8s） | [Freesound 来源页](https://freesound.org/people/jar%20jar%20vince/sounds/186437/) |
| `chair_drag2` | 微动静：拖椅子摩擦地板声 B | Freesound - Kids chair against floor_less drag.wav by tlcolbe | tlcolbe / #406705 | CC0 | 0.0s + 2.0s（内联时长 2s） | [Freesound 来源页](https://freesound.org/people/tlcolbe/sounds/406705/) |
| `drawer_move` | 微动静：抽屉推拉声 | Freesound - Drawer Open,Close.m4a by thebeigee | thebeigee / #530825 | CC0 | 0.0s + 2.2s（内联时长 2.2s） | [Freesound 来源页](https://freesound.org/people/thebeigee/sounds/530825/) |
| `drawer_short` | 微动静：短促抽屉响动 | Freesound - Opening/closing a wooden drawer by fleurescence | fleurescence / #573161 | CC0 | 0.0s + 0.5s（内联时长 0.5s） | [Freesound 来源页](https://freesound.org/people/fleurescence/sounds/573161/) |
| `metal_hit` | 微动静/倒计时：金属敲击声 | Freesound - hit - metallic 01.wav by Anthousai | Anthousai / #406562 | CC0 | 0.0s + 0.68s（内联时长 0.68s） | [Freesound 来源页](https://freesound.org/people/Anthousai/sounds/406562/) |
| `metal_multi` | 微动静：连续金属敲击 | Freesound - metal-multi-hits.mp3 by lesaucisson | lesaucisson / #585258 | CC0 | 0.0s + 1.8s（内联时长 1.8s） | [Freesound 来源页](https://freesound.org/people/lesaucisson/sounds/585258/) |
| `keys_jingle` | 微动静/偷钥匙：钥匙串晃动声 | Freesound - KeysJingling.wav by voiceofgup | voiceofgup / #166007 | CC0 | 0.0s + 3.2s（内联时长 3.2s） | [Freesound 来源页](https://freesound.org/people/voiceofgup/sounds/166007/) |
| `key_jingle_short` | 微动静/偷钥匙：短促钥匙碰撞声 | Freesound - KeyJingle.aif by timgormly | timgormly / #145383 | CC0 | 0.0s + 2.0s（内联时长 2s） | [Freesound 来源页](https://freesound.org/people/timgormly/sounds/145383/) |
| `whisper_four` | 微动静/关键时刻：四重叠耳语（重击事件） | Freesound - Four_Voices_Whispering_6_wEcho.wav by geoneo0 | geoneo0 / #193818 | CC0 | 4.0s + 5.5s（内联时长 5.5s） | [Freesound 来源页](https://freesound.org/people/geoneo0/sounds/193818/) |
| `whisper_creepy` | 灵异事件/微动静：阴森耳语 | Freesound - Creepy Whispering by RaspberryTickle | RaspberryTickle / #234044 | CC0 | 1.0s + 3.0s（内联时长 3s） | [Freesound 来源页](https://freesound.org/people/RaspberryTickle/sounds/234044/) |
| `wind_interior` | 环境层：室内穿堂风底声 | Freesound - Wind, interior, very slow howling, window, winter, cold, 10.mp3 by TRP | TRP / #576970 | CC0 | 8.0s + 8.0s（内联时长 8s） | [Freesound 来源页](https://freesound.org/people/TRP/sounds/576970/) |
| `geiger_burst` | 探测仪：盖革计数器密集爆音段 | Freesound - civil defense geiger counter_lionel electronic labs model 6b.wav by parabolix | parabolix / #417424 | CC0 | 2.0s + 2.4s（内联时长 2.4s） | [Freesound 来源页](https://freesound.org/people/parabolix/sounds/417424/) |
| `geiger_click1` | 探测仪：单次真实盖革管咔哒声 1（按距离改变间隔） | Freesound - civil defense geiger counter_lionel electronic labs model 6b.wav by parabolix（单发硬件咔哒声截取） | parabolix / #417424 | CC0 | 单发脉冲截取（约 53ms）（内联时长 0.053s） | [Freesound 来源页](https://freesound.org/people/parabolix/sounds/417424/) |
| `geiger_click2` | 探测仪：单次真实盖革管咔哒声 2 | Freesound - civil defense geiger counter_lionel electronic labs model 6b.wav by parabolix（单发硬件咔哒声截取） | parabolix / #417424 | CC0 | 单发脉冲截取（约 53ms）（内联时长 0.053s） | [Freesound 来源页](https://freesound.org/people/parabolix/sounds/417424/) |
| `geiger_click3` | 探测仪：单次真实盖革管咔哒声 3 | Freesound - civil defense geiger counter_lionel electronic labs model 6b.wav by parabolix（单发硬件咔哒声截取） | parabolix / #417424 | CC0 | 单发脉冲截取（约 53ms）（内联时长 0.053s） | [Freesound 来源页](https://freesound.org/people/parabolix/sounds/417424/) |

## 3. 游戏内查看与可追溯性

- 游戏内按 `Tab`，左页下方展开「素材来源与许可」，可查看 20 项图像与 31 项音频。
- 浏览器控制台执行 `window.__rain.assetCredits` 可直接读取 `image` 与 `audio` 两份完整机器可读来源对象（含标题、作者、许可、URL、尺寸/裁切参数）。
- 再生成脚本：`scripts/prepare_assets.py`（读取工作区外调研素材目录，输出 `src/generated/imageAssets.js` 与 `src/generated/audioClips.js`）。
## 4. 雨夜主菜单与表面细节

| 文件 | 用途 | 来源与作者 | 许可 |
| --- | --- | --- | --- |
| `src/art/courtyard.webp` | 1672 × 941 雨夜院落主菜单背景，画面中的灯只属于静态封面 | OpenAI Codex 使用 ImageGen 为本项目原创生成 | 项目自有原创素材 |
| `src/art/lime.webp` | 1254 × 1254 旧灰泥，为楼内外墙面、台阶、木器、织物和旧漆提供表面变化 | OpenAI Codex 使用 ImageGen 为本项目原创生成 | 项目自有原创素材 |

两张图由原始 PNG 等尺寸编码为 WebP。仓库中的 WebP 是构建输入，`scripts/prepare_assets.py` 的 `check_front_art()` 校验文件，`src/noir.js` 登记来源，`build.mjs` 用 esbuild 的 dataurl 加载器内联。无需额外下载资源。

足印遮罩由 `src/landingTrace.js` 运行时用 Canvas 原创绘制。足音复用已登记的 CC0 录音 `step_wood_single`，没有新增音频。

雨夜实景的瓷砖、雨渍、粗糙度变化与接触阴影由 `src/wetNight.js` 计算。铁门格栅、树叶和明线管由几何代码建模，雨丝和水面复用原有渲染流程。以上均为本项目原创程序效果（OpenAI Codex），复用已登记纹理，无新增媒体文件。
