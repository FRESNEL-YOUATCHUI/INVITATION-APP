import { requireUser } from "@/lib/server-auth";
import type { ServiceSettings } from "@/lib/types";

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if ("error" in auth) return auth.error;

  const { data, error } = await auth.supabase
    .from("service_settings")
    .select("whatsapp_phone_number_id, whatsapp_business_account_id, resend_sender_email")
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  return Response.json({
    settings: data || {
      whatsapp_phone_number_id: "",
      whatsapp_business_account_id: "",
      resend_sender_email: "",
    },
    secrets: {
      whatsapp: Boolean(process.env.WHATSAPP_ACCESS_TOKEN),
      resend: Boolean(process.env.RESEND_API_KEY),
      brevo: Boolean(process.env.BREVO_API_KEY),
    },
  });
}

export async function POST(request: Request) {
  const auth = await requireUser(request);
  if ("error" in auth) return auth.error;

  const payload = (await request.json()) as ServiceSettings;
  const row = {
    user_id: auth.user.id,
    whatsapp_phone_number_id: payload.whatsapp_phone_number_id?.trim() || null,
    whatsapp_business_account_id: payload.whatsapp_business_account_id?.trim() || null,
    resend_sender_email: payload.resend_sender_email?.trim() || null,
    updated_at: new Date().toISOString(),
  };

  const { data: existing } = await auth.supabase.from("service_settings").select("id").eq("user_id", auth.user.id).maybeSingle();
  const query = existing?.id
    ? auth.supabase.from("service_settings").update(row).eq("id", existing.id)
    : auth.supabase.from("service_settings").insert(row);

  const { error } = await query;
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
