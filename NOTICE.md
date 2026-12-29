# THIRD-PARTY NOTICES / 第三方组件与素材说明

Copyright (c) 2026 PGDN-1. 本仓库原创的编排代码、界面、插件与脚本以根目录 `LICENSE`（MIT）授权。**MIT 授权不改变、也不覆盖下列第三方软件、权重、工作流或素材的权利归属与许可条款。** 本仓库不重新分发模型权重、运行时或上游源码本体，仅通过文档、下载指引或兼容适配接入。

## AI 模型与适配器（权重不包含在仓库内）

| 组件 | 上游 / 参考位置 | 说明 |
| --- | --- | --- |
| MiniMax H3 系列（FL2VA / Ref2VA / 视频 VAE / 文本编码器等） | [MiniMax-AI/MiniMax-H3](https://github.com/MiniMax-AI/MiniMax-H3) | 视频生成基础模型；权重与输出内容适用上游模型许可及模型卡，不随本项目分发。 |
| Tela（Mie-Tela）运行时与 ComfyUI 节点 | [sfumato-ai/tela](https://github.com/sfumato-ai/tela) | INT4/Pika 极速路线；其运行时、节点和权重按上游条款使用。 |
| Tela 量化权重、Pika Flex FL2VA/Ref2VA LoRA、Viggle Remake Swap 权重 | Hugging Face `sfumato-ai`、`TaoLiveAIGC` 等发布页 | 社区下载脚本仅指向公开文件；未内嵌权重。 |
| Qwen3-VL 文本/视觉编码器、H3 音频与视频 VAE、ClipProj 适配器 | MiniMax、Comfy-Org、社区发布页 | 编码器输出指导 H3 生成；各自遵循模型卡和下载页条款。 |
| 社区 LoRA（Turbo、Realism、Camera Motion、Motion Adapter、Spatial Physics、Character Swap、Astro、AfterMidnight 等） | 对应 Hugging Face 发布者 | 不随仓库分发；`h3_studio/lora_catalog.json` 仅记录文件名、触发词与推荐强度。 |
| Viggle Remake / Swap | Viggle、Tela 生态及对应量化发布者 | 仅用于接入可获得的本地权重；上游权利归原发布者。 |

> 模型和 LoRA 的具体下载地址、校验提示、推荐强度和已知限制见 `h3-runtime/README.md`。第三方发布页可能更新、下线或变更许可；以你下载时的官方说明为准。请勿把使用权不明确的权重、成人向内容或他人肖像再分发。

## 推理框架、插件与辅助工具

| 组件 | 上游 | 本仓库关系 |
| --- | --- | --- |
| ComfyUI / ComfyUI portable | [comfyanonymous/ComfyUI](https://github.com/comfyanonymous/ComfyUI) | 本地推理宿主；本项目调用其 HTTP API，不包含其代码与便携包。 |
| Mie-Tela ComfyUI 插件与 RelayVSR 节点 | [MieMieeeee/ComfyUI-Mie-Tela](https://github.com/MieMieeeee/ComfyUI-Mie-Tela) 及 Tela 发布说明 | 安装说明/API 兼容适配；节点本体归上游。 |
| RelayVSR（INT8 轻量超分与 Flash VAE） | Tela / RelayVSR 上游 | 超分能力由用户安装的 ComfyUI 节点和权重提供。 |
| Real-ESRGAN | [xinntao/Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) | 工作台仅探测并调用用户放置的可执行文件。 |
| RIFE / Practical-RIFE、rife-ncnn-vulkan | [hzwer/Practical-RIFE](https://github.com/hzwer/Practical-RIFE)、nihui 的 ncnn 实现 | 工作台仅探测并调用用户放置的可执行文件。 |
| FFmpeg / ffprobe | [FFmpeg/FFmpeg](https://github.com/FFmpeg/FFmpeg) | 外部工具，由用户自行放置；其许可证取决于所用构建。 |
| DeepSeek Harness（DSH） | 本地宿主应用 | 本仓库 `dsh-video-workbench` 为兼容插件；DSH 本体、名称和商标归其权利人。 |
| MyMemory Translation API | [mymemory.translated.net](https://mymemory.translated.net/) | 可选在线文本翻译；Viggle 中文想法自动补全时调用，受其服务条款约束。 |

## 上游参考工作流

`h3-runtime/workflows/reference/` 中 4 个 JSON（MiniMax H3 官方/社区示例，包括 Turbo、Regular、I2V 与 Ref2VA 示例）仅作为节点结构参考，**版权归各自上游作者所有**，用于说明 ComfyUI 接口结构；不表示上游为本项目背书，也不自动纳入本项目 MIT 授权。正式运行路径由 `h3_studio/server.py` 动态构建 API 工作流。

## 展示成片与截图

`showcase/` 两条 MP4、其 GIF/封面预览和处理后的画面，均为本项目作者在自有 RTX 5070 Laptop 8 GB 机器上运行上述开源/第三方权重得到的 AI 生成内容，仅用于展示软件功能。成片中的虚构人物、场景不指向任何真实个人；若生成内容涉及特定角色、品牌、字体、声音或肖像风格，请自行核实相应权利。示例成片不代表所有用户的输出效果。

## 隐私

本仓库在发布前已移除作者本机路径、个人联系邮箱、临时调试脚本和运行凭据；运行时数据目录（`h3_studio/config.json`、`data/`、`logs/`、`drafts/`、工作台素材）不纳入版本控制。仍建议你自行审阅第三方工具的网络行为与许可，尤其在大规模商用或公开发布生成内容前。
