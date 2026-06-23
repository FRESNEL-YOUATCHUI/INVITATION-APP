import { requireUser } from "@/lib/server-auth";

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if ("error" in auth) return auth.error;

  const { data, error } = await auth.supabase
    .from("error_logs")
    .select("id, guest_id, type, message, raw_error, created_at")
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ errors: data || [] });
}
