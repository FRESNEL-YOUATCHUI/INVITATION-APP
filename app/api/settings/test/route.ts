import { requireUser } from "@/lib/server-auth";

export async function POST(request: Request) {
  const auth = await requireUser(request);
  if ("error" in auth) return auth.error;

  const { channel, email } = (await request.json()) as { channel: "whatsapp" | "email"; email?: string };

  const { data: settings } = await auth.supabase
    .from("service_settings")
    .select("whatsapp_phone_number_id, resend_sender_email")
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (channel === "whatsapp") {
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = settings?.whatsapp_phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID;
    if (!token || !phoneNumberId) {
      return Response.json({ error: "Token WhatsApp ou Phone Number ID manquant cote serveur." }, { status: 400 });
    }

    const response = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}?fields=id,display_phone_number,verified_name`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) return Response.json({ error: await response.text() }, { status: 400 });
    return Response.json({ ok: true, result: await response.json() });
  }

  const sender = settings?.resend_sender_email || process.env.RESEND_SENDER_EMAIL;
  if (!sender) return Response.json({ error: "Adresse expediteur manquante." }, { status: 400 });
  if (!email) return Response.json({ error: "Adresse de test requise." }, { status: 400 });

  if (process.env.RESEND_API_KEY) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: sender,
        to: [email],
        subject: "Test Invitation App",
        text: "Connexion e-mail validee.",
      }),
    });

    if (!response.ok) return Response.json({ error: await response.text() }, { status: 400 });
    return Response.json({ ok: true });
  }

  if (process.env.BREVO_API_KEY) {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": process.env.BREVO_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { email: sender },
        to: [{ email }],
        subject: "Test Invitation App",
        textContent: "Connexion e-mail validee.",
      }),
    });

    if (!response.ok) return Response.json({ error: await response.text() }, { status: 400 });
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Aucune cle API e-mail configuree cote serveur." }, { status: 400 });
}
