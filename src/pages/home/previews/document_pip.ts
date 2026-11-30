import type Artplayer from "artplayer"
import { local } from "~/store"

/**
 * 首页预览的「系统级置顶小窗」。
 *
 * 用 Document Picture-in-Picture API 打开一个由浏览器管理的独立置顶窗口，
 * 把 ArtPlayer 的容器搬进去。它是真正的系统级浮窗（切到别的软件仍在），
 * 并且尺寸由页面通过 requestWindow({ width, height }) 指定。
 *
 * - 宽高来自本地设置 pip_window_width，高度按视频宽高比计算；
 * - 不支持该 API 的浏览器（如 Safari）应回退到自定义浮窗 FloatingPlayer；
 * - 关闭（pagehide）时把播放器 DOM 搬回原位置并恢复样式。
 */

type PipWindow = Window & {
  document: Document
}

function pipAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    "documentPictureInPicture" in window &&
    typeof (window as any).documentPictureInPicture?.requestWindow ===
      "function"
  )
}

/** 读取配置的宽度，非法值回退到 160。 */
function configuredWidth(): number {
  const raw = parseInt(
    (local as Record<string, string>)["pip_window_width"] ?? "",
    10,
  )
  return Number.isFinite(raw) && raw > 0 ? raw : 160
}

/** 当前视频宽高比，未知时用 16:9。 */
function videoRatio(player: Artplayer): number {
  const v = player?.video
  if (v && v.videoWidth > 0 && v.videoHeight > 0) {
    return v.videoWidth / v.videoHeight
  }
  return 16 / 9
}

export class DocumentPipPlayer {
  private player: Artplayer
  private pipWindow: PipWindow | null = null
  private placeholder: HTMLDivElement | null = null
  private originalParent: HTMLElement | null = null
  private originalNextSibling: Node | null = null
  private container: HTMLElement | null = null
  private originalWidth = ""
  private originalHeight = ""
  private onChange?: (enabled: boolean) => void
  private onPageHide = () => this.close()

  constructor(player: Artplayer, onChange?: (enabled: boolean) => void) {
    this.player = player
    this.onChange = onChange
  }

  get enabled() {
    return this.pipWindow !== null
  }

  /** 该浏览器是否支持系统级置顶小窗。 */
  static supported() {
    return pipAvailable()
  }

  async open(): Promise<boolean> {
    if (!pipAvailable() || this.pipWindow) return false
    const container = this.player.template.$container as HTMLElement | undefined
    if (!container) return false

    const width = configuredWidth()
    const height = Math.max(1, Math.round(width / videoRatio(this.player)))

    let pipWindow: PipWindow
    try {
      // 必须在用户手势中调用；调用方需保证从 click 处理器直接触发。
      pipWindow = await (window as any).documentPictureInPicture.requestWindow({
        width,
        height,
      })
    } catch {
      return false
    }

    this.originalParent = container.parentElement
    this.originalNextSibling = container.nextSibling
    this.originalWidth = container.style.width
    this.originalHeight = container.style.height

    // 占位符保持内嵌布局不塌陷
    const placeholder = document.createElement("div")
    placeholder.style.width = `${container.offsetWidth}px`
    placeholder.style.height = `${container.offsetHeight}px`
    placeholder.style.pointerEvents = "none"
    this.placeholder = placeholder
    this.originalParent?.insertBefore(placeholder, container)

    // 把样式表复制进新窗口，播放器才能正常显示
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        const cssRules = Array.from(sheet.cssRules)
          .map((r) => r.cssText)
          .join("\n")
        const styleEl = pipWindow.document.createElement("style")
        styleEl.textContent = cssRules
        pipWindow.document.head.appendChild(styleEl)
      } catch {
        // 跨域样式表无法读取 cssRules，忽略
      }
    }
    pipWindow.document.body.style.margin = "0"
    pipWindow.document.body.style.background = "#000"

    container.style.width = "100%"
    container.style.height = "100%"
    pipWindow.document.body.appendChild(container)

    this.container = container
    this.pipWindow = pipWindow
    pipWindow.addEventListener("pagehide", this.onPageHide)
    this.onChange?.(true)
    return true
  }

  close() {
    const pipWindow = this.pipWindow
    if (!pipWindow) return
    pipWindow.removeEventListener("pagehide", this.onPageHide)

    const container = this.container
    if (container) {
      container.style.width = this.originalWidth
      container.style.height = this.originalHeight
      if (this.placeholder && this.placeholder.parentNode) {
        this.placeholder.parentNode.insertBefore(container, this.placeholder)
        this.placeholder.remove()
      } else if (
        this.originalParent &&
        document.contains(this.originalParent)
      ) {
        this.originalParent.insertBefore(container, this.originalNextSibling)
      }
    }

    this.pipWindow = null
    this.container = null
    this.placeholder = null
    // 用户可能已从系统窗口右上角关闭它
    try {
      if (!pipWindow.closed) pipWindow.close()
    } catch {
      // ignore
    }
    this.onChange?.(false)
  }

  toggle(): Promise<boolean> {
    if (this.pipWindow) {
      this.close()
      return Promise.resolve(false)
    }
    return this.open()
  }
}
