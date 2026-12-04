import Database from 'better-sqlite3'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { basename } from 'path'
import { insertCardJson, type ImportCounts } from './convert'
import { CARD_INDEXES_SQL, CARD_TABLES_SQL, TRANSFORM_VERSION } from './schema'

export type BuildWorkerMessage =
  | { ok: true; result: BuildResult }
  | { ok: false; error: string }

export interface BuildResult extends ImportCounts {
  /** 源 JSON 文件原始字节的 SHA-256（小写十六进制） */
  sha256: string
}

/** 创建只有表结构、没有数据的卡牌库。目标文件必须不存在。 */
export function createEmptyCardDatabase(dest: string): void {
  const db = new Database(dest)
  try {
    db.exec(CARD_TABLES_SQL + CARD_INDEXES_SQL)
  } finally {
    db.close()
  }
}

/**
 * 读取卡牌 JSON，在 dest 生成完整的卡牌库并写入 ptcg_meta。
 * dest 是临时文件，调用方负责在失败时删除、成功后替换正式文件。
 */
export function buildCardDatabase(source: string, dest: string): BuildResult {
  const raw = readFileSync(source)
  const sha256 = createHash('sha256').update(raw).digest('hex')

  let text = raw.toString('utf8')
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error('所选文件不是有效的 JSON')
  }

  const db = new Database(dest)
  try {
    // 临时文件失败即丢弃，不需要日志和同步，写入更快。
    db.pragma('journal_mode = OFF')
    db.pragma('synchronous = OFF')
    db.pragma('foreign_keys = ON')
    db.exec(CARD_TABLES_SQL)

    let counts: ImportCounts
    try {
      counts = db.transaction(() => insertCardJson(db, json))()
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`JSON 内容不符合预期：${reason}`, { cause: error })
    }

    db.exec(CARD_INDEXES_SQL)
    const setMeta = db.prepare('INSERT INTO ptcg_meta (key, value) VALUES (?, ?)')
    setMeta.run('json_sha256', sha256)
    setMeta.run('json_name', basename(source))
    setMeta.run('imported_at', new Date().toISOString())
    setMeta.run('transform_version', String(TRANSFORM_VERSION))
    return { sha256, ...counts }
  } finally {
    db.close()
  }
}
