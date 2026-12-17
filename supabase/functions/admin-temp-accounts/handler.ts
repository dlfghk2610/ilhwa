// Keep the handler injectable so authorization is tested without a live service.
export function createTempAccountsHandler(createClient: (...args: any[]) => any, corsHeaders: Record<string, string>, getEnv: (name: string) => string | undefined) {
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
return async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const supabaseUrl = getEnv("SUPABASE_URL")!;
    const serviceKey = getEnv("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = getEnv("SUPABASE_ANON_KEY")!;

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: authError } = await userClient.auth.getUser();
    if (authError || !userData.user) return json({ error: "Unauthorized" }, 401);
    const { data: isAdmin, error: roleError } = await userClient.rpc("has_role", { _user_id: userData.user.id, _role: "admin" });
    const { data: active, error: activeError } = await userClient.rpc("is_account_active");
    if (roleError || activeError || isAdmin !== true || active !== true) return json({ error: "관리자만 사용할 수 있습니다" }, 403);
    const admin = createClient(supabaseUrl, serviceKey);

    // 인증된 관리자만 만료 계정을 삭제할 수 있습니다.
    if (action === "cleanup") {
      const { data: expired } = await admin
        .from("temp_accounts")
        .select("user_id")
        .not("expires_at", "is", null)
        .lte("expires_at", new Date().toISOString());
      let removed = 0;
      for (const row of expired || []) {
        const { data: isAdmin } = await admin.from("user_roles").select("role").eq("user_id", row.user_id).eq("role", "admin").maybeSingle();
        if (isAdmin) continue;
        const { error } = await admin.auth.admin.deleteUser(row.user_id);
        if (!error) removed++;
      }
      return json({ success: true, removed });
    }

    if (action === "create") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const label = String(body.label || "").trim().slice(0, 100) || null;
      const expiresAt = body.expires_at ? new Date(body.expires_at) : null;
      if (!EMAIL_RE.test(email) || email.length > 255) return json({ error: "올바른 아이디(이메일)를 입력하세요" }, 400);
      if (password.length < 8 || password.length > 72) return json({ error: "비밀번호는 8자 이상이어야 합니다" }, 400);
      if (expiresAt && Number.isNaN(expiresAt.getTime())) return json({ error: "만료일이 올바르지 않습니다" }, 400);

      const name = label || email.split("@")[0];
      const { data: created, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: name, company: name },
      });
      if (error || !created.user) {
        const msg = error?.message || "계정 생성 실패";
        if (/already|registered|exists/i.test(msg)) return json({ error: "이미 사용 중인 아이디입니다" }, 400);
        if (/weak|pwned|password/i.test(msg)) return json({ error: "비밀번호가 너무 쉽습니다. 다른 비밀번호를 사용하세요" }, 400);
        return json({ error: msg }, 500);
      }
      const uid = created.user.id;
      await admin.from("profiles").update({ approved: true, display_name: name, company: name }).eq("id", uid);
      const { error: tErr } = await admin.from("temp_accounts").insert({
        user_id: uid,
        login_email: email,
        label,
        expires_at: expiresAt ? expiresAt.toISOString() : null,
        created_by: userData.user.id,
      });
      if (tErr) {
        await admin.auth.admin.deleteUser(uid);
        return json({ error: tErr.message }, 500);
      }
      return json({ success: true, user_id: uid, email });
    }

    if (action === "extend") {
      const target = String(body.target_user_id || "");
      const expiresAt = body.expires_at ? new Date(body.expires_at) : null;
      if (!target) return json({ error: "target_user_id required" }, 400);
      if (expiresAt && Number.isNaN(expiresAt.getTime())) return json({ error: "만료일이 올바르지 않습니다" }, 400);
      const { error } = await admin.from("temp_accounts").update({ expires_at: expiresAt ? expiresAt.toISOString() : null }).eq("user_id", target);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
};
}
