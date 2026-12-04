import Database from 'better-sqlite3'
import { app, dialog, type BrowserWindow } from 'electron'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  closeSync,
  renameSync,
  rmSync,
  unlinkSync
} from 'fs'
import { dirname, join } from 'path'
import type { CardDatabaseSource, CardDatabaseStatus } from '../shared/card-db'

/** 导入时必须存在的核心表，见 docs/db/deck.sql。 */
const REQUIRED_TABLES = ['ptcg_card', 'ptcg_dict'] as const

const SQLITE_HEADER = 'SQLite format 3\0'

let cardDb: Database.Database | null = null
let cardDbError: string | null = null
let cardDbPath: string | null = null
let cardDbSource: CardDatabaseSource | null = null
let userDb: Database.Database | null = null

/**
 * 用户导入的卡牌库路径。位于每用户数据目录，重启后仍保留，
 * 优先于开发环境或手动放置的外部副本。
 */
export function getImportedCardDatabasePath(): string {
  return join(app.getPath('userData'), 'data', 'deck.db')
}

/**
 * 可选的外部卡牌库路径，默认安装包不包含数据库。
 * - 开发/预览：项目根的 data/deck.db
 * - 打包后：<resourcesPath>/db/deck.db（可手动放置）
 */
export function getBundledCardDatabasePath(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'db', 'deck.db')
  }
  return join(__dirname, '../../data/deck.db')
}

/**
 * 按解析顺序得到当前应使用的卡牌库路径：
 * 1. 用户导入的副本（userData/data/deck.db）
 * 2. 开发环境或手动放置的外部副本
 * 两者都不存在时返回外部副本路径，便于在状态中提示。
 */
export function getCardDatabasePath(): string {
  const imported = getImportedCardDatabasePath()
  if (existsSync(imported)) return imported
  return getBundledCardDatabasePath()
}

function getOpenPath(): string {
  return cardDbPath ?? getCardDatabasePath()
}

/**
 * 打开只读卡牌库。失败时不抛异常，而是记录原因，
 * 由渲染进程根据 getCardDatabaseStatus() 显示导入页。
 *
 * 解析顺序：用户导入副本 → 开发环境或手动放置的外部副本。
 * 若导入副本存在但无法打开，不会回退到外部副本，以免掩盖损坏文件。
 */
export function openCardDatabase(reportMissing = true): CardDatabaseStatus {
  closeCardDatabase()

  const imported = getImportedCardDatabasePath()
  if (existsSync(imported)) {
    return tryOpenCardDatabase(imported, 'imported')
  }

  const bundled = getBundledCardDatabasePath()
  if (existsSync(bundled)) {
    return tryOpenCardDatabase(bundled, 'bundled')
  }

  cardDbError = reportMissing ? '未找到卡牌数据库文件' : null
  cardDbPath = bundled
  cardDbSource = null
  return getCardDatabaseStatus()
}

function tryOpenCardDatabase(path: string, source: CardDatabaseSource): CardDatabaseStatus {
  try {
    cardDb = openReadonlyCardDatabase(path)
    cardDbError = null
    cardDbPath = path
    cardDbSource = source
  } catch (error) {
    cardDb = null
    cardDbError = toCardDbError(error)
    cardDbPath = path
    cardDbSource = null
  }

  return getCardDatabaseStatus()
}

export function getCardDatabaseStatus(): CardDatabaseStatus {
  return {
    ok: cardDb !== null,
    path: getOpenPath(),
    error: cardDbError,
    source: cardDbSource
  }
}

/**
 * 查询入口。数据缺失时主动抛错，避免上层静默拿到空结果。
 */
export function getCardDatabase(): Database.Database {
  if (!cardDb) {
    throw new Error(cardDbError ?? `卡牌数据库未打开：${getOpenPath()}`)
  }
  return cardDb
}

/**
 * 弹出系统文件选择框并导入所选数据库。
 * 用户取消时返回当前状态，并带上 cancelled: true。
 */
export async function pickAndImportCardDatabase(
  browserWindow?: BrowserWindow | null
): Promise<CardDatabaseStatus> {
  const options: Electron.OpenDialogOptions = {
    title: '选择卡牌数据库',
    properties: ['openFile'],
    filters: [
      { name: '卡牌数据库', extensions: ['db', 'sqlite'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  }

  const result = browserWindow
    ? await dialog.showOpenDialog(browserWindow, options)
    : await dialog.showOpenDialog(options)

  if (result.canceled || result.filePaths.length === 0) {
    return { ...getCardDatabaseStatus(), cancelled: true }
  }

  return importCardDatabase(result.filePaths[0])
}

export async function confirmAndClearCardDatabase(
  browserWindow?: BrowserWindow | null
): Promise<CardDatabaseStatus> {
  const path = getImportedCardDatabasePath()
  if (!existsSync(path)) return openCardDatabase(false)

  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    message: '删除已导入的牌库数据库副本？',
    buttons: ['取消', '清除'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }
  const { response } = browserWindow
    ? await dialog.showMessageBox(browserWindow, options)
    : await dialog.showMessageBox(options)

  if (response !== 1) return { ...getCardDatabaseStatus(), cancelled: true }

  try {
    closeCardDatabase()
    rmSync(path, { force: true })
  } catch (error) {
    const status = cardDb ? getCardDatabaseStatus() : openCardDatabase(false)
    return { ...status, error: `清除牌库数据库失败：${toCardDbError(error)}` }
  }

  return openCardDatabase(false)
}

/**
 * 校验源文件后复制到 userData/data/deck.db（先拷到临时文件再重命名），
 * 然后重新以只读方式打开。
 */
export function importCardDatabase(sourcePath: string): CardDatabaseStatus {
  if (typeof sourcePath !== 'string' || sourcePath.trim() === '') {
    return { ...getCardDatabaseStatus(), error: '无效的文件路径' }
  }

  const source = sourcePath.trim()
  if (!existsSync(source)) {
    return { ...getCardDatabaseStatus(), error: '未找到所选文件' }
  }

  try {
    assertValidCardDatabase(source)
  } catch (error) {
    // 新文件校验失败时保留当前数据库连接和设置页状态。
    return { ...getCardDatabaseStatus(), error: toCardDbError(error) }
  }

  // 校验通过后再关闭已打开的句柄，避免校验失败时中断当前连接。
  closeCardDatabase()

  const dest = getImportedCardDatabasePath()
  const destDir = dirname(dest)
  mkdirSync(destDir, { recursive: true })
  const temp = join(destDir, `deck.db.${process.pid}.${Date.now()}.tmp`)

  try {
    copyFileSync(source, temp)
    if (existsSync(dest)) {
      unlinkSync(dest)
    }
    renameSync(temp, dest)
  } catch (error) {
    if (existsSync(temp)) {
      try {
        unlinkSync(temp)
      } catch {
        // 忽略清理失败，下面会返回复制错误。
      }
    }
    cardDbError = `导入卡牌数据库失败：${toCardDbError(error)}`
    cardDbPath = dest
    cardDbSource = null
    return getCardDatabaseStatus()
  }

  return tryOpenCardDatabase(dest, 'imported')
}

/**
 * 用户数据数据库连接，位于每用户数据目录，可读写，
 * 升级应用或替换卡牌库时都不会被覆盖。
 */
export function getUserDatabase(): Database.Database {
  if (userDb) return userDb

  const dir = join(app.getPath('userData'), 'data')
  mkdirSync(dir, { recursive: true })

  const db = new Database(join(dir, 'pukemondeck.db'))
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_deck (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          is_default INTEGER NOT NULL CHECK (is_default IN (0, 1))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS user_deck_default ON user_deck (is_default)
          WHERE is_default = 1;
        CREATE TABLE IF NOT EXISTS user_deck_card (
          deck_id INTEGER NOT NULL REFERENCES user_deck (id) ON DELETE CASCADE,
          collection_id INTEGER NOT NULL,
          card_id INTEGER NOT NULL,
          snapshot TEXT NOT NULL,
          quantity INTEGER NOT NULL CHECK (quantity > 0),
          PRIMARY KEY (deck_id, collection_id, card_id)
        );
      `)
      const columns = db.prepare('PRAGMA table_info(user_deck)').all() as { name: string }[]
      if (!columns.some((column) => column.name === 'validate_limits')) {
        db.exec(
          'ALTER TABLE user_deck ADD COLUMN validate_limits INTEGER NOT NULL DEFAULT 1 CHECK (validate_limits IN (0, 1))'
        )
      }
    })()
  } catch (error) {
    db.close()
    throw error
  }

  userDb = db
  return userDb
}

function closeCardDatabase(): void {
  cardDb?.close()
  cardDb = null
  cardDbPath = null
  cardDbSource = null
  cardDbError = null
}

export function closeDatabases(): void {
  closeCardDatabase()
  userDb?.close()
  userDb = null
}

function assertValidCardDatabase(path: string): void {
  const db = openReadonlyCardDatabase(path)
  db.close()
}

function openReadonlyCardDatabase(path: string): Database.Database {
  assertSqliteHeader(path)

  const db = new Database(path, { readonly: true, fileMustExist: true })
  db.pragma('foreign_keys = ON')
  db.pragma('query_only = ON')

  const missing = REQUIRED_TABLES.filter((name) => {
    const row = db
      .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(name)
    return !row
  })

  if (missing.length > 0) {
    db.close()
    throw new Error(`不是有效的卡牌数据库：缺少数据表 ${missing.join('、')}`)
  }

  return db
}

function assertSqliteHeader(path: string): void {
  const fd = openSync(path, 'r')
  try {
    const buffer = Buffer.alloc(SQLITE_HEADER.length)
    const bytesRead = readSync(fd, buffer, 0, buffer.length, 0)
    if (bytesRead < buffer.length || buffer.toString('utf8') !== SQLITE_HEADER) {
      throw new Error('所选文件不是有效的 SQLite 数据库')
    }
  } finally {
    closeSync(fd)
  }
}

function toCardDbError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/not a database|SQLITE_NOTADB|file is not a database/i.test(message)) {
    return '所选文件不是有效的 SQLite 数据库'
  }
  if (/ENOENT|no such file/i.test(message)) {
    return '未找到卡牌数据库文件'
  }
  return message
}
