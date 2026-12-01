import { NextResponse } from 'next/server'
import { sendTelegramNotification } from '@/lib/services/telegram-notifier'
import { getErrorMessage, requireAuthenticatedUser } from '@/lib/services/auth-guard'
import { resolveInstagramCredentials } from '@/lib/services/integrations'

export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { imageUrl, videoUrl, vehicleTitle = 'Vehículo' } = body

    if (!imageUrl && !videoUrl) {
      return NextResponse.json({ success: false, error: 'imageUrl o videoUrl es requerido' }, { status: 400 })
    }

    const { igUserId, accessToken, username } = await resolveInstagramCredentials(
      auth.userClient,
      auth.context.agencyId,
      auth.context.isOkmAccount
    )

    if (!igUserId || !accessToken) {
      return NextResponse.json({ success: false, error: 'Credenciales de Instagram no configuradas' }, { status: 400 })
    }

    // 1. Crear contenedor de Story en Instagram Graph API
    const containerUrl = `https://graph.facebook.com/v21.0/${igUserId}/media`
    const containerParams = new URLSearchParams()
    containerParams.append('media_type', 'STORIES')
    if (videoUrl) {
      containerParams.append('video_url', videoUrl)
    } else if (imageUrl) {
      containerParams.append('image_url', imageUrl)
    }
    containerParams.append('access_token', accessToken)

    const cRes = await fetch(containerUrl, {
      method: 'POST',
      body: containerParams
    })
    const cData = await cRes.json()

    if (!cRes.ok || cData.error) {
      return NextResponse.json({
        success: false,
        error: cData.error?.message || 'Error al iniciar contenedor de Historia en Instagram'
      }, { status: 400 })
    }

    const containerId = cData.id

    // 2. Si es video, esperar codificación
    if (videoUrl) {
      let isFinished = false
      let attempts = 0
      const maxAttempts = 12

      while (!isFinished && attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 2000))
        attempts++

        const statusRes = await fetch(`https://graph.facebook.com/v21.0/${containerId}?fields=status_code,status&access_token=${accessToken}`)
        const statusData = await statusRes.json()
        console.log(`[Instagram Story Container ${containerId}] attempt ${attempts}:`, statusData)

        if (statusData.status_code === 'FINISHED') {
          isFinished = true
        } else if (statusData.status_code === 'ERROR') {
          return NextResponse.json({
            success: false,
            error: `Error procesando video de historia: ${statusData.status || 'Error en codificación'}`
          }, { status: 400 })
        }
      }

      if (!isFinished) {
        return NextResponse.json({
          success: false,
          error: 'El video de la historia demoró demasiado en procesarse en los servidores de Meta. Intenta nuevamente.'
        }, { status: 408 })
      }
    }

    // 3. Publicar Story en Instagram (@okmmotors)
    const pubUrl = `https://graph.facebook.com/v21.0/${igUserId}/media_publish`
    const pubParams = new URLSearchParams()
    pubParams.append('creation_id', containerId)
    pubParams.append('access_token', accessToken)

    const pubRes = await fetch(pubUrl, {
      method: 'POST',
      body: pubParams
    })
    const pubData = await pubRes.json()

    if (!pubRes.ok || pubData.error) {
      return NextResponse.json({
        success: false,
        error: pubData.error?.message || 'Error al publicar Historia en Instagram'
      }, { status: 400 })
    }

    const storyId = pubData.id
    const igHandle = username !== 'Instagram' ? `@${username}` : 'Instagram'
    const profileUrl = username !== 'Instagram' ? `https://www.instagram.com/${username}/` : 'https://www.instagram.com/'

    // 4. Notificar a Telegram
    try {
      await sendTelegramNotification({
        title: '📱 ¡Nueva Historia Publicada en Instagram!',
        source: 'instagram',
        userName: igHandle,
        vehicleInfo: vehicleTitle,
        messageText: 'Historia activa durante 24hs en el perfil oficial.',
        permalink: profileUrl
      })
    } catch {}

    // 5. Registrar en Supabase DB_INTERACCIONES
    try {
      await auth.adminClient.from('DB_INTERACCIONES').insert({
        ID: crypto.randomUUID(),
        Tipo_Interaccion: 'Instagram - HISTORIA PUBLICADA',
        Detalle_Conversacion: `Historia de ${vehicleTitle} publicada en ${igHandle}. ID: ${storyId}`,
        Vendedor: auth.context.name || 'AutoApp',
        Fecha: new Date().toISOString(),
        created_at: new Date().toISOString()
      })
    } catch {}

    return NextResponse.json({
      success: true,
      storyId,
      containerId
    })
  } catch (err: unknown) {
    return NextResponse.json({ success: false, error: getErrorMessage(err) }, { status: 500 })
  }
}
