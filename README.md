<h1 align="center">MiniMax H3 × DSH 视频工作台</h1>

<h2 align="center">✅ 8 GB 显存 + 16 GB 内存，本地也能出片</h2>

<p align="center"><strong>已在 Windows · i9-14900HX · RTX 5070 Laptop 8 GB VRAM · 16 GB RAM 实机跑通<br>文生视频 / 图生视频 / 人物替换 / 视频换人 / 超分补帧</strong></p>

> [!IMPORTANT]
> **适配条件（只承诺以下实机范围）**：本项目不是“任意 8 GB 显卡一键满血”的承诺。已在 **Windows x64 + NVIDIA CUDA GPU（RTX 5070 Laptop 8 GB，实测可用显存约 7.9 GB）+ 16 GB 内存 + i9-14900HX** 上真实出片。8 GB 显存属于**预览档**：推荐 5 秒左右、`768×448`–`1024×576`、Tela INT4 六步或 GGUF 八步的短镜头；更长、更高分辨率、多 LoRA 同时叠加可能显存/内存不足。16 GB 内存请开启系统自动分页文件，并在生成时关闭游戏、剪辑软件和占内存的浏览器标签。若希望更稳定的高质量、长片或多角色创作，建议 12–16 GB 显存以上；其他硬件需自行调整预算与量化档位，不保证同样速度或成功率。
>
> **现状说明**：8 GB 下 T2V/I2V 成片可用，Viggle 英文六段式换人可整体替换人物；但单镜头很短、中文对白音色与口型仍是预览档，尚未接入参考音色克隆。Tela INT4 的 Pika 路线与原生 GGUF 精修路线并存，按速度和精度取舍。

一个本地优先的 AI 视频创作台：在 **DeepSeek Harness（DSH）** 左侧栏的「视频工作台」里，打开内嵌的「H3 创作台」，完成 **写想法 → 自动生成提示词 → 选模式与 LoRA → 生成 → 草稿箱 → 决定是否超分 / 补帧 → 成片入库**。不必手动接 ComfyUI 节点。

---

## 🎬 真机成片（不是宣传图）

两条成片都由本仓库的工作流在作者本机生成。`showcase/` 同时保存完整 MP4、GIF 预览和封面；GIF 为无声预览，**点击画面或下方链接看带音轨的完整 MP4**。

### 成片 1 · 文生视频 T2V：雨后白猫

[![雨后白猫 T2V 动图预览](showcase/01-rain-cat-t2v-preview.gif)](showcase/01-rain-cat-t2v.mp4)

▶ **[播放 / 下载完整 MP4（带音轨）](showcase/01-rain-cat-t2v.mp4)** · 原文件 2.96 MB · SHA-256 `04389C49…CA5AF8E`

| 项目 | 实测结果 |
| --- | --- |
| 生成方式 | 文生视频（T2V），无输入图片 |
| 完成时刻 | 2026-12-28 19:43:24（北京时间 UTC+8） |
| 生成耗时 | **674.66 秒（约 11 分 15 秒）**，含首次模型加载/换页，之后同类任务耗时受系统内存状态影响 |
| 成片规格 | **1024×576 · 24 fps · 124 帧 · 5.17 秒**；H.264 + AAC 32 kHz 立体声；2.96 MB |
| 模型与 LoRA | `MiniMax-H3-FL2VA-Pruned-Q3_K_M.gguf` + `minimax_h3_fl2v_turbo_8step` 官方 Turbo LoRA（强度 1.0）；Qwen3-VL 4B FP8 + ClipProj v3 + H3 音视频 VAE |
| 采样参数 | 8 步 · CFG 1.0 · `res_multistep` / `simple` · seed `20261228`（GGUF 精修路线） |
| 中文想法 | 「记录一只白色小猫在雨后的江南巷子里踩水跑过，青石板反光，镜头低角度跟拍，电影感。」 |
| 观察 | 白猫向镜头跑来，青石板与雨后巷道的纵深、低机位跟拍保持连贯；音轨存在，属模型直出的环境声，未做后期配音 |

### 成片 2 · 图生视频 I2V → RelayVSR 2×：面馆的猫

[![面馆的猫 I2V + RelayVSR 2× 动图预览](showcase/02-noodle-cat-i2v-relayvsr2x-preview.gif)](showcase/02-noodle-cat-i2v-relayvsr2x.mp4)

▶ **[播放 / 下载完整 MP4（带音轨）](showcase/02-noodle-cat-i2v-relayvsr2x.mp4)** · 原文件 3.33 MB · SHA-256 `E4F120E2…79215A2`

| 项目 | 实测结果 |
| --- | --- |
| 生成方式 | 图生视频（I2V），1 张首帧图（由本项目的 T2V 成片抽帧）→ Tela INT4 出 768×448 草稿 → RelayVSR 2× 超分 |
| 完成时刻 | 2026-12-28 22:03:55（北京时间 UTC+8） |
| 生成耗时 | **I2V 115.17 秒（约 1 分 55 秒）+ RelayVSR 2× 12.16 秒**；均为该任务在本机的队列观测值 |
| 最终成片 | **1536×896 · 24 fps · 124 帧 · 5.17 秒**；H.264 + AAC 32 kHz 立体声；3.33 MB |
| 模型与 LoRA | Tela MiniMax-H3 **INT4 FL2VA** + Pika Flex FL2VA v1 BF16；Tela Qwen3-VL 32B INT4；8 GB VRAM budget、one-shot on、RAM auto；RelayVSR `relayvsr_x2_lightx2v_int8_convrot` + Flash VAE x2 |
| 采样参数 | Tela `pika_6` 六步 · CFG 1.0 · seed `20261229` · I2V 目标分辨率 768×448 · 首尾帧参考匹配；超分由 ComfyUI RelayVSR 2× 完成 |
| 中文想法 | 「面馆灯笼下，橘白流浪猫轻轻凑近那碗热汤面，先嗅了嗅，再抬头望向女老板，蒸汽缓缓上升，镜头保持稳定，暖色灯光映在猫毛上。」 |
| 观察 | 红灯笼、雨夜街巷、短发绿衣女老板端碗与橘白猫凑近的构图清楚；RelayVSR 2× 后线条和灯笼细节比 I2V 原草稿更干净。中文环境声并未稳定生成可辨的旁白 |

> 两个成片均由 AI 生成，仅作功能展示，角色与场景为虚构；GIF 是为 README 生成的低码率动图，画质与声音以 MP4 为准。

---

## 它包含什么

```text
┌──────────────────────────── DSH 桌面端 ────────────────────────────┐
│ 左侧栏「视频工作台」                                                │
│   素材库 / 原片对比 / 超分·补帧·滤镜·编码                           │
│       ├── 同源代理 /api/video-workbench/h3/* ────────┐              │
│       └── 弹窗「MiniMax H3 创作台」（iframe，左上角关） │              │
└──────────────────────────────────────────────────────┼──────────────┘
                                                       ▼
                         H3 Studio  http://127.0.0.1:8790
                  提示词导演 · 5 种模式 · LoRA 编排 · 草稿箱
                                                       │
                                                       ▼
                         ComfyUI  http://127.0.0.1:8188
                   FL2VA / Ref2VA / Viggle + RelayVSR + 本地 LoRA
```

| 模块 | 能做什么 |
| --- | --- |
| **文生视频 T2V** | 中文或英文想法 → 提示词导演补写镜头、光线、风格与声音 → GGUF 八步精修或 Tela 六步出片 |
| **图生视频 I2V** | 1 张首帧图 + 动作 / 镜头描述，FL2VA 条件采样 |
| **参考生视频 Ref** | 1–3 张角色或场景参考图，自动切换到 Ref2VA 底模 |
| **人物替换 Replace** | 图 1 固定人物身份、图 2 给目标场景，Ref2VA + Character Swap 适配器 |
| **视频换人 Viggle** | 1 张新角色图 + 1 段源视频，Tela Viggle Remake Swap 保留源片运动与构图；英文六段式提示词效果最佳，中文想法可自动补全为英文六段式（使用 MyMemory 翻译时需联网） |
| **提示词导演** | 本地确定性规则（可选用 OpenAI 兼容接口润色）；空想法拦截；把中文剧情放进开头；55 条运镜模板 / Camera Motion LoRA |
| **LoRA 目录** | 自动 Turbo、写实人像、Camera Motion、Motion Adapter、Spatial Physics、Character Swap，以及用户自备的成人向社区 LoRA；页面只显示磁盘上完整可用的文件，按模式限制组合 |
| **草稿箱与后处理** | 生成完成自动进草稿；一键导入工作台，或直接 RelayVSR 2×、2× 补帧、超分 + 补帧；Super-resolution 与 RIFE 任务走工作台队列 |
| **独立工作台** | Real-ESRGAN 超分、RIFE v4.6 补帧、滤镜调色、1080p/1440p/2160p 输出、H.264/H.265/NVENC 归档 |

### LoRA 与人物替换的边界

- **Tela 极速**已带内置 Pika FL2VA/Ref2VA LoRA；**Viggle**使用专用 Remake Swap INT8，不叠加 Camera/Realism/Astro/AfterMidnight 等通用 LoRA；风格和服装通过角色图与六段式描述控制。
- **GGUF 精修**才加载社区 LoRA 链（如 Realism、Camera、Motion、Spatial Physics、Astro、AfterMidnight）。一次只叠一个主 LoRA 更稳；跨架构 LoRA 不保证有效。
- 无审查模式是本地提示词层处理（移除审查型负面词），不修改底模权重、不绕过硬件上限。模型与 LoRA 自带的对齐习惯、内容边界和许可证由各自上游决定。
- 全部权重不随仓库分发；下载脚本、模型清单、触发词与推荐强度见 [`h3-runtime/README.md`](h3-runtime/README.md) 和 [`h3_studio/lora_catalog.json`](h3-runtime/h3_studio/lora_catalog.json)。

---

## 仓库结构

```text
.
├─ README.md                     # 本页：展示、适配条件、快速开始
├─ LICENSE                       # MIT（仅覆盖本项目原创代码与文档）
├─ NOTICE.md                     # 第三方组件、参考工作流与成片声明
├─ showcase/                     # 两条真机成片的 MP4、GIF 预览、封面
├─ dsh-video-workbench/          # DSH 左侧栏插件（原生 React UI + Node 本地媒体桥）
│  ├─ client.js                  # 三栏工作台 + H3 创作台弹窗（关闭按钮在左上角）
│  ├─ lib/engine.js              # 工具探测、Real-ESRGAN/RIFE/FFmpeg 管线
│  ├─ lib/server.js              # 上传、素材库、任务队列、Range、H3 代理与导入
│  └─ README.md                  # 插件接口、目录、环境变量与限制
└─ h3-runtime/                   # 本地 H3 Studio 源码、配置、下载与启动脚本
   ├─ h3_studio/server.py        # Python 标准库 HTTP 服务 + ComfyUI 编排（T2V/I2V/Ref/Replace/Viggle/RelayVSR）
   ├─ h3_studio/prompt_director.py
   ├─ h3_studio/static/          # 无构建步骤的 H3 前端
   ├─ h3_studio/lora_catalog.json / camera_presets.json
   ├─ config/extra_model_paths.yaml  # 模型路径模板（启动时解析为 runtime yaml）
   ├─ scripts/                   # start / stop / 模型与 LoRA 下载（6 个运行必需脚本）
   ├─ workflows/reference/       # 上游参考工作流（权利归上游）
   └─ README.md                  # 详细部署、五种模式、参数、排错、开发机实测记录
```

---

## 🚀 快速开始（Windows）

> 仓库只包含源码与配置，**不附带** MiniMax H3 等模型权重、ComfyUI / Tela / RelayVSR 节点本体、FFmpeg、Real-ESRGAN、RIFE 或 Tela 运行时。全功能模型/缓存约 100 GB 以上，另需给 ComfyUI、工具、素材与分页文件留空间（建议独立显卡盘并至少预留 40 GB 临时余量）。

### 1. 准备目录（推荐默认布局）

默认路径按当前用户主目录解析，不含作者盘符：运行时 `%USERPROFILE%\minniH3`，插件 `%USERPROFILE%\VideoWorkbench\dsh-video-workbench`，工作台数据 `%USERPROFILE%\VideoWorkbench\data`，后处理工具 `%USERPROFILE%\VideoWorkbench\tools`。

```powershell
$repo   = Join-Path $HOME 'dsh-video-workbench'
$h3     = Join-Path $HOME 'minniH3'
$plugin = Join-Path $HOME 'VideoWorkbench\dsh-video-workbench'
git clone https://github.com/PGDN-1/dsh-video-workbench.git $repo
New-Item -ItemType Directory -Force $h3, (Split-Path $plugin) | Out-Null
Copy-Item (Join-Path $repo 'h3-runtime\*') $h3 -Recurse -Force
Copy-Item (Join-Path $repo 'dsh-video-workbench') $plugin -Recurse -Force
```

### 2. 安装模型与引擎

- **ComfyUI portable + PyTorch CUDA**，默认放在 `%USERPROFILE%\ComfyUI_windows_portable`；如果放在别处，设置 `H3_COMFY_ROOT=<ComfyUI portable 根目录>`。按 [`h3-runtime/README.md`](h3-runtime/README.md) 安装 MiniMax H3 / Tela 0.6.1（Mie-Tela）/ RelayVSR / ClipProj / GGUF 等自定义节点。
- **下载模型**：运行 `h3-runtime\scripts\download-models.ps1`（GGUF 精修）、`download-tela-models.ps1`（Tela INT4/Pika）、`download-loras.ps1`（社区 LoRA）；每个脚本都支持 `-Root` 或 `H3_ROOT`，默认写入 `<H3_ROOT>\models`。脚本里默认是 `hf-mirror.com` 镜像，网络可直连 Hugging Face 时可自行替换 URL。
- **准备工作台后处理工具**（任选，缺少也能先用 H3 生成）：把 `ffmpeg.exe` / `ffprobe.exe` 放到 `%USERPROFILE%\VideoWorkbench\tools\ffmpeg\`；Real-ESRGAN、RIFE ncnn Vulkan 放到 `%USERPROFILE%\VideoWorkbench\tools\upscale\...`，或全部用环境变量覆盖（见 [`dsh-video-workbench/README.md`](dsh-video-workbench/README.md)）。

### 3. 启动 H3 服务

双击 `%USERPROFILE%\minniH3\启动H3工作台.cmd`。脚本按需启动并检查：

```text
ComfyUI      http://127.0.0.1:8188
H3 Studio    http://127.0.0.1:8790
```

停止用 `停止H3工作台.cmd`，只结束这两个服务记录的 PID，不会关掉 DSH 或浏览器。可覆盖的环境变量：`H3_ROOT`、`H3_MODEL_DIR`、`H3_COMFY_ROOT`、`H3_PYTHON`、`TELA_RAM_BUDGET`、`DSH_PORT`、`DSH_H3_DRAFT_DIR`。`start-h3.ps1` 会把模型模板中的 `__H3_MODELS_DIR__` 替换为实际路径并写到 `logs\extra_model_paths.runtime.yaml`，不需要改仓库文件。

### 4. 安装 DSH 插件

在 DSH 中把插件以本地 link 安装（把路径换成本机真实用户路径）：

```text
plugin_manager action=install_bundle target="link:%USERPROFILE%\VideoWorkbench\dsh-video-workbench" enabled=true
```

随后在 DSH 左侧栏打开 **视频工作台** → 右上角 **H3 创作台**。弹窗左上角 `✕` 关闭，右上角「新窗口打开」用于独立访问 `http://127.0.0.1:8790/`。若 DSH 未安装在默认位置，按你的 DSH 实际安装方式链接插件；项目只通过环境变量访问后处理工具，不向系统写入服务。

### 5. 一条典型工作流

1. **选模式**：文生 / 图生 / 参考 / 人物替换 / 视频换人；写清人物、动作、场景、镜头与光线。
2. **写提示词**：点「只生成提示词」或「AI 写提示词」；可直接编辑正向/负向词。Viggle 模式若留空正向词并写中文想法，会自动译成英文并套六段式（会联网发送这段文字到 MyMemory；想完全离线就自行填写英文提示词）。
3. **定参数**：8 GB 先用 `768×448`–`1024×576`、约 5 秒、Tela 6 步或精修 8 步；需要社区 LoRA 时切精修；Viggle 用 0.5 MP、单人清晰参考图、源片先控制在 3–5 秒。
4. **开始生成**，等待任务进入右侧草稿箱；完成后播放并检查身份一致性、画面、对白与环境声。
5. **选后处理**：在草稿卡直接点「导入工作台」「RelayVSR 2×」「2× 补帧」「超分 + 补帧」，或导入后再用 Real-ESRGAN / RIFE / 滤镜 / 目标分辨率精修。每次另存版本，不覆盖原草稿。

---

## 8 GB / 16 GB 稳定参数建议

| 场景 | 本机验证/推荐设置 | 备注 |
| --- | --- | --- |
| 第一轮试镜 | Tela 极速，`768×448`，约 5 秒，6 步，8 GB budget | 最快看到构图与动作，再决定是否精修 |
| 文生视频预览 | Tela 6 步或 GGUF 8 步，`1024×576`，5.17 秒 / 124 帧 | GGUF 成片见展示区，首轮约 11 分钟；Tela 更省显存、画质上限较低 |
| 图生视频 | 1 张清晰首帧，`768×448` 或 `1024×576`，约 5 秒 | 展示区成片为 I2V 768×448 → RelayVSR 2× → 1536×896 |
| 参考 / 人物替换 | Ref2VA + 自动 Ref Turbo / Character Swap，2 张参考图按「图 1 身份、图 2 场景」 | 多人、遮挡、极小脸会增加漂移 |
| 视频换人 Viggle | 单人、正面/半身参考图；源片 3–5 秒、无遮挡、24 fps；0.5 MP + 英文六段式 | 中文想法走机翻后通常能整体换人；短英文空模板可能保留原人物 |
| 后处理 | 先 RelayVSR 2× 或 RIFE 2×，满意后再考虑 Real-ESRGAN 4× | 不要与大型 H3 任务并行抢 8 GB 显存；4× + 高分辨率 + 长片容易 OOM |

**必须知道的限制**

- 8 GB 显存 + 16 GB 内存下 Tela INT4 / GGUF Q3 是量化与资源折中，不是官方满血精度；长镜头一致性、文字、手部和复杂打斗细节有限。不能保证每条提示词都成功，失败草稿可删除后重试或降低长度/分辨率。
- 当前没有内置角色音色固定或声线克隆；5 秒单镜头里塞多轮对白会压缩、音色不稳定或口型不匹配。长剧本请拆段生成，在剪辑软件拼接或后期配音；需要更稳对白建议更高显存或后续接入参考音频。
- 仅支持 Windows x64 的启动/下载脚本（PowerShell 5.1+）；核心 H3 Studio Python 服务为跨平台标准库实现，但 aux 工具和插件以 Windows 路径为主。
- 本机实测时间不代表其他机器；16 GB 内存下关闭其他任务并保证分页文件空间可显著降低卡顿/失败。

---

## 隐私、网络与模型来源

- 推理服务默认只监听 `127.0.0.1`，图片、源视频、草稿与成片不会上传到云端。**唯一联网文本例外**：Viggle 中文想法自动转英文时会把该段提示发到 MyMemory 免费翻译接口；填写英文提示词即可避免。模型/LoRA 下载脚本首次运行会联网访问配置的镜像/HuggingFace；若配置了可选 OpenAI 兼容 LLM 润色，提示词初稿会发送到你配置的服务。
- 仓库不含 API Key、Token、`.env`、账号密码或个人提交邮箱。`h3_studio/config.json` 仅存本机，已被 `.gitignore` 排除；如你在页面配置 LLM 凭据，不要提交该文件。
- 本项目原创的编排、界面、插件与脚本采用 MIT 许可证；**模型权重、LoRA、ComfyUI/Tela/RelayVSR 等上游组件、参考工作流和示例成片各有自身权利与条款**。权重不随仓库分发。上传/公开生成内容前请确认你有权处理对应人物肖像、商标/版权角色与成人内容，并遵守本地法律和平台规则。
- 详细第三方致谢见 [`NOTICE.md`](NOTICE.md) 与 [`h3-runtime/README.md`](h3-runtime/README.md) 第 9 节。

## 进一步阅读

- [`h3-runtime/README.md`](h3-runtime/README.md)：五种模式、Viggle 用法、LoRA 清单与强度、无审查/成人向说明、稳定性守则、排错、开发机实测记录。
- [`dsh-video-workbench/README.md`](dsh-video-workbench/README.md)：插件接口、任务队列、后处理管线、环境变量与限制。
- 许可证：[`LICENSE`](LICENSE)（MIT，原创代码与文档）；[`NOTICE.md`](NOTICE.md)（第三方说明）。
