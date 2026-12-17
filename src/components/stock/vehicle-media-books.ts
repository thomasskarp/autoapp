export interface VehiclePhotoBook {
  id: string
  vehicleId: string
  name: string
  photos: string[]
  coverPhoto?: string
  isDefault?: boolean
  createdAt: string
}

export interface VehicleReelItem {
  id: string
  vehicleId: string
  name: string
  videoUrl?: string
  thumbnailUrl?: string
  aspectRatio?: '9:16'
  isDefault?: boolean
  createdAt: string
}

export interface VehicleVideoItem {
  id: string
  vehicleId: string
  name: string
  videoUrl?: string
  thumbnailUrl?: string
  aspectRatio?: '1:1' | '16:9'
  isDefault?: boolean
  createdAt: string
}

// ─── PHOTO BOOKS STORAGE & HELPERS ─────────────────────────────────────────────

function createDefaultBook(vehicleId: string, defaultPhotos: string[]): VehiclePhotoBook {
  return {
    id: `book-default-${vehicleId || 'default'}`,
    vehicleId,
    name: 'Book Principal',
    photos: defaultPhotos,
    coverPhoto: defaultPhotos[0] || '',
    isDefault: true,
    createdAt: new Date().toISOString()
  }
}

function mergeDefaultBook(
  savedDefault: VehiclePhotoBook | undefined,
  fallbackDefault: VehiclePhotoBook,
  defaultPhotos: string[]
): VehiclePhotoBook {
  const base = savedDefault || fallbackDefault
  const mergedPhotos = defaultPhotos.length > 0 ? defaultPhotos : (savedDefault?.photos || [])
  return {
    ...base,
    isDefault: true,
    photos: mergedPhotos,
    coverPhoto: mergedPhotos[0] || ''
  }
}

export function getVehicleBooks(vehicleId: string, defaultPhotos: string[]): VehiclePhotoBook[] {
  const defaultBook = createDefaultBook(vehicleId, defaultPhotos)

  if (typeof window === 'undefined' || !vehicleId) {
    return [defaultBook]
  }

  try {
    const raw = localStorage.getItem(`autoapp_vehicle_books_${vehicleId}`)
    if (raw !== null) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        const customBooks = parsed.filter((b: VehiclePhotoBook) => !b.isDefault)
        const savedDefault = parsed.find((b: VehiclePhotoBook) => b.isDefault)

        // Si el usuario eliminó explícitamente el book principal, no volver a recrearlo
        if (!savedDefault) {
          return customBooks
        }

        // Asegurar que el book de stock mantenga su nombre/id y tenga las fotos actualizadas del vehículo
        const mergedDefault = mergeDefaultBook(savedDefault, defaultBook, defaultPhotos)
        return [mergedDefault, ...customBooks]
      }
    }
  } catch (e) {
    console.warn('Error reading vehicle books:', e)
  }

  return [defaultBook]
}

/**
 * Consulta los books guardados en la nube (Supabase) y sincroniza con localStorage.
 * Si el dispositivo local tiene books que aún no se subieron a la nube (ej: cargados desde el celular),
 * los fusiona y los sube a la base de datos automáticamente.
 */
export async function fetchVehicleBooks(vehicleId: string, defaultPhotos: string[]): Promise<VehiclePhotoBook[]> {
  const defaultBook = createDefaultBook(vehicleId, defaultPhotos)

  if (typeof window === 'undefined' || !vehicleId) {
    return [defaultBook]
  }

  // 1. Obtener libros locales existentes para detectar cambios pendientes o eliminación del Book Principal
  let localCustomBooks: VehiclePhotoBook[] = []
  let localDeletedDefault = false
  try {
    const rawLocal = localStorage.getItem(`autoapp_vehicle_books_${vehicleId}`)
    if (rawLocal !== null) {
      const parsed = JSON.parse(rawLocal)
      if (Array.isArray(parsed)) {
        localCustomBooks = parsed.filter((b: VehiclePhotoBook) => !b.isDefault)
        localDeletedDefault = !parsed.some((b: VehiclePhotoBook) => b.isDefault)
      }
    }
  } catch {}

  try {
    const res = await fetch(`/api/vehicles/books?vehicleId=${encodeURIComponent(vehicleId)}`, {
      cache: 'no-store'
    })
    const data = await res.json()

    if (data.success && Array.isArray(data.books)) {
      const remoteHasRecord = data.initialized === true || data.books.length > 0
      const remoteSavedDefault = data.books.find((b: VehiclePhotoBook) => b.isDefault)
      const remoteCustomBooks: VehiclePhotoBook[] = data.books.filter((b: VehiclePhotoBook) => !b.isDefault)
      const remoteDeletedDefault = remoteHasRecord && !remoteSavedDefault

      const finalCustomBooks = [...remoteCustomBooks]
      let needsSyncToServer = false

      // Fusionar libros locales no presentes en el servidor (ej: creados offline o en celular previo al sync)
      for (const localBook of localCustomBooks) {
        const exists = finalCustomBooks.some(rb => rb.id === localBook.id || rb.name === localBook.name)
        if (!exists) {
          finalCustomBooks.push(localBook)
          needsSyncToServer = true
        }
      }

      const shouldOmitDefault = remoteDeletedDefault || (!remoteHasRecord && localDeletedDefault)
      if (!remoteHasRecord && localDeletedDefault) {
        needsSyncToServer = true
      }

      let fullList: VehiclePhotoBook[]
      if (shouldOmitDefault) {
        fullList = finalCustomBooks
      } else {
        const mergedDefault = mergeDefaultBook(remoteSavedDefault, defaultBook, defaultPhotos)
        fullList = [mergedDefault, ...finalCustomBooks]
      }

      // Guardar en localStorage para acceso inmediato posterior
      localStorage.setItem(`autoapp_vehicle_books_${vehicleId}`, JSON.stringify(fullList))

      // Si había libros locales o eliminación pendiente, subirlos a la nube
      if (needsSyncToServer) {
        saveVehicleBooks(vehicleId, fullList).catch(() => {})
      }

      return fullList
    }
  } catch (err) {
    console.warn('[fetchVehicleBooks] Error consultando libros en la nube, usando local:', err)
  }

  return getVehicleBooks(vehicleId, defaultPhotos)
}

export async function saveVehicleBooks(vehicleId: string, books: VehiclePhotoBook[]): Promise<void> {
  if (typeof window === 'undefined' || !vehicleId) return

  // 1. Guardar inmediatamente en localStorage (UI instantánea)
  try {
    localStorage.setItem(`autoapp_vehicle_books_${vehicleId}`, JSON.stringify(books))
  } catch (e) {
    console.warn('Error saving vehicle books locally:', e)
  }

  // 2. Persistir en la nube (Supabase) para sincronización entre celular y PC
  try {
    await fetch('/api/vehicles/books', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vehicleId, books })
    })
  } catch (e) {
    console.warn('Error syncing vehicle books to cloud:', e)
  }
}

// ─── REELS STORAGE & HELPERS ───────────────────────────────────────────────────

export function getVehicleReels(vehicleId: string, defaultCover?: string): VehicleReelItem[] {
  const defaultReels: VehicleReelItem[] = [
    {
      id: `reel-dinamico-${vehicleId || 'default'}`,
      vehicleId,
      name: 'Reel Dinámico (9:16)',
      thumbnailUrl: defaultCover || '',
      aspectRatio: '9:16',
      isDefault: true,
      createdAt: new Date().toISOString()
    },
    {
      id: `reel-comercial-${vehicleId || 'default'}`,
      vehicleId,
      name: 'Reel Comercial / Promo',
      thumbnailUrl: defaultCover || '',
      aspectRatio: '9:16',
      isDefault: true,
      createdAt: new Date().toISOString()
    },
    {
      id: `reel-elegante-${vehicleId || 'default'}`,
      vehicleId,
      name: 'Reel Elegante / Showcase',
      thumbnailUrl: defaultCover || '',
      aspectRatio: '9:16',
      isDefault: true,
      createdAt: new Date().toISOString()
    }
  ]

  if (typeof window === 'undefined' || !vehicleId) {
    return defaultReels
  }

  try {
    const raw = localStorage.getItem(`autoapp_vehicle_reels_${vehicleId}`)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const customReels = parsed.filter((r: VehicleReelItem) => !r.isDefault)
        return [...defaultReels, ...customReels]
      }
    }
  } catch (e) {
    console.warn('Error reading vehicle reels:', e)
  }

  return defaultReels
}

export function saveVehicleReels(vehicleId: string, reels: VehicleReelItem[]): void {
  if (typeof window === 'undefined' || !vehicleId) return
  try {
    localStorage.setItem(`autoapp_vehicle_reels_${vehicleId}`, JSON.stringify(reels))
  } catch (e) {
    console.warn('Error saving vehicle reels:', e)
  }
}

// ─── VIDEOS STORAGE & HELPERS ──────────────────────────────────────────────────

export function getVehicleVideos(vehicleId: string, defaultCover?: string): VehicleVideoItem[] {
  const defaultVideos: VehicleVideoItem[] = [
    {
      id: `video-walkaround-${vehicleId || 'default'}`,
      vehicleId,
      name: 'Video Walkaround',
      thumbnailUrl: defaultCover || '',
      aspectRatio: '1:1',
      isDefault: true,
      createdAt: new Date().toISOString()
    },
    {
      id: `video-testdrive-${vehicleId || 'default'}`,
      vehicleId,
      name: 'Video Test Drive',
      thumbnailUrl: defaultCover || '',
      aspectRatio: '1:1',
      isDefault: true,
      createdAt: new Date().toISOString()
    }
  ]

  if (typeof window === 'undefined' || !vehicleId) {
    return defaultVideos
  }

  try {
    const raw = localStorage.getItem(`autoapp_vehicle_videos_${vehicleId}`)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const customVideos = parsed.filter((v: VehicleVideoItem) => !v.isDefault)
        return [...defaultVideos, ...customVideos]
      }
    }
  } catch (e) {
    console.warn('Error reading vehicle videos:', e)
  }

  return defaultVideos
}

export function saveVehicleVideos(vehicleId: string, videos: VehicleVideoItem[]): void {
  if (typeof window === 'undefined' || !vehicleId) return
  try {
    localStorage.setItem(`autoapp_vehicle_videos_${vehicleId}`, JSON.stringify(videos))
  } catch (e) {
    console.warn('Error saving vehicle videos:', e)
  }
}
