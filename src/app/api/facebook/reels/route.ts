import { NextResponse } from 'next/server'
import { sendTelegramNotification } from '@/lib/services/telegram-notifier'
import { getErrorMessage, requireAuthenticatedUser } from '@/lib/services/auth-guard'
import { resolveFacebookCredentials } from '@/lib/services/integrations'

export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req)
    if (!auth.authenticated) {
      return auth.errorResponse
    }

    const body = await req.json()
    const { videoUrl, description, caption, vehicleTitle = 'Vehículo' } = body || {}

    if (!videoUrl) {
      return NextResponse.json({ success: false, error: 'videoUrl es requerido' }, { status: 400 })
    }

    const { pageId, pageToken, pageName } = await resolveFacebookCredentials(
      auth.userClient,
      auth.context.agencyId,
      auth.context.isOkmAccount
    )

    if (!pageId || !pageToken) {
      return NextResponse.json({ success: false, error: 'Credenciales de Facebook Fan Page no configuradas' }, { status: 400 })
    }

    const postDescription = description || caption || `🔥 ${vehicleTitle} ¡Disponible en nuestra concesionaria! Consultanos por WhatsApp o mensaje directo.`

    // Publicar video en la Fan Page de Facebook (Meta Graph API /videos)
    const fbVideoUrl = `https://graph.facebook.com/v21.0/${pageId}/videos`
    const fbParams = new URLSearchParams()
    fbParams.append('file_url', videoUrl)
    fbParams.append('description', postDescription)
    fbParams.append('title', vehicleTitle)
    fbParams.append('published', 'true')
    fbParams.append('access_token', pageToken)

    const fbRes = await fetch(fbVideoUrl, {
      method: 'POST',
      body: fbParams
    })
    const fbData = await fbRes.json()

    if (!fbRes.ok || fbData.error) {
      console.error('[Facebook Reels Error]:', fbData)
      return NextResponse.json({
        success: false,
        error: fbData.error?.message || 'Error al publicar Reel/Video en Facebook'
      }, { status: 400 })
    }

    const videoId = fbData.id
    let permalink = pageId ? `https://www.facebook.com/${pageId}/videos` : `https://www.facebook.com/${videoId}`

    try {
      const vRes = await fetch(`https://graph.facebook.com/v21.0/${videoId}?fields=permalink_url,status&access_token=${pageToken}`)
      const vData = await vRes.json()
      if (vData.permalink_url) {
        permalink = vData.permalink_url.startsWith('http')
          ? vData.permalink_url
          : `https://www.facebook.com${vData.permalink_url}`
      }
    } catch (vErr) {
      console.warn('[Facebook Reels] Error fetching permalink_url:', vErr)
    }

    // Notificar a Telegram
    try {
      await sendTelegramNotification({
        title: '🎬 ¡Nuevo Reel / Video Publicado en Facebook!',
        source: 'facebook',
        userName: pageName,
        vehicleInfo: vehicleTitle,
        messageText: postDescription.split('\n')[0] || 'Video Catálogo Publicado',
        permalink
      })
    } catch {}

    // Registrar en Supabase DB_INTERACCIONES
    try {
      await auth.adminClient.from('DB_INTERACCIONES').insert({
        ID: crypto.randomUUID(),
        Tipo_Interaccion: 'Facebook - REEL PUBLICADO',
        Detalle_Conversacion: `Reel de ${vehicleTitle} publicado en ${pageName}. ID: ${videoId}`,
        Vendedor: auth.context.name || 'AutoApp',
        Fecha: new Date().toISOString(),
        created_at: new Date().toISOString()
      })
    } catch {}

    return NextResponse.json({
      success: true,
      videoId,
      permalink,
      pageName
    })
  } catch (err: unknown) {
    console.error('[Facebook Reels Exception]:', err)
    return NextResponse.json({ success: false, error: getErrorMessage(err) }, { status: 500 })
  }
}
