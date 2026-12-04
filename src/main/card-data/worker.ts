import { parentPort, workerData } from 'worker_threads'
import { buildCardDatabase, type BuildWorkerMessage } from './build'

/** 在 worker 线程中把卡牌 JSON 转成数据库，避免大文件导入阻塞主进程。 */
const { source, dest } = workerData as { source: string; dest: string }

function send(message: BuildWorkerMessage): void {
  parentPort?.postMessage(message)
}

try {
  send({ ok: true, result: buildCardDatabase(source, dest) })
} catch (error) {
  send({ ok: false, error: error instanceof Error ? error.message : String(error) })
}
