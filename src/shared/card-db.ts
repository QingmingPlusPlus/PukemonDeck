/**
 * 主进程、preload、渲染进程共用的卡牌库类型。
 */
import type {
  CardBrowseScope,
  CardDetail,
  CardFilterOptions,
  CardListQuery,
  CardListResult,
  CollectionListQuery,
  CollectionOption
} from './card-query'

export interface CardDatabaseStatus {
  /** 卡牌库已打开且包含卡牌数据；首次启动的空库为 false */
  ok: boolean
  /** 卡牌库的绝对路径 */
  path: string
  /** 打开或导入失败的原因；成功时为 null */
  error: string | null
  /** 导入的 JSON 文件的 SHA-256（小写十六进制）；空库或旧版导入的库为 null */
  hash: string | null
  /** 最近一次导入 JSON 的时间（ISO 8601）；未知时为 null */
  importedAt: string | null
  /** 用户取消了系统对话框中的操作 */
  cancelled?: boolean
}

/** 通过 preload 暴露给渲染进程的卡牌库接口。 */
export interface CardDatabaseApi {
  /** 读取当前连接状态（不会重新打开文件） */
  status: () => Promise<CardDatabaseStatus>
  /** 重新检测并打开卡牌库 */
  reload: () => Promise<CardDatabaseStatus>
  /** 打开系统文件选择框并导入所选 JSON；取消选择时 cancelled 为 true */
  pickAndImport: () => Promise<CardDatabaseStatus>
  /** 导入给定路径的 JSON 文件（用于拖放） */
  importFromPath: (filePath: string) => Promise<CardDatabaseStatus>
  /** 确认后清空卡牌数据，恢复为空库 */
  clearImported: () => Promise<CardDatabaseStatus>
  /** 将拖放的 File 解析为本地绝对路径（Electron webUtils） */
  getPathForFile: (file: File) => string
  /** 筛选项（字典与卡包列表） */
  getFilterOptions: (scope?: CardBrowseScope) => Promise<CardFilterOptions>
  /** 按发行顺序列出集合；可选按赛制码筛选 */
  listCollections: (query?: CollectionListQuery) => Promise<CollectionOption[]>
  /** 按条件分页查询卡牌摘要 */
  searchCards: (query: CardListQuery) => Promise<CardListResult>
  /** 读取单张卡牌的完整详情 */
  getCardDetail: (collectionId: number, cardId: number) => Promise<CardDetail | null>
}
