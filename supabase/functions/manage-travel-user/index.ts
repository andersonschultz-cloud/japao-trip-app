import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function getSecretKey() {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (!raw) throw new Error('SUPABASE secret key is not available in this Edge Function')
  const keys = JSON.parse(raw)
  const key = keys.default || Object.values(keys)[0]
  if (!key || typeof key !== 'string') throw new Error('No Supabase secret key found')
  return key
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ ok: false, error: 'Método não permitido' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    if (!supabaseUrl) return json({ ok: false, error: 'SUPABASE_URL não disponível' }, 500)

    const secretKey = getSecretKey()
    const admin = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })

    // A função é publicada com verify_jwt=false para aceitar chaves publishable novas,
    // então a identidade do usuário é verificada explicitamente aqui.
    const authHeader = req.headers.get('Authorization') || ''
    const token = authHeader.replace(/^Bearer\s+/i, '').trim()
    if (!token) return json({ ok: false, error: 'Sessão ausente' }, 401)

    const { data: callerData, error: callerError } = await admin.auth.getUser(token)
    const caller = callerData?.user
    if (callerError || !caller) return json({ ok: false, error: 'Sessão inválida ou expirada' }, 401)

    const { data: membership, error: membershipError } = await admin
      .from('trip_members')
      .select('role')
      .eq('user_id', caller.id)
      .maybeSingle()
    if (membershipError) throw membershipError
    if (membership?.role !== 'admin') return json({ ok: false, error: 'Somente administradores podem gerenciar acessos' }, 403)

    const body = await req.json().catch(() => ({}))
    const action = String(body.action || '')
    const email = String(body.email || '').trim().toLowerCase()
    const displayName = String(body.display_name || '').trim()
    const role = body.role === 'admin' ? 'admin' : 'member'
    const redirectTo = String(body.redirect_to || '').trim()

    if (!email || !/^\S+@\S+\.\S+$/.test(email)) return json({ ok: false, error: 'E-mail inválido' }, 400)
    if (!['provision', 'recovery'].includes(action)) return json({ ok: false, error: 'Ação inválida' }, 400)

    const { data: usersPage, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
    if (listError) throw listError
    let user = usersPage.users.find((u) => String(u.email || '').toLowerCase() === email)
    const existedBefore = Boolean(user)

    if (action === 'provision') {
      const password = String(body.password || '')
      if (password.length < 8) return json({ ok: false, error: 'A senha temporária deve ter pelo menos 8 caracteres' }, 400)

      if (!user) {
        const created = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: displayName ? { display_name: displayName } : undefined,
        })
        if (created.error) throw created.error
        user = created.data.user
      } else {
        const updated = await admin.auth.admin.updateUserById(user.id, {
          password,
          email_confirm: true,
          user_metadata: { ...(user.user_metadata || {}), ...(displayName ? { display_name: displayName } : {}) },
        })
        if (updated.error) throw updated.error
        user = updated.data.user
      }

      if (!user) throw new Error('Não foi possível criar ou atualizar o usuário')

      const { error: profileError } = await admin.from('profiles').upsert({
        id: user.id,
        email,
        display_name: displayName || user.user_metadata?.display_name || email.split('@')[0],
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' })
      if (profileError) throw profileError

      const { error: memberError } = await admin.from('trip_members').upsert({ user_id: user.id, role }, { onConflict: 'user_id' })
      if (memberError) throw memberError

      const { error: inviteError } = await admin.from('trip_invites').upsert({
        email,
        role,
        invited_by: caller.id,
        used_at: new Date().toISOString(),
      }, { onConflict: 'email' })
      if (inviteError) throw inviteError
    }

    if (!user) return json({ ok: false, error: 'Conta ainda não criada. Use “Criar + gerar link”.' }, 404)

    const params: Record<string, unknown> = { type: 'recovery', email }
    if (redirectTo) params.options = { redirectTo }
    const linkResult = await admin.auth.admin.generateLink(params as any)
    if (linkResult.error) throw linkResult.error
    const actionLink = linkResult.data?.properties?.action_link
    if (!actionLink) throw new Error('O Supabase não retornou o link de recuperação')

    return json({
      ok: true,
      user_id: user.id,
      email,
      existing: existedBefore,
      action_link: actionLink,
    })
  } catch (error) {
    console.error(error)
    return json({ ok: false, error: error instanceof Error ? error.message : 'Erro inesperado' }, 500)
  }
})
