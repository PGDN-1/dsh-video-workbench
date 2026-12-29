// Host entry for the local 视频工作台 plugin.
// Mounts an owner-only same-origin bridge on DSH's own web server so the
// sidebar page can upload videos, drive the local GPU pipeline and play results.

import { Workbench } from './lib/server.js'
import { BRIDGE_PREFIX } from './lib/engine.js'

export const name = 'video-workbench'
export const inject = []

export function apply(ctx) {
  const logger = ctx.logger ?? console
  const workbench = new Workbench({ logger })

  workbench.init().catch((err) => {
    logger.warn?.('[video-workbench] 初始化失败：' + String(err?.message || err))
  })

  ctx.inject(['webServer'], (scoped) => {
    const webServer = scoped.webServer
    if (!webServer || typeof webServer.register !== 'function') {
      logger.warn?.('[video-workbench] webServer 服务不可用，无法挂载视频工作台接口')
      return
    }
    scoped.effect(
      () => webServer.register({
        kind: 'prefix',
        path: BRIDGE_PREFIX,
        auth: 'required',
        handler: workbench.handle,
      }),
      'video-workbench: media bridge',
    )
    scoped.effect(
      () => () => workbench.dispose(),
      'video-workbench: engine cleanup',
    )
    logger.info?.(`[video-workbench] 本地媒体桥已挂载：${BRIDGE_PREFIX}`)
  })
}
