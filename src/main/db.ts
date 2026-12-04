import Database from 'better-sqlite3'
import { app, dialog, type BrowserWindow } from 'electron'
import { closeSync, existsSync, mkdirSync, openSync, readSync, renameSync, rmSync } from 'fs'
import { join } from 'path'
import type { CardDatabaseStatus } from '../shared/card-db'
import { createEmptyCardDatabase } from './card-data/build'
import { buildCardDatabaseInWorker } from './card-data/worker-client'

/** 打开时必须存在的核心表，见 docs/db/deck.sql。 */
const REQUIRED_TABLES = ['ptcg_card', 'ptcg_dict'] as const

const SQLITE_HEADER = 'SQLite format 3\0'

interface CardDatabaseInfo {
  hasData: boolean
  hash: string | null
  importedAt: string | null
}

const EMPTY_INFO: CardDatabaseInfo = { hasData: false, hash: null, importedAt: null }

let cardDb: Database.Database | null = null
let cardDbError: string | null = null
let cardDbPath: string | null = null
let cardDbInfo: CardDatabaseInfo = EMPTY_INFO
let userDb: Database.Database | null = null

function getDataDir(): string {
  return join(app.getPath('userData'), 'data')
}

/**
 * 卡牌库路径。卡牌数据来自用户导入的 JSON，不随安装包分发，
 * 因此只存在于每用户数据目录，重启和升级后仍然保留。
 */
export function getCardDatabasePath(): string {
  return join(getDataDir(), 'deck.db')
}

/**
 * 打开只读卡牌库；首次启动时先创建只有表结构的空库。
 * 失败时不抛异常，而是记录原因，由渲染进程根据状态显示导入页。
 * 已有文件但无法打开时不会被覆盖，以免掩盖损坏文件。
 */
export function openCardDatabase(): CardDatabaseStatus {
  closeCardDatabase()

  const path = getCardDatabasePath()
  if (!existsSync(path)) {
    try {
      installEmptyCardDatabase()
    } catch (error) {
      cardDbError = `创建卡牌数据库失败：${toCardDbError(error)}`
      cardDbPath = path
      return getCardDatabaseStatus()
    }
  }

  return tryOpenCardDatabase(path)
}

function tryOpenCardDatabase(path: string): CardDatabaseStatus {
  try {
    const db = openReadonlyCardDatabase(path)
    try {
      cardDbInfo = readCardInfo(db)
    } catch (error) {
      db.close()
      throw error
    }
    cardDb = db
    cardDbError = null
  } catch (error) {
    cardDb = null
    cardDbInfo = EMPTY_INFO
    cardDbError = toCardDbError(error)
  }
  cardDbPath = path

  return getCardDatabaseStatus()
}

export function getCardDatabaseStatus(): CardDatabaseStatus {
  return {
    // 空库（尚未导入 JSON）视为不可用，渲染进程据此显示导入页。
    ok: cardDb !== null && cardDbInfo.hasData,
    path: cardDbPath ?? getCardDatabasePath(),
    error: cardDbError,
    hash: cardDbInfo.hash,
    importedAt: cardDbInfo.importedAt
  }
}

/**
 * 查询入口。数据库未打开时主动抛错，避免上层静默拿到空结果。
 */
export function getCardDatabase(): Database.Database {
  if (!cardDb) {
    throw new Error(cardDbError ?? `卡牌数据库未打开：${cardDbPath ?? getCardDatabasePath()}`)
  }
  return cardDb
}

/**
 * 弹出系统文件选择框并导入所选 JSON。
 * 用户取消时返回当前状态，并带上 cancelled: true。
 */
export async function pickAndImportCardDatabase(
  browserWindow?: BrowserWindow | null
): Promise<CardDatabaseStatus> {
  const options: Electron.OpenDialogOptions = {
    title: '选择卡牌数据',
    properties: ['openFile'],
    filters: [
      { name: '卡牌数据', extensions: ['json'] },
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

/** 确认后清空卡牌数据（恢复为只有表结构的空库）。 */
export async function confirmAndClearCardDatabase(
  browserWindow?: BrowserWindow | null
): Promise<CardDatabaseStatus> {
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    message: '清空卡牌数据？',
    buttons: ['取消', '清空'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }
  const { response } = browserWindow
    ? await dialog.showMessageBox(browserWindow, options)
    : await dialog.showMessageBox(options)

  if (response !== 1) return { ...getCardDatabaseStatus(), cancelled: true }

  closeCardDatabase()
  try {
    installEmptyCardDatabase()
  } catch (error) {
    return { ...openCardDatabase(), error: `清空卡牌数据失败：${toCardDbError(error)}` }
  }

  return tryOpenCardDatabase(getCardDatabasePath())
}

/**
 * 导入卡牌 JSON：在 worker 中转换为临时库并写入文件 hash，
 * 校验通过后才关闭旧连接并整体替换 deck.db；任何一步失败都保留原有数据。
 */
export async function importCardDatabase(sourcePath: string): Promise<CardDatabaseStatus> {
  if (typeof sourcePath !== 'string' || sourcePath.trim() === '') {
    return { ...getCardDatabaseStatus(), error: '无效的文件路径' }
  }

  const source = sourcePath.trim()
  if (!existsSync(source)) {
    return { ...getCardDatabaseStatus(), error: '未找到所选文件' }
  }

  const temp = createTempPath()
  try {
    await buildCardDatabaseInWorker(source, temp)
    assertValidCardDatabase(temp)
  } catch (error) {
    rmSync(temp, { force: true })
    return { ...getCardDatabaseStatus(), error: toCardDbError(error) }
  }

  // 新库已准备好，再关闭旧句柄并替换。
  closeCardDatabase()
  try {
    installCardDatabaseFile(temp)
  } catch (error) {
    rmSync(temp, { force: true })
    return { ...openCardDatabase(), error: `导入卡牌数据失败：${toCardDbError(error)}` }
  }

  return tryOpenCardDatabase(getCardDatabasePath())
}

function createTempPath(): string {
  const dir = getDataDir()
  mkdirSync(dir, { recursive: true })
  return join(dir, `deck.db.${process.pid}.${Date.now()}.tmp`)
}

/** 用 temp 替换 deck.db；替换失败时恢复旧文件。 */
function installCardDatabaseFile(temp: string): void {
  const dest = getCardDatabasePath()
  const backup = `${dest}.bak`
  rmSync(backup, { force: true })

  const hadOld = existsSync(dest)
  if (hadOld) renameSync(dest, backup)
  try {
    renameSync(temp, dest)
  } catch (error) {
    if (hadOld) renameSync(backup, dest)
    throw error
  }
  rmSync(backup, { force: true })
}

function installEmptyCardDatabase(): void {
  const temp = createTempPath()
  try {
    createEmptyCardDatabase(temp)
    installCardDatabaseFile(temp)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

/**
 * 用户数据数据库连接，位于每用户数据目录，可读写，
 * 升级应用或替换卡牌库时都不会被覆盖。
 */
export function getUserDatabase(): Database.Database {
  if (userDb) return userDb

  const dir = getDataDir()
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
  cardDbInfo = EMPTY_INFO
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

/** 是否已有卡牌，以及导入时记录的 JSON hash；旧版导入的库没有 ptcg_meta，hash 为 null。 */
function readCardInfo(db: Database.Database): CardDatabaseInfo {
  const present = db.prepare('SELECT EXISTS (SELECT 1 FROM ptcg_card) AS present').get() as {
    present: number
  }

  let rows: { key: string; value: string }[] = []
  try {
    rows = db.prepare('SELECT key, value FROM ptcg_meta').all() as { key: string; value: string }[]
  } catch {
    // 没有 ptcg_meta 表时忽略。
  }
  const meta = new Map(rows.map((row) => [row.key, row.value]))

  return {
    hasData: present.present === 1,
    hash: meta.get('json_sha256') ?? null,
    importedAt: meta.get('imported_at') ?? null
  }
}

function assertSqliteHeader(path: string): void {
  const fd = openSync(path, 'r')
  try {
    const buffer = Buffer.alloc(SQLITE_HEADER.length)
    const bytesRead = readSync(fd, buffer, 0, buffer.length, 0)
    if (bytesRead < buffer.length || buffer.toString('utf8') !== SQLITE_HEADER) {
      throw new Error('卡牌数据库文件已损坏')
    }
  } finally {
    closeSync(fd)
  }
}

function toCardDbError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/not a database|SQLITE_NOTADB|file is not a database/i.test(message)) {
    return '卡牌数据库文件已损坏'
  }
  if (/ENOENT|no such file/i.test(message)) {
    return '未找到所选文件'
  }
  return message
}
