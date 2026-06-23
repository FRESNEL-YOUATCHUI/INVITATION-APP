import { requireUser } from "@/lib/server-auth";

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if ("error" in auth) return auth.error;

  const { data, error } = await auth.supabase
    .from("send_campaigns")
    .select("id, event_id, send_whatsapp, send_email, total_guests, success_count, failed_count, status, started_at, finished_at, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ history: data || [] });
}
