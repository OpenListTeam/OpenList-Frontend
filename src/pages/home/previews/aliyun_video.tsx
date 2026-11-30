import { Box, Center } from "@hope-ui/solid"
import { Show, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { useRouter, useLink, useFetch, useT } from "~/hooks"
import {
  getMainColor,
  getSettingBool,
  objStore,
  password,
  setShouldKeepState,
} from "~/store"
import { ObjType, PResp } from "~/types"
import {
  encodePath,
  ext,
  handleResp,
  notify,
  r,
  pathDir,
  pathJoin,
  safeJsonParse,
} from "~/utils"
import Artplayer from "artplayer"
import { type Option } from "artplayer"
import { type Setting } from "artplayer"
import { type Events } from "artplayer"
import artplayerPluginDanmuku from "artplayer-plugin-danmuku"
import { type Option as DanmukuOption } from "artplayer-plugin-danmuku"
import artplayerPluginAss from "~/components/artplayer-plugin-ass"
import Hls from "hls.js"
import { currentLang } from "~/app/i18n"
import { AutoHeightPlugin, VideoBox } from "./video_box"
import { FloatingPlayer } from "./floating_player"
import { DocumentPipPlayer } from "./document_pip"
import { ArtPlayerIconsSubtitle } from "~/components/icons"
import { useNavigate } from "@solidjs/router"
import { TiWarning } from "solid-icons/ti"
import "./artplayer.css"

export interface Data {
  drive_id: string
  file_id: string
  video_preview_play_info: VideoPreviewPlayInfo
}

export interface VideoPreviewPlayInfo {
  category: string
  live_transcoding_task_list: LiveTranscodingTaskList[]
  meta: Meta
}

export interface LiveTranscodingTaskList {
  stage: string
  status: string
  template_height: number
  template_id: string
  template_name: string
  template_width: number
  url: string
}

export interface Meta {
  duration: number
  height: number
  width: number
}

const Preview = () => {
  const t = useT()
  const { pathname, searchParams } = useRouter()
  const { proxyLink } = useLink()
  const navigate = useNavigate()
  // 直接访问文件 URL 时 objStore.objs 不会被填充，只有 related 有同目录文件列表；
  // 从目录点进来时两者都可能有，合并去重以兼容两种入口。
  const videos = createMemo(() => {
    const map = new Map<string, (typeof objStore.related)[number]>()
    for (const obj of [...objStore.related, ...objStore.objs]) {
      if (obj.type === ObjType.VIDEO && !map.has(obj.name)) {
        map.set(obj.name, obj)
      }
    }
    const list = [...map.values()]
    if (objStore.obj?.name && !list.some((o) => o.name === objStore.obj.name)) {
      list.push(objStore.obj)
    }
    return list
  })
  // 文件名作为单个路径段编码：名字里的 # 会被当成 URL fragment、? 被当成查询串，
  // 不编码会跳到错误路径（如「a#b.mp4」变成「/dir/a」）。
  const videoHref = (name: string) =>
    pathJoin(pathDir(location.pathname), encodePath(name)) +
    "?auto_fullscreen=" +
    player.fullscreen
  const next_video = () => {
    const list = videos()
    const index = list.findIndex((f) => f.name === objStore.obj.name)
    if (index >= 0 && index < list.length - 1) {
      navigate(videoHref(list[index + 1].name))
    }
  }
  const previous_video = () => {
    const list = videos()
    const index = list.findIndex((f) => f.name === objStore.obj.name)
    if (index > 0) {
      navigate(videoHref(list[index - 1].name))
    }
  }
  let player: Artplayer
  let floatingPlayer: FloatingPlayer
  let documentPip: DocumentPipPlayer

  const FLOAT_ON_ICON =
    '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path stroke="none" d="M0 0h24v24H0z" fill="none"></path><rect x="3" y="4" width="18" height="14" rx="2"></rect><rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor"></rect></svg>'
  const FLOAT_OFF_ICON =
    '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path stroke="none" d="M0 0h24v24H0z" fill="none"></path><rect x="3" y="4" width="18" height="14" rx="2"></rect><path d="M12 11l7 5m0 -5l-7 5" opacity="0.6"></path></svg>'
  const applyFloatUI = (on: boolean) => {
    const btn = (player?.controls as any)?.["float-button"] as
      HTMLElement | undefined
    if (btn) {
      btn.innerHTML = on ? FLOAT_ON_ICON : FLOAT_OFF_ICON
      btn.style.opacity = on ? "1" : "0.7"
    }
  }
  const toggleFloat = async () => {
    // 优先系统级置顶小窗；不支持时回退自定义浮窗
    if (documentPip && DocumentPipPlayer.supported()) {
      const on = await documentPip.toggle()
      applyFloatUI(on)
      notify.info(on ? t("home.preview.pip_on") : t("home.preview.pip_off"))
      return
    }
    if (!floatingPlayer) return
    floatingPlayer.toggle()
    applyFloatUI(floatingPlayer.enabled)
    notify.info(
      floatingPlayer.enabled
        ? t("home.preview.float_on")
        : t("home.preview.float_off"),
    )
  }

  // ── 全屏选集面板 ──
  const EPISODE_LIST_ICON =
    '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path stroke="none" d="M0 0h24v24H0z" fill="none"></path><line x1="4" y1="6" x2="20" y2="6"></line><line x1="4" y1="12" x2="20" y2="12"></line><line x1="4" y1="18" x2="20" y2="18"></line></svg>'
  let episodePanel: HTMLDivElement | undefined

  const closeEpisodePanel = () => {
    if (episodePanel) {
      episodePanel.remove()
      episodePanel = undefined
    }
  }

  const switchEpisode = (name: string) => {
    navigate(
      pathJoin(pathDir(location.pathname), name) +
        "?auto_fullscreen=" +
        (player ? player.fullscreen : false),
    )
  }

  const openEpisodePanel = () => {
    if (!player) return
    if (episodePanel) {
      closeEpisodePanel()
      return
    }
    const list = videos()
    if (list.length === 0) return

    const panel = document.createElement("div")
    panel.className = "art-episode-panel"
    panel.addEventListener("click", (e) => e.stopPropagation())

    const header = document.createElement("div")
    header.className = "art-episode-panel__header"
    header.textContent = t("home.preview.episodes_header", {
      total: list.length,
    })
    const closeBtn = document.createElement("button")
    closeBtn.className = "art-episode-panel__close"
    closeBtn.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>'
    closeBtn.onclick = (e) => {
      e.stopPropagation()
      closeEpisodePanel()
    }
    header.appendChild(closeBtn)

    const listEl = document.createElement("div")
    listEl.className = "art-episode-panel__list"
    list.forEach((item, i) => {
      const row = document.createElement("button")
      row.className = "art-episode-panel__item"
      if (item.name === objStore.obj.name) {
        row.classList.add("is-active")
      }
      const indexEl = document.createElement("span")
      indexEl.className = "art-episode-panel__index"
      indexEl.textContent = String(i + 1)
      const nameEl = document.createElement("span")
      nameEl.className = "art-episode-panel__name"
      nameEl.title = item.name
      nameEl.textContent = item.name
      row.appendChild(indexEl)
      row.appendChild(nameEl)
      row.onclick = (e) => {
        e.stopPropagation()
        closeEpisodePanel()
        if (item.name !== objStore.obj.name) switchEpisode(item.name)
      }
      listEl.appendChild(row)
    })

    panel.appendChild(header)
    panel.appendChild(listEl)
    player.template.$player.appendChild(panel)
    episodePanel = panel
  }

  let option: Option = {
    id: pathname(),
    container: "#video-player",
    volume: 1.0,
    autoplay: getSettingBool("video_autoplay"),
    autoSize: false,
    autoMini: true,
    controls: [
      {
        name: "previous-button",
        index: 10,
        position: "left",
        html: '<svg fill="none" stroke-width="2" xmlns="http://www.w3.org/2000/svg" height="22" width="22" class="icon icon-tabler icon-tabler-player-track-prev-filled" width="1em" height="1em" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="overflow: visible; color: currentcolor;"><path stroke="none" d="M0 0h24v24H0z" fill="none"></path><path d="M20.341 4.247l-8 7a1 1 0 0 0 0 1.506l8 7c.647 .565 1.659 .106 1.659 -.753v-14c0 -.86 -1.012 -1.318 -1.659 -.753z" stroke-width="0" fill="currentColor"></path><path d="M9.341 4.247l-8 7a1 1 0 0 0 0 1.506l8 7c.647 .565 1.659 .106 1.659 -.753v-14c0 -.86 -1.012 -1.318 -1.659 -.753z" stroke-width="0" fill="currentColor"></path></svg>',
        tooltip: t("home.preview.previous"),
        click: function () {
          previous_video()
        },
      },
      {
        name: "float-button",
        index: 14,
        position: "right",
        html: FLOAT_OFF_ICON,
        tooltip: t("home.preview.float_window"),
        click: function () {
          toggleFloat()
        },
      },
      {
        name: "episode-button",
        index: 9,
        position: "right",
        html: EPISODE_LIST_ICON,
        tooltip: t("home.preview.episodes"),
        click: function () {
          openEpisodePanel()
        },
      },
      {
        name: "next-button",
        index: 11,
        position: "left",
        html: '<svg fill="none" stroke-width="2" xmlns="http://www.w3.org/2000/svg" height="22" width="22" class="icon icon-tabler icon-tabler-player-track-next-filled" width="1em" height="1em" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="overflow: visible; color: currentcolor;"><path stroke="none" d="M0 0h24v24H0z" fill="none"></path><path d="M2 5v14c0 .86 1.012 1.318 1.659 .753l8 -7a1 1 0 0 0 0 -1.506l-8 -7c-.647 -.565 -1.659 -.106 -1.659 .753z" stroke-width="0" fill="currentColor"></path><path d="M13 5v14c0 .86 1.012 1.318 1.659 .753l8 -7a1 1 0 0 0 0 -1.506l-8 -7c-.647 -.565 -1.659 -.106 -1.659 .753z" stroke-width="0" fill="currentColor"></path></svg>',
        tooltip: t("home.preview.next"),
        click: function () {
          next_video()
        },
      },
    ],
    loop: false,
    flip: true,
    playbackRate: true,
    aspectRatio: true,
    setting: true,
    hotkey: true,
    // 关闭浏览器原生画中画，改用自定义可调尺寸浮窗
    pip: false,
    mutex: true,
    fullscreen: true,
    fullscreenWeb: true,
    subtitleOffset: true,
    miniProgressBar: false,
    playsInline: true,
    theme: getMainColor(),
    quality: [],
    plugins: [AutoHeightPlugin],
    whitelist: [],
    screenshot: true,
    settings: [],
    moreVideoAttr: {
      // @ts-ignore
      "webkit-playsinline": true,
      playsInline: true,
      crossOrigin: "anonymous",
    },
    type: "m3u8",
    customType: {
      m3u8: function (video: HTMLMediaElement, url: string) {
        const hls = new Hls()
        hls.loadSource(url)
        hls.attachMedia(video)
        if (!video.src) {
          video.src = url
        }
      },
    },
    lang: ["en", "zh-cn", "zh-tw"].includes(currentLang().toLowerCase())
      ? (currentLang().toLowerCase() as any)
      : "en",
    lock: true,
    fastForward: true,
    autoPlayback: true,
    autoOrientation: true,
    airplay: true,
  }

  const subtitle = objStore.related.filter((obj) => {
    for (const ext of [".srt", ".ass", ".vtt"]) {
      if (obj.name.endsWith(ext)) {
        return true
      }
    }
    return false
  })
  const danmu = objStore.related.find((obj) => {
    for (const ext of [".xml"]) {
      if (obj.name.endsWith(ext)) {
        return true
      }
    }
    return false
  })

  // TODO: add a switch in manage panel to choose whether to enable `libass-wasm`
  const enableEnhanceAss = true

  if (subtitle.length != 0) {
    let isEnhanceAssMode = false

    // set default subtitle
    const defaultSubtitle = subtitle[0]
    if (enableEnhanceAss && ext(defaultSubtitle.name).toLowerCase() === "ass") {
      isEnhanceAssMode = true
      option.plugins?.push(
        artplayerPluginAss({
          // debug: true,
          subUrl: proxyLink(defaultSubtitle, true),
        }),
      )
    } else {
      option.subtitle = {
        url: proxyLink(defaultSubtitle, true),
        type: ext(defaultSubtitle.name),
      }
    }

    // render subtitle toggle menu
    const innerMenu: Setting[] = [
      {
        id: "setting_subtitle_display",
        html: t("home.preview.subtitle_display"),
        tooltip: t("home.preview.show"),
        switch: true,
        onSwitch: function (item: Setting) {
          item.tooltip = item.switch
            ? t("home.preview.hide")
            : t("home.preview.show")
          setSubtitleVisible(!item.switch)

          // sync menu subtitle tooltip
          const menu_sub = option.settings?.find(
            (_) => _.id === "setting_subtitle",
          )
          menu_sub && (menu_sub.tooltip = item.tooltip)

          return !item.switch
        },
      },
    ]
    subtitle.forEach((item, i) => {
      innerMenu.push({
        default: i === 0,
        html: (
          <span
            title={item.name}
            style={{
              "max-width": "200px",
              overflow: "hidden",
              "text-overflow": "ellipsis",
              "word-break": "break-all",
              "white-space": "normal",
              display: "-webkit-box",
              "-webkit-line-clamp": "2",
              "-webkit-box-orient": "vertical",
              "font-size": "12px",
            }}
          >
            {item.name}
          </span>
        ) as HTMLElement,
        name: item.name,
        url: proxyLink(item, true),
      })
    })

    option.settings?.push({
      id: "setting_subtitle",
      html: t("home.preview.subtitle"),
      tooltip: t("home.preview.show"),
      icon: ArtPlayerIconsSubtitle({ size: 24 }) as HTMLElement,
      selector: innerMenu,
      onSelect: function (item: Setting) {
        if (enableEnhanceAss && ext(item.name).toLowerCase() === "ass") {
          isEnhanceAssMode = true
          this.emit("artplayer-plugin-ass:switch" as keyof Events, item.url)
          setSubtitleVisible(true)
        } else {
          isEnhanceAssMode = false
          this.subtitle.switch(item.url, { name: item.name })
          this.once("subtitleLoad", setSubtitleVisible.bind(this, true))
        }

        const switcher = innerMenu.find(
          (_) => _.id === "setting_subtitle_display",
        )

        if (switcher && !switcher.switch) switcher.$html?.click?.()

        // sync from display switcher
        return switcher?.tooltip
      },
    })

    function setSubtitleVisible(visible: boolean) {
      const type = isEnhanceAssMode ? "ass" : "webvtt"

      switch (type) {
        case "ass":
          player.subtitle.show = false
          player.emit("artplayer-plugin-ass:visible" as keyof Events, visible)
          break

        case "webvtt":
        default:
          player.subtitle.show = visible
          player.emit("artplayer-plugin-ass:visible" as keyof Events, false)
          break
      }
    }
  }

  if (danmu) {
    option.plugins?.push(
      artplayerPluginDanmuku({
        speed: 5,
        opacity: 1,
        fontSize: 25,
        mode: 0,
        antiOverlap: false,
        synchronousPlayback: false,
        theme: "dark",
        heatmap: true,
        // 配置来自 localStorage，解析失败时忽略，避免整个预览页白屏
        ...safeJsonParse<Partial<DanmukuOption>>(
          localStorage.getItem("danmuku_config"),
        ),
        emitter: false,
        danmuku: proxyLink(danmu, true),
      }),
    )
  }
  const [, post] = useFetch((): PResp<Data> =>
    r.post("/fs/other", {
      path: pathname(),
      password: password(),
      method: "video_preview",
    }),
  )
  onMount(async () => {
    const resp = await post()
    setWarnVisible(resp.code !== 200)
    handleResp(resp, (data) => {
      const list =
        data.video_preview_play_info.live_transcoding_task_list.filter(
          (l) => l.url,
        )
      if (list.length === 0) {
        notify.error(t("home.preview.no_transcoding_video"))
        return
      }
      option.url = list[list.length - 1].url
      option.quality = list.map((item, i) => {
        return {
          html: item.template_id,
          url: item.url,
          default: i === list.length - 1,
        }
      })
      player = new Artplayer(option)
      floatingPlayer = new FloatingPlayer(player, (enabled) => {
        applyFloatUI(enabled)
      })
      documentPip = new DocumentPipPlayer(player, (enabled) => {
        applyFloatUI(enabled)
      })
      player.once("ready", () => applyFloatUI(floatingPlayer.enabled))
      // 官方修复：旧 switch 写法 true 会穿透到 false 导致自动全屏失效
      const auto_fullscreen = searchParams["auto_fullscreen"] === "true"
      player.on("ready", () => {
        player.fullscreen = auto_fullscreen
      })
      if (danmu) {
        player.on("artplayerPluginDanmuku:config", (option) => {
          const {
            speed,
            margin,
            opacity,
            mode,
            modes,
            fontSize,
            antiOverlap,
            synchronousPlayback,
            heatmap,
            visible,
          } = option as DanmukuOption
          localStorage.setItem(
            "danmuku_config",
            JSON.stringify({
              speed,
              margin,
              opacity,
              mode,
              modes,
              fontSize,
              antiOverlap,
              synchronousPlayback,
              heatmap,
              visible,
            }),
          )
        })
      }
      player.on("video:ended", () => {
        if (!autoNext()) return
        next_video()
      })
      interval = window.setInterval(resetPlayUrl, 1000 * 60 * 14)
    })
    player.on("error", () => {
      if (player.video.crossOrigin) {
        console.log(
          "Error detected. Trying to remove Cross-Origin attribute. Screenshot may not be available.",
        )
        player.video.crossOrigin = null
      }
    })
  })
  let interval: number
  let curSeek: number
  async function resetPlayUrl() {
    const resp = await post()
    handleResp(resp, async (data) => {
      const list =
        data.video_preview_play_info.live_transcoding_task_list.filter(
          (l) => l.url,
        )
      if (list.length === 0) {
        notify.error(t("home.preview.no_transcoding_video"))
        return
      }
      const quality = list.map((item, i) => {
        return {
          html: item.template_id,
          url: item.url,
          default: i === list.length - 1,
        }
      })
      option.quality = quality
      player.quality = quality
      curSeek = player.currentTime
      let curPlaying = player.playing
      await player.switchUrl(quality[quality.length - 1].url)
      if (!curPlaying) player.pause()
      setTimeout(() => {
        player.seek = curSeek
      }, 1000)
    })
  }
  onCleanup(() => {
    setShouldKeepState(false)
    closeEpisodePanel()
    floatingPlayer?.destroy()
    documentPip?.close()
    if (player) {
      player.fullscreenWeb = false
      player.fullscreen = false
      player.pip = false
      if (player.video) player.video.src = ""
      player.destroy()
    }
    window.clearInterval(interval)
  })
  const [autoNext, setAutoNext] = createSignal()
  const [warnVisible, setWarnVisible] = createSignal(false)
  return (
    <VideoBox onAutoNextChange={setAutoNext}>
      <Box w="$full" h="60vh" id="video-player" />
      <Show when={warnVisible()}>
        <Center w="100%" h="60vh" bgColor="black">
          <TiWarning size="4rem" />
        </Center>
      </Show>
    </VideoBox>
  )
}

export default Preview
