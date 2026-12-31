'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

type PermissionMode = 'read' | 'readwrite'
type PermissionStateLike = 'granted' | 'denied' | 'prompt'

interface FileHandleLike {
  kind: 'file'
  name: string
  getFile: () => Promise<File>
}

interface DirEntryHandleLike {
  kind: 'file' | 'directory'
  name: string
}

export interface DirHandleLike {
  kind: 'directory'
  name: string
  values: () => AsyncIterable<FileHandleLike | DirEntryHandleLike>
  queryPermission?: (descriptor: { mode: PermissionMode }) => Promise<PermissionStateLike>
  requestPermission?: (descriptor: { mode: PermissionMode }) => Promise<PermissionStateLike>
}

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (options?: {
    id?: string
    mode?: PermissionMode
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos'
  }) => Promise<DirHandleLike>
}

const DB_NAME = 'autoapp-screenshot-watcher'
const STORE_NAME = 'handles'
const HANDLE_KEY = 'screenshots-dir'
const POLL_INTERVAL_MS = 900
const MAX_DECODE_RETRIES = 5
const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i

const emptySubscribe = () => () => {}
const getDirectoryPickerSupport = () =>
  typeof window !== 'undefined' &&
  typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function'
const getServerDirectoryPickerSupport = () => false

function isValidImageName(name: string): boolean {
  if (!name || name.startsWith('.') || name.startsWith('~')) return false
  return IMAGE_EXT_RE.test(name)
}

function getFileKey(name: string, file: File): string {
  return `${name}::${file.lastModified}::${file.size}`
}

async function isImageDecodable(file: File): Promise<boolean> {
  if (file.size <= 0) return false
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      bitmap.close()
      return true
    } catch {
      return false
    }
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(true)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(false)
    }
    img.src = url
  })
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'))
  })
}

async function loadSavedDirectoryHandle(): Promise<DirHandleLike | null> {
  try {
    const db = await openHandleDb()
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const req = store.get(HANDLE_KEY)
      req.onsuccess = () => resolve((req.result as DirHandleLike) || null)
      req.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

async function saveDirectoryHandle(handle: DirHandleLike): Promise<void> {
  try {
    const db = await openHandleDb()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      const req = store.put(handle, HANDLE_KEY)
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
    })
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

interface UseScreenshotWatcherOptions {
  onNewScreenshots: (files: File[]) => void
}

export function useScreenshotWatcher({ onNewScreenshots }: UseScreenshotWatcherOptions) {
  const isSupported = useSyncExternalStore(
    emptySubscribe,
    getDirectoryPickerSupport,
    getServerDirectoryPickerSupport
  )
  const [isWatching, setIsWatching] = useState(false)
  const [folderName, setFolderName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const onNewScreenshotsRef = useRef(onNewScreenshots)
  useEffect(() => {
    onNewScreenshotsRef.current = onNewScreenshots
  }, [onNewScreenshots])

  const savedHandleRef = useRef<DirHandleLike | null>(null)
  const activeHandleRef = useRef<DirHandleLike | null>(null)
  const seenKeysRef = useRef<Set<string>>(new Set())
  const decodeRetriesRef = useRef<Map<string, number>>(new Map())
  const isWatchingRef = useRef(false)
  const isScanningRef = useRef(false)
  const pendingRescanRef = useRef(false)
  const intervalRef = useRef<number | null>(null)
  const cleanupListenersRef = useRef<(() => void) | null>(null)

  // Preload saved folder handle so click-time permission requests preserve user activation
  useEffect(() => {
    if (!isSupported) return

    let cancelled = false
    loadSavedDirectoryHandle().then((handle) => {
      if (!cancelled && handle) {
        savedHandleRef.current = handle
        setFolderName(handle.name)
      }
    })
    return () => {
      cancelled = true
    }
  }, [isSupported])

  const stopWatching = useCallback(() => {
    isWatchingRef.current = false
    pendingRescanRef.current = false
    setIsWatching(false)
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current()
      cleanupListenersRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => stopWatching()
  }, [stopWatching])

  const scanDirectory = useCallback(async () => {
    const handle = activeHandleRef.current
    if (!isWatchingRef.current || !handle) return
    if (isScanningRef.current) {
      pendingRescanRef.current = true
      return
    }

    isScanningRef.current = true
    try {
      do {
        pendingRescanRef.current = false
        const candidates: Array<{ key: string; file: File }> = []

        for await (const entry of handle.values()) {
          if (!isWatchingRef.current) break
          if (entry.kind !== 'file' || !isValidImageName(entry.name)) continue

          const file = await (entry as FileHandleLike).getFile()
          const key = getFileKey(entry.name, file)
          if (seenKeysRef.current.has(key)) continue

          // Wait if Windows is still flushing the screenshot to disk
          if (file.size === 0) continue

          const decodable = await isImageDecodable(file)
          if (!decodable) {
            const attempts = (decodeRetriesRef.current.get(key) || 0) + 1
            if (attempts >= MAX_DECODE_RETRIES) {
              seenKeysRef.current.add(key)
              decodeRetriesRef.current.delete(key)
            } else {
              decodeRetriesRef.current.set(key, attempts)
            }
            continue
          }

          decodeRetriesRef.current.delete(key)
          seenKeysRef.current.add(key)
          candidates.push({ key, file })
        }

        if (candidates.length > 0 && isWatchingRef.current) {
          candidates.sort((a, b) => (
            a.file.lastModified - b.file.lastModified || a.file.name.localeCompare(b.file.name)
          ))
          onNewScreenshotsRef.current(candidates.map(c => c.file))
        }
      } while (pendingRescanRef.current && isWatchingRef.current)
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : ''
      if (name === 'NotAllowedError' || name === 'NotFoundError') {
        setError('Se perdió el acceso a la carpeta de screenshots. Hacé clic en Screenshots para volver a vincularla.')
        stopWatching()
      }
    } finally {
      isScanningRef.current = false
      pendingRescanRef.current = false
    }
  }, [stopWatching])

  const snapshotExistingFiles = useCallback(async (handle: DirHandleLike) => {
    const baseline = new Set<string>()
    for await (const entry of handle.values()) {
      if (entry.kind !== 'file' || !isValidImageName(entry.name)) continue
      const file = await (entry as FileHandleLike).getFile()
      baseline.add(getFileKey(entry.name, file))
    }
    seenKeysRef.current = baseline
    decodeRetriesRef.current.clear()
  }, [])

  const startWatching = useCallback(async (options?: { forcePick?: boolean }): Promise<boolean> => {
    const win = window as WindowWithDirectoryPicker
    if (typeof win.showDirectoryPicker !== 'function') {
      setError('La captura automática de carpeta requiere Chrome o Edge en escritorio.')
      return false
    }

    setError(null)
    let forcePick = Boolean(options?.forcePick)

    for (let attempt = 0; attempt < 2; attempt++) {
      let handle: DirHandleLike | null = forcePick ? null : savedHandleRef.current

      try {
        if (handle) {
          let perm: PermissionStateLike = 'prompt'
          if (handle.queryPermission) {
            perm = await handle.queryPermission({ mode: 'read' })
          }
          if (perm !== 'granted' && handle.requestPermission) {
            perm = await handle.requestPermission({ mode: 'read' })
          }
          if (perm !== 'granted') {
            handle = null
          }
        }

        if (!handle) {
          handle = await win.showDirectoryPicker({
            id: 'autoapp-screenshots',
            mode: 'read',
            startIn: 'pictures'
          })
        }

        await snapshotExistingFiles(handle)

        savedHandleRef.current = handle
        activeHandleRef.current = handle
        setFolderName(handle.name)
        void saveDirectoryHandle(handle)

        stopWatching()
        isWatchingRef.current = true
        setIsWatching(true)

        intervalRef.current = window.setInterval(() => {
          void scanDirectory()
        }, POLL_INTERVAL_MS)

        const handleFocusOrVisible = () => {
          if (document.visibilityState === 'visible') {
            void scanDirectory()
          }
        }
        window.addEventListener('focus', handleFocusOrVisible)
        document.addEventListener('visibilitychange', handleFocusOrVisible)
        cleanupListenersRef.current = () => {
          window.removeEventListener('focus', handleFocusOrVisible)
          document.removeEventListener('visibilitychange', handleFocusOrVisible)
        }

        return true
      } catch (err: unknown) {
        const errName = err instanceof Error ? err.name : ''
        if (errName === 'AbortError') {
          return false
        }
        // If cached handle pointed to a deleted/moved folder, retry once with directory picker
        if (errName === 'NotFoundError' && !forcePick) {
          savedHandleRef.current = null
          forcePick = true
          continue
        }
        setError('No se pudo acceder a la carpeta de screenshots. Verificá los permisos e intentá de nuevo.')
        return false
      }
    }

    return false
  }, [scanDirectory, snapshotExistingFiles, stopWatching])

  return {
    isSupported,
    isWatching,
    folderName,
    error,
    startWatching,
    stopWatching,
    scanNow: scanDirectory
  }
}
