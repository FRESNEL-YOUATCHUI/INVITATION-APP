import { createSupabaseServerClient } from "@/lib/supabase";

export async function requireUser(request: Request) {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : null;

  if (!token) {
    return { error: Response.json({ error: "Authentification requise." }, { status: 401 }) };
  }

  const supabase = createSupabaseServerClient(token);
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return { error: Response.json({ error: "Session invalide ou expiree." }, { status: 401 }) };
  }

  return { supabase, user: data.user, token };
}
