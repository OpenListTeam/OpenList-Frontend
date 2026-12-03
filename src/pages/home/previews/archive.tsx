import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbSeparator,
  VStack,
  Text,
  Divider,
  HStack,
  Icon,
  useColorMode,
  Button,
} from "@hope-ui/solid"
import { Motion } from "solid-motionone"
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  Suspense,
  onCleanup,
  type Component,
} from "solid-js"
import { Dynamic } from "solid-js/web"
import {
  getMainColor,
  local,
  me,
  OrderBy,
  password,
  objStore,
  ObjStore,
} from "~/store"
import {
  Obj,
  ObjTree,
  UserMethods,
  UserPermissions,
  ObjType,
  ArchiveObj,
  Resp,
} from "~/types"
import { useFetch, useRouter, useT, useUtil, useLink } from "~/hooks"
import { ListTitle } from "~/pages/home/folder/List"
import { cols } from "~/pages/home/folder/ListItem"
import { Error, MaybeLoading, FullLoading, SelectWrapper } from "~/components"
import { ArchiveCover } from "~/components/ArchiveCover"
import { OpenWith } from "../file/open-with"
import { getPreviews } from "."
import {
  bus,
  formatDate,
  fsArchiveList,
  fsArchiveMeta,
  getFileSize,
  handleRespWithoutNotify,
  hoverColor,
} from "~/utils"
import naturalSort from "typescript-natural-sort"
import Password from "~/pages/home/Password"
import { useSelectWithMouse } from "~/pages/home/folder/helper"
import { getIconByObj } from "~/utils/icon"
import createMutex from "~/utils/mutex"
import { Item, Menu, useContextMenu } from "solid-contextmenu"
import { ImageUrlCache, runWhenIdle } from "~/utils/image_url_cache"
import { TbCopy, TbLink } from "solid-icons/tb"
import { AiOutlineCloudDownload } from "solid-icons/ai"
import { Operations } from "~/pages/home/toolbar/operations"
import "solid-contextmenu/dist/style.css"

const download = (url: string) => {
  window.open(url, "_blank")
}

/* ============================================================
 *  图片网格
 * ============================================================ */

type ImageGridProps = {
  images: ArchiveObj[]
  rawLink: (obj: ArchiveObj) => string
  onImageClick: (name: string) => void
}

const ImageGrid = (props: ImageGridProps) => {
  return (
    <div
      style={{
        display: "grid",
        "grid-template-columns": "repeat(auto-fill, minmax(140px, 1fr))",
        gap: "8px",
        width: "100%",
        padding: "8px",
      }}
    >
      <For each={props.images}>
        {(img) => {
          const url = () => props.rawLink(img)
          return (
            <div
              style={{
                cursor: "pointer",
                "border-radius": "8px",
                overflow: "hidden",
                "background-color": "var(--hope-colors-neutral2)",
                transition: "transform 0.2s",
              }}
              onMouseEnter={(e: {
                currentTarget: { style: { transform: string } }
              }) => {
                e.currentTarget.style.transform = "scale(1.03)"
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = "scale(1)"
              }}
              onClick={() => props.onImageClick(img.name)}
              title={img.name}
            >
              <img
                src={url()}
                alt={img.name}
                loading="lazy"
                style={{
                  width: "100%",
                  height: "120px",
                  "object-fit": "cover",
                  display: "block",
                }}
                onError={(e) => {
                  e.currentTarget.style.display = "none"
                }}
              />
              <div
                style={{
                  padding: "4px 6px",
                  "font-size": "12px",
                  overflow: "hidden",
                  "text-overflow": "ellipsis",
                  "white-space": "nowrap",
                }}
              >
                {img.name}
              </div>
            </div>
          )
        }}
      </For>
    </div>
  )
}

/* ============================================================
 *  归档文件网格（压缩包封面）
 * ============================================================ */

type ArchiveGridProps = {
  objs: Obj[]
  pathname: string
  password: string
  jumpCallback: (obj: Obj) => void
  rawLink: (obj: ArchiveObj) => string
}

const ArchiveGrid = (props: ArchiveGridProps) => {
  return (
    <div
      style={{
        display: "grid",
        "grid-template-columns": "repeat(auto-fill, minmax(140px, 1fr))",
        gap: "8px",
        width: "100%",
        padding: "8px",
      }}
    >
      <For each={props.objs}>
        {(obj) => {
          const isArchive = () => obj.type === ObjType.ARCHIVE
          const isImage = () => obj.type === ObjType.IMAGE
          const isDir = () => obj.is_dir

          return (
            <div
              style={{
                cursor: "pointer",
                "border-radius": "8px",
                overflow: "hidden",
                "background-color": "var(--hope-colors-neutral2)",
                transition: "transform 0.2s",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = "scale(1.03)"
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = "scale(1)"
              }}
              onClick={() => {
                if (isDir()) {
                  props.jumpCallback(obj)
                } else if (isArchive()) {
                  props.jumpCallback(obj)
                }
              }}
              title={obj.name}
            >
              <div style={{ height: "120px" }}>
                <Show
                  when={isArchive()}
                  fallback={
                    <Show
                      when={isImage()}
                      fallback={
                        <div
                          style={{
                            width: "100%",
                            height: "100%",
                            display: "flex",
                            "align-items": "center",
                            "justify-content": "center",
                          }}
                        >
                          <Icon
                            as={getIconByObj(obj)}
                            boxSize="$8"
                            color={getMainColor()}
                          />
                        </div>
                      }
                    >
                      <img
                        src={props.rawLink({
                          ...obj,
                          sign: "",
                          inner_path: "",
                          archive: obj as ArchiveObj,
                          pass: "",
                        } as ArchiveObj)}
                        loading="lazy"
                        style={{
                          width: "100%",
                          height: "100%",
                          "object-fit": "cover",
                          display: "block",
                        }}
                        onError={(e) => {
                          e.currentTarget.style.display = "none"
                        }}
                      />
                    </Show>
                  }
                >
                  <ArchiveCover
                    obj={obj}
                    pathname={props.pathname}
                    password={props.password}
                    height={120}
                  />
                </Show>
              </div>
              <div
                style={{
                  padding: "4px 6px",
                  "font-size": "12px",
                  overflow: "hidden",
                  "text-overflow": "ellipsis",
                  "white-space": "nowrap",
                }}
              >
                {obj.name}
              </div>
            </div>
          )
        }}
      </For>
    </div>
  )
}

/* ============================================================
 *  列表项
 * ============================================================ */

type ListItemProps = {
  obj: Obj
  index: number
  jumpCallback: () => void
  innerPath: string
  url?: string
  pass: string
  onFileClick?: () => void
}

const ListItem = (props: ListItemProps) => {
  const { show } = useContextMenu({ id: 2 })
  const { isMouseSupported } = useSelectWithMouse()
  const filenameStyle = () => local["list_item_filename_overflow"]
  return (
    <Motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.2 }}
      style={{
        width: "100%",
      }}
    >
      <HStack
        class="list-item viselect-item"
        data-index={props.index}
        w="$full"
        p="$2"
        rounded="$lg"
        transition="all 0.3s"
        _hover={{
          transform: "scale(1.01)",
          bgColor: hoverColor(),
        }}
        cursor={!isMouseSupported() ? "pointer" : "default"}
        on:click={(_: MouseEvent) => {
          if (props.obj.is_dir) {
            props.jumpCallback()
          } else if (!props.obj.is_dir && props.onFileClick) {
            props.onFileClick()
          }
        }}
        onContextMenu={(e: MouseEvent) => {
          show(e, { props: props })
        }}
      >
        <HStack class="name-box" spacing="$1" w={cols[0].w}>
          <Icon
            class="icon"
            boxSize="$6"
            color={getMainColor()}
            as={getIconByObj(props.obj)}
            mr="$1"
          />
          <Text
            class="name"
            css={{
              wordBreak: "break-all",
              whiteSpace: filenameStyle() === "multi_line" ? "unset" : "nowrap",
              "overflow-x":
                filenameStyle() === "scrollable" ? "auto" : "hidden",
              textOverflow:
                filenameStyle() === "ellipsis" ? "ellipsis" : "unset",
              "scrollbar-width": "none",
              "&::-webkit-scrollbar": {
                display: "none",
              },
            }}
            title={props.obj.name}
          >
            {props.obj.name}
          </Text>
        </HStack>
        <Text class="size" w={cols[1].w} textAlign={cols[1].textAlign as any}>
          {getFileSize(props.obj.size)}
        </Text>
        <Text
          class="modified"
          display={{ "@initial": "none", "@md": "inline" }}
          w={cols[2].w}
          textAlign={cols[2].textAlign as any}
        >
          {formatDate(props.obj.modified)}
        </Text>
      </HStack>
    </Motion.div>
  )
}

/* ============================================================
 *  右键菜单
 * ============================================================ */

const operations: Operations = {
  extract: { icon: TbCopy, color: "$success9" },
  copy_link: { icon: TbLink, color: "$info9" },
  download: { icon: AiOutlineCloudDownload, color: "$primary9" },
}

const ContextMenu = () => {
  const { copy } = useUtil()
  const { colorMode } = useColorMode()
  const { isShare } = useRouter()
  return (
    <Menu
      id={2}
      animation="scale"
      theme={colorMode() !== "dark" ? "light" : "dark"}
      style="z-index: var(--hope-zIndices-popover)"
    >
      <Item
        hidden={({ props }) => {
          return props.obj.is_dir
        }}
        onClick={({ props }) => {
          download(props.url)
        }}
      >
        <ItemContent name="download" />
      </Item>
      <Item
        hidden={({ props }) => {
          return props.obj.is_dir
        }}
        onClick={({ props }) => {
          copy(props.url)
        }}
      >
        <ItemContent name="copy_link" />
      </Item>
      <Item
        hidden={() => {
          const index = UserPermissions.findIndex(
            (item) => item === "decompress",
          )
          return !isShare() && !UserMethods.can(me(), index)
        }}
        onClick={({ props }) => {
          bus.emit(
            "extract",
            JSON.stringify({ inner: props.innerPath, pass: props.pass }),
          )
        }}
      >
        <ItemContent name="extract" />
      </Item>
    </Menu>
  )
}

const ItemContent = (props: { name: string }) => {
  const t = useT()
  return (
    <HStack spacing="$2">
      <Icon
        p={operations[props.name].p ? "$1" : undefined}
        as={operations[props.name].icon}
        boxSize="$7"
        color={operations[props.name].color}
      />
      <Text>{t(`home.toolbar.${props.name}`)}</Text>
    </HStack>
  )
}

/* ============================================================
 *  Preview 主组件
 * ============================================================ */

type List = {
  [name: string]: Obj & { children: List | null }
}

type ViewMode = "list" | "grid"

const Preview = () => {
  const t = useT()
  const { pathname } = useRouter()
  const { rawLink } = useLink()
  const [metaLoading, fetchMeta] = useFetch(fsArchiveMeta)
  const [listLoading, fetchList] = useFetch(fsArchiveList)
  const loading = createMemo(() => {
    return metaLoading() || listLoading()
  })
  let archive_pass = ""
  let raw_url = ""
  let sign = ""
  let list: List | null = null
  const [error, setError] = createSignal("")
  const [wrongPassword, setWrongPassword] = createSignal(false)
  const [requiringPassword, setRequiringPassword] = createSignal(false)
  const [comment, setComment] = createSignal("")
  const [innerPaths, setInnerPaths] = createSignal<string[]>([])
  const [orderBy, setOrderBy] = createSignal<OrderBy>()
  const [reverse, setReverse] = createSignal(false)
  const [extractFolder, setExtractFolder] = createSignal<"" | "front" | "back">(
    "",
  )
  const [selectedFile, setSelectedFile] = createSignal<string>("")
  const [selectedPreviewKey, setSelectedPreviewKey] = createSignal("")
  const [scale, setScale] = createSignal(1)
  const [viewMode, setViewMode] = createSignal<ViewMode>("list")
  let previewRef: HTMLDivElement | undefined
  const getObjsMutex = createMutex()

  const toList = (tree: ObjTree[] | Obj[]): List => {
    let l: List = {}
    tree.forEach((item: any) => {
      l[item.name] = {
        ...item,
        children: item.children ? toList(item.children) : null,
      }
    })
    return l
  }

  const handleErrorResponse = (message: string, code: number | undefined) => {
    if (code === 202) {
      batch(() => {
        if (archive_pass !== "") {
          setWrongPassword(true)
        }
        setRequiringPassword(true)
        setError("")
      })
    } else {
      setError(message)
    }
  }

  const dealWithError = <T,>(resp: Resp<T>): boolean => {
    let err = true
    handleRespWithoutNotify(resp, () => (err = false), handleErrorResponse)
    return err
  }

  const getObjs = async (innerPath: string[]) => {
    await getObjsMutex.acquire()
    if (requiringPassword() && archive_pass === "") {
      getObjsMutex.release()
      return []
    }
    if (raw_url === "") {
      const resp = await fetchMeta(pathname(), password(), archive_pass)
      if (dealWithError(resp)) {
        getObjsMutex.release()
        return []
      }
      if (resp.data.content !== null) {
        list = toList(resp.data.content)
      }
      raw_url = resp.data.raw_url
      sign = resp.data.sign
      setComment(resp.data.comment)
      if (resp.data.sort !== undefined) {
        let order: OrderBy | undefined = undefined
        if (resp.data.sort.order_by !== "") {
          order = resp.data.sort.order_by
        }
        let re = resp.data.sort.order_direction === "desc"
        let ef = resp.data.sort.extract_folder
        batch(() => {
          setOrderBy(order)
          setReverse(re)
          setExtractFolder(ef)
        })
      }
      if (resp.data.encrypted && archive_pass === "") {
        batch(() => {
          setRequiringPassword(true)
          setError("")
        })
        getObjsMutex.release()
        return []
      }
    }
    if (list === null) {
      const resp = await fetchList(pathname(), password(), archive_pass, "/")
      if (dealWithError(resp)) {
        getObjsMutex.release()
        return []
      }
      list = toList(resp.data.content)
    }
    let l = list
    for (let i = 0; i < innerPath.length; i++) {
      if (l[innerPath[i]].children === null) {
        const resp = await fetchList(
          pathname(),
          password(),
          archive_pass,
          "/" + innerPath.slice(0, i + 1).join("/"),
        )
        if (dealWithError(resp)) {
          getObjsMutex.release()
          return []
        }
        l[innerPath[i]].children = toList(resp.data.content)
      }
      l = l[innerPath[i]].children!
    }
    batch(() => {
      setRequiringPassword(false)
      setWrongPassword(false)
      setError("")
    })
    getObjsMutex.release()
    return Object.values(l)
  }

  const [objs, setObjs] = createSignal<Obj[]>([])
  createEffect(() => {
    getObjs(innerPaths()).then((ret) => setObjs(ret))
  })
  const refresh = () => {
    getObjs(innerPaths()).then((ret) => setObjs(ret))
  }
  refresh()

  const sortedObjs = () => {
    let ret = objs()
    if (orderBy()) {
      ret = ret.sort((a, b) => {
        return (reverse() ? -1 : 1) * naturalSort(a[orderBy()!], b[orderBy()!])
      })
    }
    let ef = extractFolder()
    if (ef !== "") {
      let dir: Obj[] = []
      let file: Obj[] = []
      ret.forEach((o) => (o.is_dir ? dir : file).push(o))
      ret = ef === "front" ? dir.concat(file) : file.concat(dir)
    }
    return ret
  }

  const buildInnerUrl = (name: string) => {
    const innerPath =
      (innerPaths().length > 0 ? "/" + innerPaths().join("/") : "") + "/" + name
    return innerPath
  }

  const buildObjWithInner = (obj: Obj): ArchiveObj => {
    const innerPath =
      innerPaths().length > 0 ? "/" + innerPaths().join("/") : ""

    return {
      ...obj,
      sign: sign,
      inner_path: innerPath,
      archive: originalObj,
      pass: archive_pass,
    }
  }

  const sortObjs = (orderBy: OrderBy, reverse?: boolean) => {
    batch(() => {
      setExtractFolder("")
      setOrderBy(orderBy)
      if (reverse !== undefined) {
        setReverse(reverse)
      }
    })
  }

  const files = createMemo(() =>
    sortedObjs()
      .filter((obj) => !obj.is_dir)
      .map((f) => buildObjWithInner(f)),
  )

  const imageFiles = createMemo(() =>
    files().filter((f) => f.type === ObjType.IMAGE),
  )

  // 整包只有图片（且确实有文件）时，进入即直接看第一张图。
  // 注意不能用 imageFiles().length > 0：混有其它文件时那样会误判。
  const onlyImages = createMemo(
    () => files().length > 0 && files().every((f) => f.type === ObjType.IMAGE),
  )

  const previews = createMemo(() => {
    const file = files().find((f) => f.name === selectedFile())
    if (!file) return []

    return getPreviews({ ...file, provider: objStore.provider })
  })

  const currentPreview = createMemo(() => {
    const p = previews()
    if (p.length === 0) return null
    if (selectedPreviewKey()) {
      const found = p.find((item) => item.key === selectedPreviewKey())
      if (found) return found
    }
    return p[0]
  })

  const originalObj: ArchiveObj = {
    ...objStore.obj,
    inner_path: undefined,
    archive: undefined,
  }
  const originalRawUrl = objStore.raw_url

  // URLs already warmed into the browser cache (bounded, so a long session cannot grow without limit). Flipping back
  // to a visited image reuses its URL and is served from the browser cache, with no extra /ae extract request; the
  // immediate neighbours are warmed during idle time so the next flip is instant.
  const warmedUrls = new ImageUrlCache<string>({ maxEntries: 40 })
  let cancelPrefetch: (() => void) | undefined

  const urlFor = (f: ArchiveObj): string =>
    warmedUrls.get(f.path ?? f.name) ?? rawLink(f)

  const prefetchNeighbours = (name: string) => {
    cancelPrefetch?.()
    const list = files()
    const i = list.findIndex((f) => f.name === name)
    if (i < 0) return
    cancelPrefetch = runWhenIdle(() => {
      for (const j of [i - 1, i + 1]) {
        const f = list[j]
        if (!f) continue
        const key = f.path ?? f.name
        if (warmedUrls.has(key)) continue
        const url = rawLink(f)
        warmedUrls.set(key, url)
        const img = new Image()
        img.src = url // fetch + decode into the browser cache; no DOM insertion
      }
    })
  }

  const changeFile = (name: string) => {
    batch(() => {
      setScale(1)
      if (name === "") {
        ObjStore.setObj(originalObj)
        ObjStore.setRawUrl(originalRawUrl)
        setSelectedFile("")
        cancelPrefetch?.()
      } else {
        const file = files().find((f) => f.name === name)
        if (file) {
          const innerUrl = urlFor(file)
          warmedUrls.set(file.path ?? file.name, innerUrl)
          ObjStore.setObj(file)
          ObjStore.setRawUrl(innerUrl)
          setSelectedFile(name)
          prefetchNeighbours(name)
        }
      }
    })
  }

  // 纯图片包：文件列表一到就自动打开第一张图。
  // 不跳路由、不显示 loading，直接在当前预览组件里切换，做到"无缝进去"。
  // 只自动打开一次：用户从图片点面包屑回到列表后不再被强行拉回图片。
  let hasAutoOpened = false
  createEffect(() => {
    if (requiringPassword() || error() !== "") return
    if (hasAutoOpened || selectedFile() || !onlyImages()) return
    hasAutoOpened = true
    changeFile(files()[0].name)
  })

  const currentIndex = createMemo(() =>
    files().findIndex((f) => f.name === selectedFile()),
  )

  const navigateFile = (offset: number) => {
    const list = files()
    if (list.length === 0) return
    let idx = currentIndex()
    if (idx < 0) return
    idx = (idx + offset + list.length) % list.length
    changeFile(list[idx].name)
  }

  const handleWheel = (e: WheelEvent) => {
    if (!selectedFile()) return

    if (e.ctrlKey) {
      e.preventDefault()
      e.stopPropagation()
      const delta = e.deltaY < 0 ? 0.1 : -0.1
      setScale((s) => Math.min(5, Math.max(0.2, s + delta)))
    } else {
      e.preventDefault()
      e.stopPropagation()
      if (e.deltaY < 0) {
        navigateFile(-1)
      } else if (e.deltaY > 0) {
        navigateFile(1)
      }
    }
  }

  onCleanup(() => {
    ObjStore.setObj(originalObj)
    ObjStore.setRawUrl(originalRawUrl)
    cancelPrefetch?.()
    warmedUrls.clear()
  })

  createEffect(() => {
    selectedFile()
    setSelectedPreviewKey("")
  })

  const jumpToObj = (obj: Obj) => {
    if (obj.is_dir) {
      setInnerPaths(innerPaths().concat(obj.name))
    } else {
      changeFile(obj.name)
    }
  }

  return (
    <VStack spacing="$2" w="$full">
      <Breadcrumb pl="$2" pr="$2" w="$full">
        <BreadcrumbItem>
          <BreadcrumbLink
            currentPage={innerPaths().length === 0 && !selectedFile()}
            on:click={() => {
              setInnerPaths([])
              changeFile("")
            }}
          >
            .
          </BreadcrumbLink>
        </BreadcrumbItem>
        <For each={innerPaths()}>
          {(name, i) => (
            <BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbLink
                currentPage={innerPaths().length === i() + 1 && !selectedFile()}
                on:click={() => {
                  setInnerPaths(innerPaths().slice(0, i() + 1))
                  changeFile("")
                }}
              >
                {name}
              </BreadcrumbLink>
            </BreadcrumbItem>
          )}
        </For>
        <Show when={selectedFile()}>
          <BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbLink currentPage={true}>{selectedFile()}</BreadcrumbLink>
          </BreadcrumbItem>
        </Show>
      </Breadcrumb>

      <Switch>
        <Match when={error() !== ""}>
          <Error msg={error()} disableColor />
        </Match>

        <Match when={requiringPassword()}>
          <Password
            title={t("home.toolbar.archive.input_password")}
            password={() => archive_pass}
            setPassword={(s) => (archive_pass = s)}
            enterCallback={() => refresh()}
          >
            <Show when={wrongPassword()}>
              <Text color="$danger9">
                {t("home.toolbar.archive.incorrect_password")}
              </Text>
            </Show>
          </Password>
        </Match>

        <Match when={!requiringPassword() && error() === ""}>
          <Show
            when={selectedFile()}
            fallback={
              <VStack class="list" w="$full" spacing="$1">
                <HStack
                  w="$full"
                  justifyContent="space-between"
                  alignItems="center"
                  px="$2"
                >
                  <ListTitle sortCallback={sortObjs} disableCheckbox />
                  <HStack spacing="$1">
                    <Button
                      size="xs"
                      variant={viewMode() === "list" ? "solid" : "ghost"}
                      on:click={() => setViewMode("list")}
                    >
                      {t("home.preview.view_list")}
                    </Button>
                    <Button
                      size="xs"
                      variant={viewMode() === "grid" ? "solid" : "ghost"}
                      on:click={() => setViewMode("grid")}
                    >
                      {t("home.preview.view_grid")}
                    </Button>
                  </HStack>
                </HStack>

                <Show when={viewMode() === "list"}>
                  <For each={sortedObjs()}>
                    {(obj, i) => {
                      const objWithInner = buildObjWithInner(obj)
                      let url = !obj.is_dir ? urlFor(objWithInner) : undefined
                      let innerPath = buildInnerUrl(obj.name)
                      return (
                        <ListItem
                          obj={obj}
                          index={i()}
                          jumpCallback={() =>
                            setInnerPaths(innerPaths().concat(obj.name))
                          }
                          innerPath={innerPath}
                          url={url}
                          pass={archive_pass}
                          onFileClick={() => changeFile(obj.name)}
                        />
                      )
                    }}
                  </For>
                </Show>

                <Show when={viewMode() === "grid"}>
                  <Show
                    when={onlyImages()}
                    fallback={
                      <ArchiveGrid
                        objs={sortedObjs()}
                        pathname={pathname()}
                        password={password()}
                        jumpCallback={jumpToObj}
                        rawLink={rawLink}
                      />
                    }
                  >
                    <ImageGrid
                      images={imageFiles()}
                      rawLink={rawLink}
                      onImageClick={(name) => changeFile(name)}
                    />
                  </Show>
                </Show>

                <ContextMenu />
              </VStack>
            }
          >
            <VStack w="$full" spacing="$2" alignItems="center">
              <Show when={currentPreview()}>
                <div
                  ref={(el) => (previewRef = el)}
                  on:wheel={{
                    handleEvent: handleWheel,
                    passive: false,
                  }}
                  style={{ width: "100%", overflow: "hidden" }}
                >
                  <div
                    style={{
                      transform: `scale(${scale()})`,
                      "transform-origin": "center center",
                      transition: "transform 0.1s",
                      width: "100%",
                    }}
                  >
                    <Dynamic
                      component={
                        currentPreview()?.component as Component<{
                          images?: Obj[]
                          navigate?: (name: string) => void
                        }>
                      }
                      images={files().filter((f) => f.type === ObjType.IMAGE)}
                      navigate={(name: string) => {
                        changeFile(name)
                      }}
                    />
                  </div>
                </div>
              </Show>
              <HStack w="$full" justifyContent="center" spacing="$2" p="$2">
                <Show when={previews().length > 1}>
                  <SelectWrapper
                    value={currentPreview()?.key || ""}
                    onChange={(value) => setSelectedPreviewKey(String(value))}
                    options={previews().map((p) => ({
                      value: p.key,
                      label: p.name,
                    }))}
                  />
                </Show>
                <OpenWith />
              </HStack>
            </VStack>
          </Show>
        </Match>
      </Switch>

      <Show when={comment() !== ""}>
        <Divider />
        <Text w="$full" pl="$1" pr="$1">
          {comment()}
        </Text>
      </Show>
    </VStack>
  )
}

export default Preview
