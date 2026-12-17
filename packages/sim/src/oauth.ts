type User = { id: string } & Record<string, unknown>
type Grant = { user: User; scope: string; access: string; refresh: string }
type Connection = { platform_name: string | null; platform_username: string | null; metadata: Record<string, string> }

const state = {
  codes: new Map<string, { user: User; scope: string; redirect: string }>(),
  access: new Map<string, Grant>(),
  refresh: new Map<string, Grant>(),
  connections: new Map<string, Connection>(),
  metadata: new Map<string, unknown[]>(),
}
let serial = 0
const token = (kind: string) => `${kind}${(++serial).toString(36).padStart(6, "0")}${"x".repeat(24)}`.slice(0, 30)

export const resetOauth = () => {
  for (const m of Object.values(state)) m.clear()
}

export const deauthorize = (userId: string) => {
  for (const [k, g] of state.access) if (g.user.id === userId) state.access.delete(k)
  for (const [k, g] of state.refresh) if (g.user.id === userId) state.refresh.delete(k)
}

export const setMetadata = (appId: string, records: unknown[]) => state.metadata.set(appId, records)

const json = (body: unknown, status = 200) => Response.json(body, { status })
const unauthorized = () => json({ message: "401: Unauthorized", code: 0 }, 401)

const issue = (user: User, scope: string) => {
  const grant = { user, scope, access: token("at"), refresh: token("rt") }
  state.access.set(grant.access, grant)
  state.refresh.set(grant.refresh, grant)
  return json({
    token_type: "Bearer",
    access_token: grant.access,
    expires_in: 604800,
    refresh_token: grant.refresh,
    scope,
  })
}

const tokenEndpoint = (form: URLSearchParams) => {
  if (!form.get("client_id") || !form.get("client_secret")) return json({ error: "invalid_client" }, 401)
  const invalid = (what: string) =>
    json({ error: "invalid_grant", error_description: `Invalid "${what}" in request.` }, 400)
  if (form.get("grant_type") === "authorization_code") {
    const code = state.codes.get(form.get("code") ?? "")
    state.codes.delete(form.get("code") ?? "")
    if (!code) return invalid("code")
    if (code.redirect !== form.get("redirect_uri")) return invalid("redirect_uri")
    return issue(code.user, code.scope)
  }
  if (form.get("grant_type") === "refresh_token") {
    const old = state.refresh.get(form.get("refresh_token") ?? "")
    if (!old) return invalid("refresh_token")
    state.refresh.delete(old.refresh)
    state.access.delete(old.access)
    return issue(old.user, old.scope)
  }
  return json({ error: "unsupported_grant_type" }, 400)
}

export const oauthFetch = (input: string | URL | Request, init: RequestInit = {}): Response | undefined => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname !== "discord.com" || !url.pathname.startsWith("/api/")) return undefined
  const path = url.pathname.replace(/^\/api(\/v\d+)?/, "")
  const method = (init.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
  const body = typeof init.body === "string" ? init.body : ""
  const headers = new Headers(init.headers)
  if (path === "/oauth2/token" && method === "POST") return tokenEndpoint(new URLSearchParams(body))
  if (path === "/oauth2/token/revoke" && method === "POST") {
    const t = new URLSearchParams(body).get("token") ?? ""
    const g = state.access.get(t) ?? state.refresh.get(t)
    if (g) {
      state.access.delete(g.access)
      state.refresh.delete(g.refresh)
    }
    return json({})
  }
  const metadata = path.match(/^\/applications\/(\d+)\/role-connections\/metadata$/)
  if (metadata) {
    if (method === "PUT") state.metadata.set(metadata[1] as string, JSON.parse(body || "[]"))
    return json(state.metadata.get(metadata[1] as string) ?? [])
  }
  const grant = state.access.get(headers.get("authorization")?.replace(/^Bearer /, "") ?? "")
  if (path === "/users/@me" && method === "GET") return grant ? json(grant.user) : unauthorized()
  const connection = path.match(/^\/users\/@me\/applications\/(\d+)\/role-connection$/)
  if (connection) {
    if (!grant) return unauthorized()
    if (!grant.scope.split(" ").includes("role_connections.write"))
      return json({ message: "Missing Access", code: 50001 }, 403)
    const key = `${connection[1]}:${grant.user.id}`
    if (method === "PUT") {
      const b = JSON.parse(body || "{}") as Partial<Connection>
      state.connections.set(key, {
        platform_name: b.platform_name ?? null,
        platform_username: b.platform_username ?? null,
        metadata: b.metadata ?? {},
      })
    }
    return json(state.connections.get(key) ?? { platform_name: null, platform_username: null, metadata: {} })
  }
  return undefined
}

export const linkUser = async (
  linkedRoleUrl: string,
  user: string | User,
  handle: (req: Request) => Promise<Response> = (req) => fetch(req, { redirect: "manual" }),
) => {
  const who: User = {
    username: "user",
    discriminator: "0",
    global_name: null,
    avatar: null,
    ...(typeof user === "string" ? { id: user } : user),
  } as User
  const start = await handle(new Request(linkedRoleUrl))
  const authorize = new URL(start.headers.get("location") ?? "")
  const cookie = (start.headers.get("set-cookie") ?? "").split(";")[0] ?? ""
  const q = authorize.searchParams
  if (start.status !== 302 || authorize.hostname !== "discord.com" || !q.get("state"))
    throw new Error(`linkUser: ${linkedRoleUrl} answered ${start.status} instead of a redirect to Discord`)
  const redirect = q.get("redirect_uri") ?? ""
  const code = token("cd")
  state.codes.set(code, { user: who, scope: q.get("scope") ?? "", redirect })
  const back = new URL(linkedRoleUrl.replace(/\/linked-role$/, "/callback"))
  back.search = new URLSearchParams({ code, state: q.get("state") ?? "" }).toString()
  const done = await handle(new Request(back, { headers: { cookie } }))
  const text = await done.text()
  if (done.status >= 400) throw new Error(`linkUser: the callback answered ${done.status}: ${text}`)
  return { status: done.status, text, location: done.headers.get("location") }
}
