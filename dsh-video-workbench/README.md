# 视频工作台 · DSH 左侧栏插件

`@local/dsh-video-workbench` 把一台本地小型视频后期工作台放进 **DeepSeek Harness（DSH）左侧栏**。成片拖进来，勾选需要的步骤，点一次「开始处理」，AI 超分、RIFE 补帧、滤镜调色与编码就会在后台队列里一次完成；原片永不覆盖，每次处理都另存为新版本。

> 版本：0.1.0 · 平台：Windows x64 + 支持 Vulkan 的显卡 · 已在 RTX 5070 Laptop 8 GB 上实测。

## 它能做什么

- **左侧栏原生入口**：在 DSH 左侧菜单显示「视频工作台」，点击后在主工作区打开三栏工作台（素材库 / 预览与成片 / 处理参数），不是 iframe，也不是外部网页。
- **素材库**：拖拽或点击「添加视频」导入 MP4 / MOV / MKV / WebM / M4V / AVI / TS / MTS / M2TS / FLV / WMV；单文件默认上限 8 GB（`DSH_VW_MAX_UPLOAD_MB` 可调）。自动读取分辨率、帧率、时长、码率、编码、音轨并生成缩略图；素材记录和成片列表持久保存。
- **原片 / 成片对比预览**：原片与各历史版本可一键切换；按需 Range 流式播放，不整段载入内存。
- **AI 超分（Real-ESRGAN ncnn Vulkan）**
  - `AnimeVideo v3`：动漫 / 插画，快，支持 2× / 3× / 4×；
  - `Real-ESRGAN x4plus`：实拍 / 写实，4×；
  - `x4plus Anime`：动漫特化，4×；
  - 分块大小可调（显存紧张时选 128 / 256）。
- **AI 补帧（RIFE v4.6 ncnn Vulkan）**：2× / 3× / 4×，例如 24 fps → 48 / 72 / 96 fps；可独立使用，也可与超分串联。
- **滤镜调色**：亮度、对比度、饱和度、伽马（中间调）、锐化、色温，实时显示数值；可单独或与 AI 步骤组合。
- **输出设置**：1080p / 1440p / 2160p，H.264 软编（libx264）、H.265 软编（libx265）、H.264 NVENC 硬编，CRF 质量可调；输出统一为 yuv420p + BT.709，原音轨直接复制不重编码。
- **快捷出片**：超清修复（4× 超分 → 1080p）、丝滑补帧（2× 补帧 → 1080p）、超分 + 补帧（4× 超分 + 2× 补帧）；也可在下方微调后点「开始处理」。
- **任务队列**：串行执行、实时进度（阶段 / 帧数 / 用时）、可取消；关闭页面后任务仍在 DSH 主机端运行，重新进入即可看到成片入库。
- **成片管理**：每个成片有独立卡片，可保存到本机（浏览器下载）或删除单个版本；删除素材会同时清理它的原片、缩略图与成片。

## 怎么用

1. 在 DSH 左侧菜单点击 **视频工作台**。
2. 拖入视频，或在左上「添加视频」中选择成片。
3. 选一个快捷出片预设，或者自行调整：
   - **AI 超分**：打开开关，选模型与倍率；实拍请选 Real-ESRGAN x4plus / x4plus Anime，动漫可用 AnimeVideo v3。
   - **AI 补帧**：打开开关并选 2× / 3× / 4×。
   - **滤镜调色**：打开开关后拖动六个滑杆。
   - **输出**：选择目标分辨率、编码器与 CRF。
4. 点橙粉渐变按钮 **开始处理**。进度条会显示当前阶段；完成后自动切到「成片」并出现在「输出成片」列表。
5. 成片卡片上的文件夹图标用于播放该版本，下载图标可保存到本机；每个历史版本各自保留当时的处理参数与信息。

> 什么都不开时不会启动空任务；至少启用超分 / 补帧 / 滤镜之一，或选择输出设置。

## 安装状态与卸载

推荐把本目录放在 `%USERPROFILE%\VideoWorkbench\dsh-video-workbench`，再通过 DSH `plugin_manager` 以本地链接方式安装并启用：

```text
package : @local/dsh-video-workbench 0.1.0
source  : link:%USERPROFILE%\VideoWorkbench\dsh-video-workbench
```

- 修改插件代码后，可在插件管理里关闭再开启本插件（或重启 DSH）让宿主脚本重新加载；纯前端样式刷新页面即可。
- 停用/卸载：在 DSH 插件管理中关闭或移除「视频工作台」，或调用 `plugin_manager` 的 `set_bundle`（target `@local/dsh-video-workbench`）。插件不写 DSH 配置以外的系统项。
- 如需在另一台机器安装，把整个 `dsh-video-workbench` 目录连同所需工具放好，然后 `plugin_manager action=install_bundle target="link:<插件目录绝对路径>" enabled=true`。

## 数据与隐私

- 工作台自身的超分、补帧、滤镜和编码都在本机完成，不上传素材、不调用外部 API。内嵌的「H3 创作台」由独立的本机服务 `127.0.0.1:8790` 提供；它默认全离线，**唯一例外**是 Viggle 视频换人时若正向提示词留空且想法含中文，会把这段提示文字发送到 MyMemory 免费翻译接口（不发送图片或视频）。不想发送时填写英文提示词即可。
- 素材与成片保存在：`%USERPROFILE%\VideoWorkbench\data\`（可用 `DSH_VW_DATA_DIR` 改到其他盘）
  - `library.json`：素材 / 成片清单；
  - `uploads\<素材id>\`：导入的原片副本（不修改你的原文件）；
  - `outputs\<素材id>\<任务id>.mp4`：每次处理的成片；
  - `thumbs\`：缩略图；`work\`：推理中间帧（结束后自动清理，异常中断后下次启动清理）。
- 接口只挂载在 `dsh-app://app/api/video-workbench/`（DSH 自身 webServer，`auth: 'required'`），处理器内再次校验 `peer.principal.kind === 'owner'`，其他会话 / 非 owner 请求返回 403。
- 上传文件名会去除路径分隔符并限制长度；所有内部路径由服务端生成 UUID，不信任客户端路径。

## 目录结构

```text
dsh-video-workbench/
├─ package.json          # DSH bundle + client 声明、入口与导出
├─ cordis.patch.yml      # 把一个插件加入 dsh.profile.bundles
├─ icon.svg              # 左侧栏 / 页面图标
├─ index.js              # 宿主入口：初始化 Workbench、挂载 owner-only HTTP 桥
├─ lib/
│  ├─ engine.js          # 探测工具 / 视频 / 选项归一化 / Real-ESRGAN+RIFE+FFmpeg 管线
│  └─ server.js          # 上传、素材库、队列、进度、Range 流、持久化
└─ client.js             # 注入 DSH 左侧栏入口与三栏工作台 React UI
```

### 后端接口（同源，owner-only）

所有路径前缀 `/api/video-workbench`：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/state` | 工具与 GPU 状态、素材库、任务快照 |
| POST | `/detect` | 重新检测 ffmpeg / ffprobe / Real-ESRGAN / RIFE / GPU |
| POST | `/upload?name=<文件名>` | 流式上传原片（原始字节体），返回素材 JSON |
| GET | `/assets/:id/media` | 原片流（支持 Range） |
| GET | `/assets/:id/thumb` | 缩略图 JPEG |
| DELETE | `/assets/:id` | 删除素材及其成片（任务进行中返回 409） |
| POST | `/jobs` | 提交任务 `{ assetId, options }`，返回 201；空操作 400 |
| GET | `/jobs/:id` | 查询单个任务状态 / 进度 / 结果 |
| POST | `/jobs/:id/cancel` | 取消排队或运行中的任务 |
| GET | `/result/:assetId/:jobId` | 成片流 / 下载（支持 HEAD 与 Range） |
| DELETE | `/assets/:assetId/outputs/:jobId` | 删除单个历史成片 |

### 处理管线

1. `ffprobe` 读取源视频参数；`ffmpeg` 以同一抽帧率把视频解码为 PNG 序列。若目标分辨率小于模型原生输出，会先把输入帧预缩放到合适尺寸，避免无意义的 4× 巨帧。
2. 超分启用时，`realesrgan-ncnn-vulkan -i <in> -o <out> -n <model> -s <scale> -g 0 -j 1:2:2` 逐帧推理；`tile` 传给 `-t`。
3. 补帧启用时，把帧序列复制成首尾相接的两段后对每对相邻帧插值，`rife-ncnn-vulkan -m <models> -n <targetFrames> -g 0`，输出目标帧率序列。
4. `ffmpeg` 套用调色滤镜（`eq` / `unsharp` / `colortemperature` 等）、目标尺寸缩放与选定编码器；音轨 `-c:a copy`。
5. 成片原子落盘到 `outputs/` 并写入 `library.json`，通过进度事件实时上报。

### 默认工具路径（可用环境变量覆盖）

| 环境变量 | 默认值（`%USERPROFILE%` 指当前用户主目录） |
| --- | --- |
| `DSH_VW_TOOLS` | `%USERPROFILE%\VideoWorkbench\tools`；下面各项相对它解析 |
| `DSH_VW_FFMPEG` | `<tools>\ffmpeg\ffmpeg.exe` |
| `DSH_VW_FFPROBE` | `<tools>\ffmpeg\ffprobe.exe` |
| `DSH_VW_REALESRGAN` | `<tools>\upscale\realesrgan-ncnn-vulkan\realesrgan-ncnn-vulkan.exe` |
| `DSH_VW_REALESRGAN_MODELS` | `<tools>\upscale\realesrgan-ncnn-vulkan\models` |
| `DSH_VW_RIFE` | `<tools>\upscale\rife-ncnn-vulkan\rife-ncnn-vulkan.exe` |
| `DSH_VW_RIFE_MODELS` | `<tools>\upscale\rife-ncnn-vulkan` |
| `DSH_VW_DATA_DIR` | `%USERPROFILE%\VideoWorkbench\data` |
| `DSH_VW_GPU_ID` | `0` |
| `DSH_VW_MAX_UPLOAD_MB` | `8192` |
| `DSH_H3_DRAFT_DIR` | `%USERPROFILE%\minniH3\drafts`；须与 H3 Studio 的草稿目录一致 |

> 引擎通过把 stdout/stderr 重定向到临时文件再轮询读取来采集进度，而不是匿名管道；这在 Windows 受限环境下也可稳定运行。
> RIFE 仅列出 v4.6：随包提供的 ncnn 可执行文件只对 v4 模型支持 `-n` 目标帧数，旧版 rife-anime / HD 等不支持自定义补帧数。
> 以上工具为可选下载的第三方二进制，本仓库不分发它们；把 Real-ESRGAN / RIFE 的 ncnn Vulkan 版放到 `<tools>\upscale\...` 对应目录，或逐项设置环境变量即可。

## 已验证

- `node --check`：`index.js`、`lib/server.js`、`client.js`、`lib/engine.js` 全部通过。
- 引擎管线用例（18 帧 854×480 测试片）：
  - 滤镜 + libx264 1440p → 2560×1440、24 fps、H.264、含 AAC；
  - RIFE v4.6 2× + h264_nvenc → 854×480、48 fps、36 帧；
  - 滤镜 + libx265 → H.265、18 帧；
  - 纯超分自动尺寸 → 2562×1440、24 fps、18 帧。
- HTTP 桥自测：未授权 403、上传 / 缩略图 / Range 206 / 416 / 空任务 400 / 任务进度 / 结果流 / 持久化 / 删除清理全部通过。
- **真实 DSH 界面实测**（2026-12-27）：
  - 左侧栏出现「视频工作台」，点击打开三栏页面，标题栏显示 `GeForce RTX 5070 Laptop · 8 GB` 与「引擎就绪」；
  - UI 导入 0.75 秒 854×480 测试片，点击「开始处理」真实跑完 AnimeVideo v3 4× → 1920×1080 @ 24 fps、18 帧、H.264 + AAC（1.6 MB）；
  - 另一次 UI 内的「超分 + 补帧」x4plus Anime 4× + RIFE v4.6 4× → 3840×2160 @ 96 fps、72 帧、H.264 + AAC（12.0 MB），两张成片卡片与原片 / 成片切换、下载、历史版本均正常显示。

## 常见问题

- **提示缺少算法引擎**：确认上表路径存在；或保存好工具后点击右上角刷新图标 / 「重新检测引擎」。工具需要显卡驱动支持 Vulkan；CPU 慢但也能运行。
- **显存不足 / 进程被杀**：在「AI 超分」里把分块大小设为 128 或 256，降低目标分辨率，或先只跑超分、再对新成片单独补帧。
- **速度预估**：RTX 5070 Laptop 上 Real-ESRGAN AnimeVideo v3 约 0.2–0.25 秒/帧（1080p 输出）；RIFE 约 0.2 秒/帧；编码另外计时。长片请预留时间与磁盘空间（中间 PNG 帧会用掉数 GB，任务结束后自动清理）。
- **实拍用了 AnimeVideo 显得发糊 / 太锐**：切换到 `Real-ESRGAN x4plus` 或 `x4plus Anime`；动漫短线条适合 AnimeVideo v3。
- **补帧出现拖影**：RIFE 对面部遮挡、快速闪切、文字转场偶有伪影；可改为只对目标片段处理，或改用 2× 而不是 4×。
- **页面显示大字号 / 需要滚动**：在窄窗口下参数区排在预览下方，直接用滚轮或触控板滚动；把 DSH 窗口拉宽后会自动变为三栏布局。
- **改了插件代码不生效**：宿主侧的 `index.js` / `lib/*.js` 需要重新加载模块——在插件管理中关闭再开启本插件，或重启 DSH；仅改 `client.js` 时重新打开视频工作台页面即可。

## 设计与限制

- 任务队列串行执行，避免多个 Vulkan 推理进程同时抢占 8 GB 显存；不同素材可依次排队。
- 每个任务的中间帧放在独立 `work/<jobId>/` 目录，成功、失败、取消都会清理；宿主进程退出时 DSH 的服务 dispose 会杀掉当前推理子进程。
- 补帧通过把目标帧数传给 RIFE 的 `-n` 实现；输入是图像序列，所以 RIFE 可以原生处理任意 VFR / CFR 的中间帧，最终由输出帧率统一为恒定帧率（CFR）。
- 输出视频为 8-bit yuv420p、BT.709，兼容绝大多数播放器与剪辑软件。
- 工作台本身负责导入、素材管理、超分、补帧与编码；视频生成由内嵌 H3 创作台所连接的本机 H3 Studio（`127.0.0.1:8790`）和 ComfyUI（`127.0.0.1:8188`）完成，部署与操作见仓库中的 [`h3-runtime/README.md`](../h3-runtime/README.md)。
