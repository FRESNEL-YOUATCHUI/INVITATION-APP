import { imageExtension } from "@/lib/normalize";

type ServiceSettingsRow = {
  whatsapp_phone_number_id?: string | null;
  resend_sender_email?: string | null;
};

type SendGuest = {
  nom: string;
  email?: string | null;
  telephone?: string | null;
};

export async function sendEmailInvitation(guest: SendGuest, imageUrl: string, settings: ServiceSettingsRow) {
  const resendApiKey = process.env.RESEND_API_KEY;
  const brevoApiKey = process.env.BREVO_API_KEY;
  const sender = settings.resend_sender_email || process.env.RESEND_SENDER_EMAIL;

  if (!sender) throw new Error("Adresse expediteur manquante.");
  if (!guest.email) throw new Error("Adresse e-mail invite manquante.");

  const imageResponse = await fetch(imageUrl);
  if (!imageResponse.ok) throw new Error("Impossible de lire l'image d'invitation.");
  const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());
  const extension = imageExtension(new URL(imageUrl).pathname) || "png";
  const filename = `invitation-${guest.nom}.${extension}`;

  if (resendApiKey) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: sender,
        to: [guest.email],
        subject: "Votre invitation personnelle",
        text: `Bonjour ${guest.nom},\n\nVeuillez trouver ci-joint votre invitation personnalisee.\n\nNous serons ravis de votre presence.\n\nCordialement.`,
        attachments: [
          {
            filename,
            content: imageBuffer.toString("base64"),
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Resend a rejete l'e-mail: ${await response.text()}`);
    }
    return;
  }

  if (brevoApiKey) {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": brevoApiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { email: sender },
        to: [{ email: guest.email, name: guest.nom }],
        subject: "Votre invitation personnelle",
        textContent: `Bonjour ${guest.nom},\n\nVeuillez trouver ci-joint votre invitation personnalisee.\n\nNous serons ravis de votre presence.\n\nCordialement.`,
        attachment: [
          {
            name: filename,
            content: imageBuffer.toString("base64"),
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Brevo a rejete l'e-mail: ${await response.text()}`);
    }
    return;
  }

  throw new Error("Aucune cle API e-mail configuree cote serveur.");
}

export async function sendWhatsappInvitation(guest: SendGuest, imageUrl: string, settings: ServiceSettingsRow) {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = settings.whatsapp_phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!accessToken) throw new Error("Access Token WhatsApp manquant cote serveur.");
  if (!phoneNumberId) throw new Error("Phone Number ID WhatsApp manquant.");
  if (!guest.telephone) throw new Error("Numero invite manquant.");

  const response = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: guest.telephone.replace(/[^\d]/g, ""),
      type: "image",
      image: {
        link: imageUrl,
        caption: `Bonjour ${guest.nom},\n\nVous etes cordialement invite(e) a notre evenement.\nVeuillez trouver votre invitation ci-jointe.`,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`WhatsApp Cloud API a rejete le message: ${await response.text()}`);
  }
}
