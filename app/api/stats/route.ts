import { requireUser } from "@/lib/server-auth";

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if ("error" in auth) return auth.error;

  const [{ count: totalGuests }, { count: emailSent }, { count: whatsappSent }, { count: failedLogs }, { data: campaigns }] =
    await Promise.all([
      auth.supabase.from("guests").select("id", { count: "exact", head: true }),
      auth.supabase.from("campaign_logs").select("id", { count: "exact", head: true }).eq("channel", "email").eq("status", "envoye"),
      auth.supabase.from("campaign_logs").select("id", { count: "exact", head: true }).eq("channel", "whatsapp").eq("status", "envoye"),
      auth.supabase.from("campaign_logs").select("id", { count: "exact", head: true }).eq("status", "echec"),
      auth.supabase.from("send_campaigns").select("success_count, failed_count"),
    ]);

  const successCount = (campaigns || []).reduce((sum, item) => sum + Number(item.success_count || 0), 0);
  const campaignFailures = (campaigns || []).reduce((sum, item) => sum + Number(item.failed_count || 0), 0);

  return Response.json({
    totalGuests: totalGuests || 0,
    successCount,
    failedCount: Math.max(campaignFailures, failedLogs || 0),
    emailSent: emailSent || 0,
    whatsappSent: whatsappSent || 0,
  });
}
