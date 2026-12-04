import createBuildWorker from './worker?nodeWorker'
import type { BuildResult, BuildWorkerMessage } from './build'

/** 在 worker 线程中把 source JSON 转成 dest 数据库；失败时 reject 并带上原因。 */
export function buildCardDatabaseInWorker(source: string, dest: string): Promise<BuildResult> {
  return new Promise((resolve, reject) => {
    const worker = createBuildWorker({ workerData: { source, dest } })
    let settled = false
    const settle = (action: () => void): void => {
      if (settled) return
      settled = true
      action()
    }

    worker.once('message', (message: BuildWorkerMessage) => {
      settle(() => (message.ok ? resolve(message.result) : reject(new Error(message.error))))
    })
    worker.once('error', (error) => settle(() => reject(error)))
    worker.once('exit', (code) => settle(() => reject(new Error(`导入进程异常退出（${code}）`))))
  })
}
