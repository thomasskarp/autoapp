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
    const { videoUrl, caption, shareToFeed = true, vehicleTitle = 'Vehículo' } = body

    if (!videoUrl) {
      return NextResponse.json({ success: false, error: 'videoUrl es requerido' }, { status: 400 })
    }

    const { igUserId, accessToken, username } = await resolveInstagramCredentials(
      auth.userClient,
      auth.context.agencyId,
      auth.context.isOkmAccount
    )

    if (!igUserId || !accessToken) {
      return NextResponse.json({ success: false, error: 'Credenciales de Instagram no configuradas' }, { status: 400 })
    }

    // 1. Crear contenedor de Reel en Instagram Graph API
    const containerUrl = `https://graph.facebook.com/v21.0/${igUserId}/media`
    const containerParams = new URLSearchParams()
    containerParams.append('media_type', 'REELS')
    containerParams.append('video_url', videoUrl)
    if (caption) containerParams.append('caption', caption)
    containerParams.append('share_to_feed', shareToFeed ? 'true' : 'false')
    containerParams.append('access_token', accessToken)

    const cRes = await fetch(containerUrl, {
      method: 'POST',
      body: containerParams
    })
    const cData = await cRes.json()

    if (!cRes.ok || cData.error) {
      return NextResponse.json({
        success: false,
        error: cData.error?.message || 'Error al iniciar contenedor de Reel en Instagram'
      }, { status: 400 })
    }

    const containerId = cData.id

    // 2. Esperar a que Meta procese y codifique el video (polling de status_code)
    let isFinished = false
    let attempts = 0
    const maxAttempts = 25

    while (!isFinished && attempts < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, 2000))
      attempts++

      const statusRes = await fetch(`https://graph.facebook.com/v21.0/${containerId}?fields=status_code,status&access_token=${accessToken}`)
      const statusData = await statusRes.json()
      console.log(`[Instagram Reel Container ${containerId}] attempt ${attempts}:`, statusData)

      if (statusData.status_code === 'FINISHED') {
        isFinished = true
      } else if (statusData.status_code === 'ERROR') {
        return NextResponse.json({
          success: false,
          error: `Meta no pudo procesar el video del Reel: ${statusData.status || 'Error en codificación'}`
        }, { status: 400 })
      }
    }

    if (!isFinished) {
      return NextResponse.json({
        success: false,
        error: 'El video del Reel demoró demasiado en procesarse en los servidores de Meta. Intenta nuevamente.'
      }, { status: 408 })
    }

    // 3. Publicar el contenedor en Instagram (@okmmotors)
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
        error: pubData.error?.message || 'Error al publicar Reel en Instagram'
      }, { status: 400 })
    }

    const reelId = pubData.id

    // 3.B Obtener permalink real oficial con shortcode desde Graph API
    const igHandle = username !== 'Instagram' ? `@${username}` : 'Instagram'
    let permalink = username !== 'Instagram' ? `https://www.instagram.com/${username}/reels/` : 'https://www.instagram.com/'
    try {
      const mediaRes = await fetch(`https://graph.facebook.com/v21.0/${reelId}?fields=permalink,shortcode&access_token=${accessToken}`)
      const mediaData = await mediaRes.json()
      if (mediaData.permalink) {
        permalink = mediaData.permalink
      } else if (mediaData.shortcode) {
        permalink = `https://www.instagram.com/reel/${mediaData.shortcode}/`
      }
    } catch (permErr) {
      console.warn('[Instagram Reels] Error consultando permalink oficial:', permErr)
    }

    // 4. Notificar a Telegram
    try {
      await sendTelegramNotification({
        title: '🎬 ¡Nuevo Reel Publicado en Instagram!',
        source: 'instagram',
        userName: igHandle,
        vehicleInfo: vehicleTitle,
        messageText: caption ? caption.split('\n')[0] : 'Video Catálogo Publicado',
        permalink
      })
    } catch {}

    // 5. Registrar en Supabase DB_INTERACCIONES
    try {
      await auth.adminClient.from('DB_INTERACCIONES').insert({
        ID: crypto.randomUUID(),
        Tipo_Interaccion: 'Instagram - REEL PUBLICADO',
        Detalle_Conversacion: `Reel de ${vehicleTitle} publicado en ${igHandle}. ID: ${reelId}`,
        Vendedor: auth.context.name || 'AutoApp',
        Fecha: new Date().toISOString(),
        created_at: new Date().toISOString()
      })
    } catch {}

    return NextResponse.json({
      success: true,
      reelId,
      containerId,
      permalink
    })
  } catch (err: unknown) {
    return NextResponse.json({ success: false, error: getErrorMessage(err) }, { status: 500 })
  }
}
