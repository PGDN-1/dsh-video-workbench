# MiniMax H3 Studio × 视频工作台

本地部署、工作流、LoRA 与 DSH 视频工作台集成的完整操作手册。所有推理服务只监听 `127.0.0.1`，参考图、源视频和生成结果不会上传到云端，也不依赖云端视频 API。**唯一的联网文本例外**：Viggle 模式下若输入中文且正向提示词为空，H3 Studio 会把这段文字发给 MyMemory 免费翻译接口转成英文；不想发送文字时，填好英文提示词或保持离线即可。其余四种模式、本地 LoRA、提示词导演与超分/补帧均在本机完成。

---

## 1. 参考机器与版本选择（已在 8 GB 显存 + 16 GB 内存实机验证）

| 项目 | 本机情况 | 采用方案 |
|---|---|---|
| CPU / 内存 | i9-14900HX / 16 GB | 只跑 ComfyUI 推理，不加载训练框架；生成期间关闭游戏、剪辑软件和大型浏览器标签 |
| 显卡 | RTX 5070 Laptop 8 GB（实测可用显存约 7.9 GB） | ComfyUI 0.49.0 + PyTorch 2.14.1 + CUDA 13.0，已能识别 `cuda:0` |
| 显存策略 | 8 GB 不足以容纳全精度大模型 | 两条路线：① **Tela 0.6.1** INT4 FL2VA/Ref2VA + Pika 6 步，显式 `vram_budget=8gb`；② **精修 GGUF**：`FL2VA Q3_K_M`（约 7.4 GB）+ `Ref2VA Q3_K_M`（约 8.5 GB）+ FP8 文本编码器，VAE 为 FP16/FP32；另备 Tela Viggle Swap INT8 用于视频换人，同一时间只跑一个重任务 |
| 底模与工作流 | Tela 节点与官方 `MiniMax-H3` 节点均已注册 | 极速：Tela `MieTelaRuntimeSettingsV2` + FL2VA/Ref2VA 采样图；精修：`CCTechClipProjLoader` / `CCTechDualVAELoader` / `MiniMaxH3ImageToVideo` / `MiniMaxH3ReferenceToVideo`；写实超分：ComfyUI `RelayVSR 2×` |
| 加速 | 8 GB 显存需要低步数 | Tela：Pika 6 步；精修：官方 8 步 FL2V Turbo、4 步 Ref2V Turbo，显式选其他 LoRA 时自动叠加对应 Turbo |
| 超分 / 补帧 | H3 内置 RelayVSR；工作台内置 Real-ESRGAN + RIFE | H3：`RelayVSR 2×`（约 5.16 GB 主模型已就绪）；工作台：`realesr-animevideov3` 2x、`realesrgan-x4plus` 写实 4x、`realesrgan-x4plus-anime` 4x；补帧 RIFE v4.6 2x |

**结论：这是适配 8 GB 显存笔记本的“可运行本地版本”，不是数据中心满血精度版。** 日常默认“自动选择”会在 5–10 秒、最高 720p 且不使用精修专用 LoRA 时优先走 Tela 极速；需要特定社区 LoRA 时切“精修 · ComfyUI GGUF”。推荐先选“极速试镜 · 768×448”跑通提示词和草稿流程，再上 `1024×576 / 5 秒 / 8 步`；720p、10 秒或多 LoRA 放到最后尝试。高分辨率、多 LoRA、高倍超分更容易触及 16 GB 内存和 8 GB 显存上限。
如果日后更看重速度，`unsloth/MiniMax-H3-GGUF` 还提供约 6.26 GB 的 `Q2_K` FL2VA / Ref2VA 权重，可在 `h3_studio\config.json` 修改 `model_fl2va` / `model_ref2va` 试验；量化更低、细节损失更大，本次默认方案未采用。

---

## 2. 一键启动与停止

1. 在解压/复制后的 `<H3_ROOT>` 目录双击 `启动H3工作台.cmd`（推荐 `%USERPROFILE%\minniH3`）。脚本会按需启动：
   - ComfyUI：`http://127.0.0.1:8188`
   - MiniMax H3 Studio：`http://127.0.0.1:8790/`
   - 已运行的 DSH 不会重复启动；脚本最后提示 DSH 地址。
2. 日常制作从 DSH 进入：打开 DSH 桌面端当前显示的本地 GUI → 左侧 **视频工作台** → 右上角 **“H3 创作台”**。H3 Studio 会以内嵌大窗口打开，也可以点“新窗口打开”。
3. 只做独立测试时，可直接打开 `http://127.0.0.1:8790/`；此入口可以生成、查看草稿和删除草稿，但“导入工作台 / 超分 / 补帧”按钮需要从 DSH 工作台内打开才能一键执行。
4. 结束时双击 `<H3_ROOT>\停止H3工作台.cmd`。它只按 PID 文件停止 H3 Studio 和 ComfyUI，不会关闭 DSH 或浏览器。

命令行等价操作：

```powershell
# 默认布局：%USERPROFILE%\minniH3 为运行时根目录
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$HOME\minniH3\scripts\start-h3.ps1"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$HOME\minniH3\scripts\stop-h3.ps1"
# 直接克隆仓库时，也可以从仓库根目录运行 .\h3-runtime\scripts\start-h3.ps1
```

可移植配置：`start-h3.ps1` 默认在 `%USERPROFILE%\ComfyUI_windows_portable` 查找 ComfyUI、在 `PATH` 查找 `python`；模型默认取 `<H3_ROOT>\models`。需要改盘符时设置 `H3_COMFY_ROOT`、`H3_PYTHON`、`H3_MODEL_DIR`、`H3_ROOT`、`DSH_PORT`、`DSH_H3_DRAFT_DIR`。脚本会把 `config\extra_model_paths.yaml` 中的 `__H3_MODELS_DIR__` 替换为本机模型路径并写到 `logs\extra_model_paths.runtime.yaml`。若 ComfyUI 的嵌入 Python 不在 `python_embeded\python.exe`，请调整布局或修改启动脚本中的 `$ComfyPython`。

启动完成后应看到：

- 页面顶部：`ComfyUI 在线`、模型就绪、`cuda:0 NVIDIA GeForce RTX 5070 Laptop GPU : cudaMallocAsync · 8GB`。
- 五个模式按钮全部可用：文生视频、图生视频、参考生视频、人物替换、视频换人（Viggle）。

---

## 3. 五种创作模式

| 模式 | 输入 | 后端图结构 | 自动 Turbo / 默认 LoRA |
|---|---|---|---|
| 文生视频 T2V | 一句想法或完整英文提示词 | FL2VA 底模；无图片节点 | FL2V Turbo 8 步；不额外加载 LoRA |
| 图生视频 I2V | 1 张首帧图 + 描述 | 同一视频模型，`first_frame` 接入图片，条件采样 | FL2V Turbo 8 步；不额外加载 LoRA |
| 参考生视频 Ref | 1–9 张角色 / 场景参考图 + 描述 | 自动切换 Ref2VA 底模，`MiniMaxH3ReferenceToVideo` 的 `ref_images` | Ref2V Turbo 4 步；默认参考尺寸 `match`（对 8 GB 更稳） |
| 人物替换 Replace | **图 1 = 要保留的人物身份；图 2 = 目标场景 / 原视频画面** + 描述 | Ref2VA + `ref_images` 两张；图 1 固定为身份参考 | Ref2V Turbo 4 步 + 自动加载 `h3_character_swap_v1.5.safetensors`（强度 1.0，`er_sde / normal`，CFG 1，8 步） |
| 视频换人 Viggle | **1 张新角色图 + 1 段源视频**；可选一句新角色/动作想法 | Tela `Tela Viggle Remake Swap`：第一路 `<Video 1>` 作运动/构图/音频参考，第二路 `<Picture 1>` 作新角色参考；0.5 MP 出样（实测 960×544 / 24 fps，默认保留整段节奏） | Viggle Swap INT8 + Qwen3-VL 32B INT4；8 GB 预算，不叠加 Camera/写实等 H3 通用 LoRA |

> 图 1 / 图 2 顺序就是人物替换的语义。建议先用单人、清晰的半身或正面图片测试；多人、遮挡、极小脸和大幅动作会增加身份漂移风险。

### 视频换人（Viggle）怎么用

1. 选 **视频换人**，上传 1 张新角色正面/半身图和 1 段 mp4/mov/webm（建议先用 3–5 秒、单人、无遮挡、24 fps 的源片）。
2. 在“你想生成什么？”写清**新角色长什么样、穿什么、在做什么**，例如“一位深棕色长卷发女子穿着红色高领上衣，坐在面馆桌前低头微笑，然后抬眼看橘猫”。这里描述的是**目标成片**，不是给源视频下命令。
3. 正向提示词留空时点“开始生成”，H3 会自动把想法写成 Viggle 六段式（subject definitions / summary / retention analysis / detailed description / overall soundscape / non-diegetic music）。中文想法会先自动译为英文（MyMemory，需联网，最多 450 字节/段），再套模板；结果里的正向提示词可手动改。**实测：具体英文六段式能稳定整体更换人物、发型和服装；短英文空模板或未翻译的中文模板会保留原人物。**
4. 先用 `0.5 MP`、`0 = 自动整段`、帧数留 0；H3 默认输出 24 fps、保留源片节奏。`源帧数`、`参考图尺寸`和 `Pins` 可在高级区调整；Pins 用 `0:图片#1` 这种格式，只在需要固定某些帧外观时填。
5. 首次输出后检查草稿：身份是否全程稳定、手部与遮挡处是否合理；满意再导入工作台做 `RelayVSR 2×` 或 RIFE 补帧。Viggle 本身不改采样种子，复杂转场、遮挡、多人镜头可能需要缩短片段或换更清晰的参考图。

### 一键写提示词

左侧“你想生成什么？”里用中文写大意即可，例如：

> 记录一只白色小猫在雨后的江南巷子里踩水跑过，青石板反光，镜头低角度跟拍，电影感。

- 点 **只生成提示词**：除 Viggle 的中文→英文机翻外，其余为离线、确定性本地规则，不需要 API Key。`h3_studio/prompt_director.py` 会从想法里提取运镜、光线、风格、动作和环境声关键词，生成英文制作提示词、负面词和中文提示。
- 点 **AI 写提示词**：先走本地提示词导演；若 `h3_studio/config.json` 里配置了 OpenAI 兼容 LLM（`llm.enabled: true`、`endpoint`、`model`、`api_key`），再把初稿交给它润色；未配置时同样在本地完成，不报错。
- 生成前可直接修改正向 / 负面提示词；点“开始生成”不会覆盖你手动改过的文本。若刚由“AI 写提示词”填入、之后改了剧情或模式，则提交时按新设置重写；手动改过的文本优先。
- **提示词空稿防护（2026-12-28 修复）**：没有剧情时不再用通用占位词顶替；旧版 `User intent (Chinese): .` 空稿会被识别并重建或拦截。文生视频的中文剧情现在放在提示词开头，并明确要求普通话对白与口型同步；约 5 秒的 Tela 单镜头仍装不下多轮对白，长剧本请拆成多段，或切更长时长/精修模式再试。
- “无审查模式”开关默认开启：只移除“censorship / censor bar”等审查型负面词，并在提示词中保留你写明的动作与镜头意图；它是提示词层开关，不修改模型权重，也不会绕过任何硬件限制。

### 草稿与工作台后处理

生成任务按队列顺序执行。完成后：

1. 右侧“草稿箱”出现带首帧、尺寸、LoRA、耗时和视频预览的卡片。
2. 点 **导入工作台**：H3 调用 DSH 工作台已有的本地导入接口，把视频放进工作台成片草稿。
3. 也可以直接点 **超分**、**补帧**、**超分 + 补帧**：H3 先生成 / 导入草稿，再调用工作台现有超分 / RIFE 管线；结果仍保存在工作台草稿中。
4. 点 **删除** 会同时清理 H3 草稿记录与本地工作台文件，不删除工作台里已另存的其他成片。

注意：在 8 GB 显存上，超分 / 补帧与 H3 推理共用同一块 GPU，若工作台正在跑其他任务，请排队等待；`1080p + 4x + RIFE` 的资源消耗明显高于 576p 预览。

---

## 4. 本地 LoRA 配置

LoRA 清单在 `<H3_ROOT>\h3_studio\lora_catalog.json`，下载脚本在 `<H3_ROOT>\scripts\download-loras.ps1`（默认输出到 `<H3_ROOT>\models\loras`，可用 `-Root` 或 `H3_ROOT` 覆盖）。页面只显示磁盘上已经可用的 LoRA，并标注大小、触发词、建议强度、适用模式与来源。模型与 LoRA 权重不随仓库分发，下载脚本中的 hf-mirror 地址可按网络情况替换为 Hugging Face 官方地址。

| 本地文件 | 用途 | 建议强度 | 模式 | 触发 / 备注 |
|---|---|---:|---|---|
| `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors` | 官方 FL2V 8 步 Turbo | 1.0 | T2V/I2V | 自动使用 |
| `minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors` | 官方 Ref2V 4 步 Turbo | 1.0 | Ref/Replace | 自动使用 |
| `h3_character_swap_v1.5.safetensors` | 实验性人物替换适配器 | 1.0 | Ref/Replace | 人物替换自动使用；`er_sde / normal`，8 步，CFG 1 |
| `h3-realism-people-t2v-i2v-r2v.safetensors` | 写实皮肤、眼神、手部与人群 | 0.6–0.8（默认 0.8） | 全部 | 触发词 `r34l1sm` 放最前 |
| `camera_motion_h3_lora_v1_3000_pruned.safetensors` | 可控运镜 | 0.8–1.0（默认 0.9） | T2V/I2V | 触发词 `camera motion` 必须放最开头 |
| `minimax_h3_motion_adapter_pilot_r16.safetensors` | 高速运动防抖动、防增生 | 0.75–0.85（默认 0.8） | 全部 | 轻量动作适配器 |
| `wushu_spatial_physics_clean_3000_pruned.safetensors` | 重量、惯性、空间与碰撞 | 0.8–1.0（默认 0.9） | T2V/I2V | 适合运动、液体、动作镜头 |
| `Astro_nsfw.safetensors` | 成人向人体动作 / 解剖一致性 | 0.8–1.0（默认 0.85） | 全部 | RunningHub 作者页；无固定触发词；本地文件名避免空格以便 aria2 稳定续传 |
| `H3_Singularity_V3_Enhance_R32_BF16.safetensors` | 画质 / 细节增强（社区增强 LoRA） | 0.7–0.9 | 全部 | 来自 `t8star/Minimax-h3_Singularity_V3_Loras`；先下载校验后启用 |
| `AfterMidnight_ref2va_h3_sexytime_rank64-v1.2.safetensors` | Ref2VA 成人向风格 LoRA | 0.7–0.9 | Ref/Replace | 社区建议 `euler` + `beta`；需 Ref2VA 底模 |

选择具体 LoRA 时，页面会自动：

- 应用该 LoRA 的推荐采样器 / 调度器 / 步数 / 强度，并弹提示；
- 在对应底模上再串一个 LoraLoader（模型链）；
- 提示词缺失触发词时，自动把触发词补到最前面。

没有原生对应底模的跨架构 LoRA 不保证有效：例如这是 Ref2VA 专用权重时，请切到参考生视频 / 人物替换模式使用。**LoRA 只在 `models\loras` 中文件大小达到目录的 `min_mb` 后才会出现在页面中**；下载中的半成品不会误加载。

> **Viggle 与 Tela 的 LoRA 边界**：上表的社区/成人向 LoRA 由“精修 · ComfyUI GGUF”链路加载；Tela 极速使用内置 Pika FL2VA/Ref2VA LoRA，Viggle 使用专用 Remake Swap 权重。两者都不应叠加 Camera Motion、Realism、Astro、AfterMidnight 等通用 LoRA；视频换人时要换风格或服装，请直接写进角色图与六段式描述。

### 无审查 / 成人向能力说明

- 全部推理在本机完成，没有云端内容审核；本地提示词导演不会做价值判断或主动添加审查负面词。
- “无审查模式”是提示词层开关；真正影响动作、人体表现和风格的仍是底模与 LoRA 权重，底模自带的对齐习惯无法靠开关取消。
- 已配置成人向 LoRA 入口：**Astro** 与 **AfterMidnight**。先看第 4 节强度和采样要求；不同 LoRA 叠加会线性增加显存与风格冲突风险，建议一次只选一个主要 LoRA，人物替换自动 LoRA 除外。
- 模型和 LoRA 的许可、再分发与使用范围由各自上游仓库决定；本手册只描述本地技术集成。

---

## 5. 推荐参数与稳定性守则

| 场景 | 建议参数 |
|---|---|
| 快速试镜（8 GB 优先） | 预设“极速试镜 · 768×448”，5 秒，8 步（Ref 默认 4 步），CFG 1.0，`res_multistep / simple`，随机种子 |
| Tela 极速抽卡 | 引擎“自动”或“Tela 极速”，`5 秒`、Tela 6 步，显式 8 GB 预算；先把剧本/首帧跑顺，再用“精修”或工作台放大 |
| 视频换人 Viggle | 0.5 MP，帧数 `0`（按源帧数向下对齐到 17n+5；24 fps 的 5 秒片为 124 帧）；新角色图清晰正面、源片 3–5 秒单人；写具体英文六段式，先出样再 `RelayVSR 2×`/补帧 |
| 正式预览 | 16:9 `1024×576`，5 秒，8 步（Ref 默认 4 步）；在试镜确认构图和提示词后再切换 |
| 人像写实 | Realism 0.6–0.8 + 试镜或 576p，提示词 `r34l1sm` 开头 |
| 运镜 | Camera Motion 0.9，`camera motion` 开头 + 清楚写“推/拉/环绕/俯拍” |
| 高速运动 / 物理 | Motion Adapter 0.8 或 Spatial & Physics 0.9；先单 LoRA |
| 人物替换 | Ref2VA + Character Swap 1.0 + `er_sde / normal` + 8 步 + CFG 1；2 张参考图；图 1=人物 |
| 参考图尺寸 | 默认 `match`；身份细节丢失时才试 `max`，8 GB 显存不保证 9 张图都稳 |
| 写实超分 | 工作台里手动选 `x4plus` 的 4x（仅最终成片使用）；快速预览用 animevideov3 2x |
| 补帧 | RIFE v4.6 2x，先出片再补帧；避免与 4x 超分同时开启 |

排障速查：

- **页面显示离线**：运行 `scripts\start-h3.ps1`，确认 8188 和 8790 都在监听；查看 `logs\comfyui.err.log` 与 `logs\h3-studio.err.log`。
- **生成时显存不足 / 系统卡顿**：关闭其他大程序；切到“极速试镜 · 768×448 / 5 秒 / 8 步”；仍紧张就减少同时任务和额外 LoRA，不要自行把 Turbo 降到 8 步以下；不要同时用 HD 预设、额外大 LoRA 和超分；让工作台与 H3 任务串行。
- **某个 LoRA 不出现**：它还没下载完成或没有达到 `min_mb`。重跑 `powershell -File scripts\download-loras.ps1`，或查看 `logs\download-loras.log`。
- **模型缺失**：运行 `powershell -File scripts\download-models.ps1` 修复；也可在页面 `/api/health` 的 `missing` 中看到具体文件。
- **生成失败**：草稿箱会显示错误；也可查 `http://127.0.0.1:8790/api/health` 和 `logs\comfyui.err.log`。
- **16 GB 内存吃紧**：确保系统分页文件由 Windows 自动管理（系统盘与模型盘预留 20 GB 以上余量），并关闭带硬件加速的浏览器标签、录屏和剪辑软件；不要同时运行 SDXL / 其他 ComfyUI 大模型。

---

## 6. 目录与架构

```text
<H3_ROOT>\                               # 推荐 %USERPROFILE%\minniH3
├─ 启动H3工作台.cmd / 停止H3工作台.cmd   # 推荐入口
├─ README.md                              # 操作手册、排障与实测记录
├─ config\extra_model_paths.yaml        # 模型路径模板；启动时解析到 logs\extra_model_paths.runtime.yaml
├─ h3_studio\
│  ├─ server.py                          # H3 Studio API + ComfyUI 调度 + 草稿/后处理桥
│  ├─ prompt_director.py                 # 离线提示词导演；Viggle 中文想法自动机翻
│  ├─ lora_catalog.json                  # LoRA 元数据、推荐强度/采样、触发词
│  ├─ validate_workflows.py              # 20+ 组合实时 Schema 校验
│  └─ static\index.html / style.css / app.js
├─ models\
│  ├─ diffusion_models\MiniMax-H3-FL2VA-Pruned-Q3_K_M.gguf
│  ├─ diffusion_models\MiniMax-H3-Ref2VA-Pruned-Q3_K_M.gguf
│  ├─ diffusion_models\MiniMax-H3\tela-*.safetensors       # Tela FL2VA/Ref2VA INT4
│  ├─ diffusion_models\MiniMax-H3\viggle_remake_swap_pruned_int8_convrot.safetensors
│  ├─ diffusion_models\RelayVSR\relayvsr_x2_lightx2v_int8_convrot.safetensors
│  ├─ text_encoders\qwen3vl_4b_fp8_scaled.safetensors
│  ├─ clip_projections\mmh3-4b-ClipProj-v3-mlp.safetensors
│  ├─ vae\minimax_h3_video_vae_fp16.safetensors
│  ├─ vae\minimax_h3_audio_vae_fp32.safetensors
│  ├─ vae\RelayVSR\relayvsr_flash_vae_x2_fp32.safetensors
│  └─ loras\                              # Turbo + 社区 / 成人向 LoRA
├─ drafts\                               # H3 生成草稿视频与元数据
├─ logs\                                 # 启动、下载、PID 与验证日志
└─ scripts\
   ├─ start-h3.ps1 / stop-h3.ps1
   ├─ download-models.ps1 / download-loras.ps1
   └─ download-tela-models.ps1 / download-all-parallel.ps1
```

DSH 视频工作台推荐放在 `%USERPROFILE%\VideoWorkbench\dsh-video-workbench`。本次对它的集成点：

- `server.js` 已有 `/api/video-workbench/h3/*` 反向代理（带本地鉴权，只转发到 `127.0.0.1:8790`），新增草稿导入 / 超分 / 补帧完成后仍走工作台原有队列与草稿存储；
- `client.js` 的“H3 创作台”入口以内嵌 iframe 打开 `/api/video-workbench/h3/`；
- H3 页面全部用相对路径，所以 iframe 内自动请求 `/api/video-workbench/h3/api/...`，独立打开则请求 `http://127.0.0.1:8790/api/...`；
- 生成完成的本地视频路径交给工作台现有导入接口，超分 / 补帧沿用工作台现有模型与任务队列，不复制第二套超分管线。

---

## 7. 本地 API（排查或二次开发）

H3 Studio（`http://127.0.0.1:8790`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | ComfyUI / GPU / 模型 / LoRA / 模式就绪状态 |
| GET | `/api/presets` | 预设、采样器、调度器、模式、LoRA 目录 |
| POST | `/api/prompt/enhance` | 本地提示词导演；可选 LLM 润色 |
| POST | `/api/generate` | 构建工作流并提交 ComfyUI 队列；返回草稿 ID |
| POST | `/api/upload` | 上传参考图到 ComfyUI `input` 与 H3 草稿目录 |
| POST | `/api/upload-video` | 上传源视频（mp4/mov/mkv/webm/m4v/avi，≤400 MB）并探测帧率/帧数/音轨；Viggle 使用，超过 60 秒会提示先切短 |
| GET | `/api/uploads/<name>` | 查看已上传的参考视频（支持 Range） |
| GET | `/api/drafts`、`/api/drafts/<id>` | 查询草稿列表 / 单个状态 |
| GET | `/api/drafts/<id>/video` | 播放视频（支持 Range） |
| POST | `/api/drafts/<id>/import-draft` | 导入 DSH 工作台；`options` 可带 `superRes` / `interpolate` |
| POST | `/api/drafts/<id>/retry` | 重试失败任务 |
| DELETE | `/api/drafts/<id>` | 删除草稿及文件 |

经 DSH 工作台访问时路径前加 `/api/video-workbench/h3`，例如 `GET /api/video-workbench/h3/api/health`，由 DSH 现有登录态保护。

---

## 8. 验证与自测

公开仓库只包含可部署的运行代码，不包含作者机器上的私有 UI/端到端测试脚本、截图或日志。可按以下步骤自检：

```powershell
# 1) 工作流结构校验（模型未下完时只提示缺失；全部就绪后 --strict-loras 应为 0 error）
python "$HOME\minniH3\h3_studio\validate_workflows.py" --strict-loras

# 2) 服务健康检查：mode_status 各模式 ready、missing 为空、GPU 为 cuda
Invoke-RestMethod http://127.0.0.1:8790/api/health

# 3) 用 H3 创作台生成一条 5 秒样片；确认草稿箱出现视频后，在工作台试一次导入与 RelayVSR 2× 或补帧
```

作者在本机实测的耗时与成片见根目录展示区。模型加载、显存换出与 Windows 分页文件都会显著影响耗时，其他机器不应按同一秒数预期。

---

## 9. 上游项目与模型来源

- MiniMax 官方 H3 仓库：<https://github.com/MiniMax-AI/MiniMax-H3>
- ComfyUI 运行目录：默认 `%USERPROFILE%\ComfyUI_windows_portable\ComfyUI`（可用 `H3_COMFY_ROOT` 指向 portable 根目录）；需要安装 `ComfyUI-CCTech-ClipProj`（ClipProj / 双 VAE / H3 采样节点）与 `ComfyUI-GGUF`（GGUF 底模加载）。H3 相关节点的实时定义可用 `GET http://127.0.0.1:8188/object_info` 查看。
- `Lovely-Xuan/awesome-minimax-h3`（LoRA、加速与工作流索引）：<https://github.com/Lovely-Xuan/awesome-minimax-h3>
- 官方 Turbo LoRA：<https://huggingface.co/MiniMaxAI/MiniMax-H3-FL2V-Turbo-LoRA>、<https://huggingface.co/MiniMaxAI/MiniMax-H3-Ref2V-Turbo-LoRA>
- 写实人像：<https://huggingface.co/fal/MiniMax-H3-Realism-People-LoRA>
- 运动适配器：<https://huggingface.co/MATLOWAI/MiniMax-H3-Motion-Adapter>
- 空间物理：<https://huggingface.co/Jojocodex/minimax-h3-spatial-physics-lora>
- 运镜控制：<https://huggingface.co/Jojocodex/minimax-h3-Camera-Motion-lora>
- 人物替换：<https://huggingface.co/akatz-ai/MiniMax-H3-Character-Swap-LoRA>
- Tela 0.6.1（含 Pika、Viggle Remake 与 RelayVSR 节点/示例工作流）：<https://github.com/sfumato-ai/tela>
- Viggle Remake Swap INT8 与 Tela 系列权重：<https://huggingface.co/sfumato-ai>；原生 H3 及社区 LoRA 来源见上
- Astro NSFW：<https://huggingface.co/RunningHubAI/rh-minimax-h3-astro-nsfw-lora>
- Singularity V3：<https://huggingface.co/t8star/Minimax-h3_Singularity_V3_Loras>
- AfterMidnight NSFW：<https://huggingface.co/SexGod1979/AfterMidnight-MiniMax-H3-NSFW>
- DSH 视频工作台插件：`%USERPROFILE%\VideoWorkbench\dsh-video-workbench`（本仓库 `dsh-video-workbench/` 目录）；H3 集成沿用其草稿、导入、超分、RIFE 队列与本地鉴权。

---

## 10. 最小日常流程

1. 双击 `<H3_ROOT>\启动H3工作台.cmd`。
2. 打开 DSH → 视频工作台 → H3 创作台。
3. 选模式（文生 / 图生 / 参考 / 人物替换 / 视频换人），写一句想法，点“只生成提示词”复核；视频换人另上传角色图和源视频，想法要写目标成片里新角色的外观与动作。
4. 选引擎（默认自动）、画幅、时长、LoRA（Viggle 不叠加通用 LoRA），点“开始生成”。
5. 草稿箱出现成片后，先看预览；满意再点“导入工作台”，按需点“超分 / 补帧 / 超分+补帧”。
6. 关闭程序时双击 `<H3_ROOT>\停止H3工作台.cmd`。

---

## 11. 开发机实测记录（2026-12-28，RTX 5070 Laptop 8 GB + 16 GB RAM）

- **服务与模型**：ComfyUI `:8188`、H3 Studio `:8790` 在线；五个模式全部就绪；质量 GGUF、Tela、Viggle Swap、RelayVSR 四个引擎全部就绪。
- **工作流校验**：`All 32 workflows passed live schema validation.`（退出码 0）。
- **Viggle 换人实测**（角色参考为红裙深发女性、源片为面馆橘猫，输出 `960×544 / 24 fps / 124 帧 / 5.17 s`）：
  - 中文想法留空提示词、未翻译（旧行为）：`j_20261228_224224_0ecd87` → 草稿 `d_20261228_224444_3420a2`，**未换人**（保留原人物），只保留为反例；
  - 同一想法写成英文后：`j_20261228_224531_a76a0a` → 草稿 `d_20261228_224747_19b349`，**换人成功**，发型、红色高领上衣、面部连续，场景/动作/猫保留；
  - 最终版中文想法（空提示词，后端 MyMemory 自动译英）：`j_20261228_224908_c2e7f9` → 草稿 `d_20261228_225124_2997e3`，**换人成功**；抽帧对照 `tests\viggle\zh_translated_out_contact.jpg`。
- **浏览器回归**：`tests\viggle_ui_test.js` 通过（真实健康检查/上传/Range 预览/自动英译六段式/mock 提交/手机 390 px 无横向溢出，0 console error）；`tests\ui_test.js` 通过（桌面/手机）。
- **工作台集成**：`/api/video-workbench/h3/*` 代理、iframe 创作台、草稿导入工作台、超分/补帧管线已接通；H3 成片可在工作台草稿箱查看并选择是否后处理。
- **提示词修复回归（2026-12-28）**：`tests\prompt_guard_test.py` 三项拦截/生成检查通过；`tests\prompt_ui_repro.js` 三项浏览器场景通过（自动稿标记 `auto`，后改想法触发重写，手改稿标记 `manual` 并保留）。真实 T2V 回归 `j_20261228_231823_0b777b` → 草稿 `d_20261228_232033_325e4d`（960×544、124 帧、5.17 s、H.264 + AAC 立体声）：用“旧占位稿 + 新中文剧情”提交，后端重建提示词；抽帧 `tests\promptfix_contact.jpg` 可见宿舍、紫肤灭霸、床上的火箭浣熊与中文对白字幕，另有音轨。对白自然度与口型仍建议直接播放草稿确认；5.17 秒内塞入整段多轮台词属于超出时长的压缩测试，正式创作请拆段。
- **权重与素材**：全功能模型与下载缓存超过 100 GB，不随仓库分发；部署时由用户从上游自行下载。测试草稿与日志由作者本机保留，不属于开源仓库内容；公开仓库的 `showcase\` 仅放两条已脱敏、可公开的实测成片及预览图。
