# PukemonDeck

基于 **Electron + React + TypeScript + Vite** 的桌面应用，使用 [electron-vite](https://electron-vite.org/) 构建。

## 技术栈

| 用途              | 技术                     |
| ----------------- | ------------------------ |
| 桌面运行时        | Electron 44              |
| UI 框架           | React 19                 |
| 语言              | TypeScript 5.9           |
| 构建 / 开发服务器 | Vite 8 + electron-vite 6 |
| 打包              | electron-builder         |
| 代码规范          | ESLint + Prettier        |

## 开始使用

```bash
npm install    # 安装依赖
npm run dev    # 启动开发模式（支持热更新）
```

## 常用脚本

| 命令                   | 说明                                  |
| ---------------------- | ------------------------------------- |
| `npm run dev`          | 开发模式，渲染进程支持 HMR            |
| `npm run build`        | 类型检查 + 构建到 `out/`              |
| `npm start`            | 预览已构建的应用                      |
| `npm run typecheck`    | 主进程 / 渲染进程 TypeScript 类型检查 |
| `npm run lint`         | ESLint 检查                           |
| `npm run format`       | Prettier 格式化                       |
| `npm run build:win`    | 打包 Windows 安装包                   |
| `npm run build:mac`    | 打包 macOS 安装包                     |
| `npm run build:linux`  | 打包 Linux 安装包                     |
| `npm run build:unpack` | 打包为免安装目录                      |

## 目录结构

```
├─ build/                  # 打包资源（图标、entitlements）
├─ resources/              # 应用运行时资源
│  └─ icon.png
├─ data/                   # 开发用外部数据（不入 git，不进入安装包）
│  ├─ README.md
│  └─ deck.db              # 只读卡牌数据库，需手动放置
├─ docs/
│  └─ db/
│     └─ deck.sql          # 卡牌库建表语句（仅参考，不随应用打包）
├─ src/
│  ├─ main/                # 主进程代码
│  │  ├─ index.ts          # 应用入口、窗口创建、IPC
│  │  ├─ db.ts             # SQLite 连接管理
│  │  └─ image-library.ts  # 图片复制、版本切换与受控读取
│  ├─ preload/             # 预加载脚本（安全地向渲染进程暴露 API）
│  │  ├─ index.ts
│  │  └─ index.d.ts
│  ├─ shared/              # 主进程 / preload / 渲染进程共用的类型
│  │  └─ card-db.ts
│  └─ renderer/            # 渲染进程（React）
│     ├─ index.html
│     └─ src/
│        ├─ main.tsx
│        ├─ App.tsx
│        ├─ components/
│        └─ assets/
├─ electron.vite.config.ts # electron-vite 配置（main/preload/renderer）
├─ electron-builder.yml    # electron-builder 打包配置
├─ tsconfig.json           # 根 tsconfig（引用 node/web 配置）
├─ tsconfig.node.json      # 主进程 + preload 的 TS 配置
└─ tsconfig.web.json       # 渲染进程的 TS 配置
```

## 架构说明

- **主进程**（`src/main`）：负责窗口管理、系统能力、IPC。
- **预加载脚本**（`src/preload`）：通过 `contextBridge` 暴露受限 API，避免在渲染进程中开启 Node 集成。
- **渲染进程**（`src/renderer`）：React 应用，通过 `window.electron` 与主进程通信。

渲染进程中使用 `@renderer` 别名指向 `src/renderer/src`。

应用启动后进入首页，提供牌组、设置和测试 Temp 三个入口。首页的牌组入口打开牌组构筑页。
测试 Temp 可通过顶部标签栏切换牌库、宝可梦、训练家、物品、能量、集合和原有的牌组管理页。
牌库页上方是筛选条件，下方以网格展示查询结果。
四个分类页均可按名称、编号、卡包、系列、稀有度和规则标记筛选，并提供各自的筛选项。
宝可梦页可筛选属性、进化、种类、HP、弱点、抵抗力和撤退费用。
物品页单独展示物品卡，训练家页可继续按支援者、竞技场、宝可梦道具等类型筛选。
能量页可筛选基本能量、特殊能量和数据库中有记录的能量属性。四个分类页均支持按特殊分类筛选。
每张卡展示卡图、名称、卡包、收集编号、类型、稀有度、HP 等基本信息；未导入或缺失卡图时显示占位内容。
点击卡牌会打开详情弹窗，显示大卡图以及招式、特性、弱点/抵抗力、画师等完整信息。
筛选和分页都在主进程通过 SQL 完成，渲染进程不会一次性加载全部卡牌。
设置页显示当前数据库的完整路径与来源，并支持选择新文件覆盖导入。
若卡牌库不可用，测试 Temp 会显示导入页，设置页也可以导入数据库。

牌组构筑页左侧浏览全部卡牌，右侧管理已创建的牌组：

- 左侧顶部只露出聚合搜索框、类别分段（全部 / 宝可梦 / 训练家 / 能量）、属性图标行和筛选按钮；其余条件（系列、卡包、稀有度、规则标记、进化、HP、弱点等）在筛选面板中展开。
- 搜索框同时匹配卡牌名称、收集编号、卡包名、招式名称与效果、特性名称与描述、规则文本。
- 右侧点击牌组后原地展开为该牌组的卡牌清单，可加减数量、移除、重命名、设为默认和删除；底部可新建牌组。
- 没有打开牌组时，左侧只浏览卡牌，不显示添加按钮；打开牌组后才可添加到该牌组。
- 牌组规则由主进程强制校验：总数最多 60 张；同名卡牌（跨卡包、跨稀有度合计）最多 4 张，基础能量不限。

## 数据与存储

应用使用两个互相独立的 SQLite 数据库：

| 数据库                  | 位置                                                                                                       | 访问方式 | 说明                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------- |
| 卡牌库 `deck.db`        | 优先：`userData/data/deck.db`（用户导入）<br>否则：开发 `data/deck.db` / 可选 `<resourcesPath>/db/deck.db` | 只读     | 安装包默认不包含；用户导入的副本优先、跨重启保留，重新导入时覆盖 |
| 用户库 `pukemondeck.db` | `app.getPath('userData')/data/`                                                                            | 读写     | 保存当前图片版本等应用设置，升级应用时保留                       |

### 卡牌库（外部数据）

`deck.db` 体积约 18 MB，因此**不纳入 git，也默认不进入安装包**（见 `.gitignore` 和
`electron-builder.yml`）。开发时仍可将数据库放到 `data/deck.db` 供本地查询，该文件不会在打包时被复制。

应用按以下顺序解析卡牌库，并以**只读**方式打开（不做迁移）：

1. 用户导入的副本：`app.getPath('userData')/data/deck.db`。此文件在用户数据目录中，重启后仍然保留，也不会被应用升级覆盖。
2. 可选的外部副本：开发时读取项目根的 `data/deck.db`；打包后可手动放置到 `<resources>/db/deck.db`，默认不存在。

- 正式安装包默认没有卡牌数据库。可从首页进入设置，使用系统文件选择框导入，也可在测试 Temp
  的导入页拖入 `.db` / `.sqlite` 文件。
- 导入前会校验文件是否为包含 `ptcg_card`、`ptcg_dict` 等核心表的 SQLite 数据库。
- 校验通过后，文件会复制到 `app.getPath('userData')/data/deck.db`，无需重启即可在测试 Temp 中浏览牌库。
  Windows 正式版通常位于 `%APPDATA%/PukemonDeck/data/deck.db`，设置页会显示当前环境的准确路径。
- 进入应用后，可在“设置”页重新导入；每次导入成功都会覆盖此前导入的 `deck.db`，原始所选文件不会被修改。

连接代码见 `src/main/db.ts`：

```ts
import { openCardDatabase, getCardDatabase, getUserDatabase } from './db'

openCardDatabase() // 启动时尝试打开；失败只记录状态，不抛异常
const cards = getCardDatabase() // 查询入口，未打开时抛错
const user = getUserDatabase() // 可读写，持久保存在用户目录
```

渲染进程通过 preload 暴露的 `window.api.cardDb` 读取状态并导入：

```ts
const status = await window.api.cardDb.status() // { ok, path, error, source }
const next = await window.api.cardDb.pickAndImport() // 系统文件选择框
const dropped = await window.api.cardDb.importFromPath(path) // 拖放导入
const options = await window.api.cardDb.getFilterOptions()
const page = await window.api.cardDb.searchCards({ filters, offset: 0, limit: 48 })
const detail = await window.api.cardDb.getCardDetail(collectionId, cardId)
```

### 卡牌图片

设置页支持选择图片文件夹并复制导入。目录应包含数据库 `image` 字段所描述的 `img` 树，例如：

```text
PTCG-Images/
└─ img/
   ├─ 1/
   │  ├─ cover.png       # ptcg_collection.image
   │  └─ 0.png           # ptcg_card.image = img/1/0.png
   └─ 9/
      └─ 361.png
```

可以选择包含 `img` 的根目录，也可以直接选择 `img`。应用只复制数据库实际引用的 PNG，保存到
`app.getPath('userData')/data/card-images/<版本ID>/`，不会修改原始文件夹；导入完成后原文件夹可以移动或删除。

- 再次导入会完整替换当前图片版本，不与旧版本合并。
- 复制期间旧图片继续可用，成功后才切换；取消、失败或应用中途退出不会破坏旧版本。
- 允许部分缺图，设置页会显示复制和缺失数量，卡牌位置回退为占位内容。
- 图片通过受控的 `card-image://` 协议读取，不向渲染进程开放任意 `file://` 文件访问。
- 更换数据库后如果图片路径不匹配，需要重新导入对应图片。

渲染进程通过 `window.api.cardImage` 查询状态、选择目录、取消任务和订阅进度。

`docs/db/deck.sql` 仅作为表结构参考，不会被包含进安装包。

## 打包配置

打包配置位于 `electron-builder.yml`：

- `appId`: `com.pukemondeck.app`
- `productName`: `PukemonDeck`

按需修改应用图标（`build/icon.png` / `build/icon.ico` / `build/icon.icns`）后再执行打包命令。
