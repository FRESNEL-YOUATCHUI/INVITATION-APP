import { isValidEmail, isValidPhone } from "@/lib/normalize";
import { requireUser } from "@/lib/server-auth";
import { sendEmailInvitation, sendWhatsappInvitation } from "@/lib/send-services";
import type { SendProgressEvent } from "@/lib/types";

export const runtime = "nodejs";

type GuestRow = {
  id: string;
  nom: string;
  telephone: string | null;
  email: string | null;
};

type InvitationRow = {
  id: string;
  guest_id: string;
  image_url: string | null;
  invitation_found: boolean | null;
};

function streamEvent(controller: ReadableStreamDefaultController<Uint8Array>, event: SendProgressEvent) {
  controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`));
}

export async function POST(request: Request) {
  const auth = await requireUser(request);
  if ("error" in auth) return auth.error;

  const { eventId, sendWhatsapp, sendEmail } = (await request.json()) as {
    eventId?: string;
    sendWhatsapp?: boolean;
    sendEmail?: boolean;
  };

  if (!eventId) return Response.json({ error: "Evenement requis." }, { status: 400 });
  if (!sendWhatsapp && !sendEmail) return Response.json({ error: "Selectionne au moins un canal d'envoi." }, { status: 400 });

  const stream = new ReadableStream<Uint8Array>({
    start: async (controller) => {
      try {
        const [{ data: guests, error: guestsError }, { data: invitations, error: invitationsError }, { data: settings }] =
          await Promise.all([
            auth.supabase.from("guests").select("id, nom, telephone, email").eq("event_id", eventId),
            auth.supabase.from("guest_invitations").select("id, guest_id, image_url, invitation_found").eq("event_id", eventId),
            auth.supabase
              .from("service_settings")
              .select("whatsapp_phone_number_id, resend_sender_email")
              .eq("user_id", auth.user.id)
              .maybeSingle(),
          ]);

        if (guestsError) throw new Error(guestsError.message);
        if (invitationsError) throw new Error(invitationsError.message);

        const guestRows = (guests || []) as GuestRow[];
        const invitationByGuest = new Map((invitations || []).map((invitation) => [invitation.guest_id, invitation as InvitationRow]));

        const { data: campaign, error: campaignError } = await auth.supabase
          .from("send_campaigns")
          .insert({
            event_id: eventId,
            send_whatsapp: Boolean(sendWhatsapp),
            send_email: Boolean(sendEmail),
            total_guests: guestRows.length,
            success_count: 0,
            failed_count: 0,
            status: "en_cours",
            started_at: new Date().toISOString(),
            created_by: auth.user.id,
          })
          .select("id")
          .single();

        if (campaignError || !campaign) throw new Error(campaignError?.message || "Creation campagne impossible.");

        const campaignId = campaign.id as string;
        let successCount = 0;
        let failedCount = 0;
        streamEvent(controller, { type: "campaign", campaignId, current: 0, total: guestRows.length });

        for (let index = 0; index < guestRows.length; index++) {
          const guest = guestRows[index];
          const invitation = invitationByGuest.get(guest.id);
          const channelResults: Array<{ channel: "whatsapp" | "email"; status: "envoye" | "echec"; message: string }> = [];

          if (!invitation?.image_url || !invitation.invitation_found) {
            const message = "Invitation introuvable.";
            await auth.supabase.from("error_logs").insert({
              guest_id: guest.id,
              type: "missing_invitation",
              message,
              raw_error: { eventId },
            });
            failedCount += 1;
            streamEvent(controller, {
              type: "guest",
              guestId: guest.id,
              nom: guest.nom,
              status: "echec",
              current: index + 1,
              total: guestRows.length,
              message,
            });
            continue;
          }

          if (sendWhatsapp) {
            if (!guest.telephone || !isValidPhone(guest.telephone)) {
              channelResults.push({ channel: "whatsapp", status: "echec", message: "Numero invalide." });
            } else {
              try {
                await sendWhatsappInvitation(guest, invitation.image_url, settings || {});
                channelResults.push({ channel: "whatsapp", status: "envoye", message: "WhatsApp envoye." });
                await auth.supabase
                  .from("guest_invitations")
                  .update({ whatsapp_status: "envoye", whatsapp_sent_at: new Date().toISOString() })
                  .eq("id", invitation.id);
              } catch (error) {
                channelResults.push({
                  channel: "whatsapp",
                  status: "echec",
                  message: error instanceof Error ? error.message : "Echec WhatsApp.",
                });
                await auth.supabase
                  .from("guest_invitations")
                  .update({ whatsapp_status: "echec" })
                  .eq("id", invitation.id);
              }
            }
          }

          if (sendEmail) {
            if (!guest.email || !isValidEmail(guest.email)) {
              channelResults.push({ channel: "email", status: "echec", message: "Adresse e-mail invalide." });
            } else {
              try {
                await sendEmailInvitation(guest, invitation.image_url, settings || {});
                channelResults.push({ channel: "email", status: "envoye", message: "E-mail envoye." });
                await auth.supabase
                  .from("guest_invitations")
                  .update({ email_status: "envoye", email_sent_at: new Date().toISOString() })
                  .eq("id", invitation.id);
              } catch (error) {
                channelResults.push({
                  channel: "email",
                  status: "echec",
                  message: error instanceof Error ? error.message : "Echec e-mail.",
                });
                await auth.supabase.from("guest_invitations").update({ email_status: "echec" }).eq("id", invitation.id);
              }
            }
          }

          for (const result of channelResults) {
            await auth.supabase.from("campaign_logs").insert({
              campaign_id: campaignId,
              guest_id: guest.id,
              channel: result.channel,
              status: result.status,
              message: result.message,
              attempt_number: 1,
            });

            if (result.status === "echec") {
              await auth.supabase.from("error_logs").insert({
                guest_id: guest.id,
                type: result.channel,
                message: result.message,
                raw_error: { campaignId },
              });
            }
          }

          const failed = channelResults.some((result) => result.status === "echec");
          if (failed) failedCount += 1;
          else successCount += 1;

          streamEvent(controller, {
            type: "guest",
            guestId: guest.id,
            nom: guest.nom,
            status: failed ? "echec" : "envoye",
            whatsappStatus: channelResults.find((result) => result.channel === "whatsapp")?.status,
            emailStatus: channelResults.find((result) => result.channel === "email")?.status,
            current: index + 1,
            total: guestRows.length,
          });
        }

        await auth.supabase
          .from("send_campaigns")
          .update({
            success_count: successCount,
            failed_count: failedCount,
            status: failedCount > 0 ? "termine_avec_erreurs" : "termine",
            finished_at: new Date().toISOString(),
          })
          .eq("id", campaignId);

        streamEvent(controller, {
          type: "done",
          campaignId,
          status: failedCount > 0 ? "echec" : "envoye",
          current: guestRows.length,
          total: guestRows.length,
          message: `${successCount} reussites, ${failedCount} echecs.`,
        });
        controller.close();
      } catch (error) {
        streamEvent(controller, {
          type: "error",
          status: "echec",
          message: error instanceof Error ? error.message : "Envoi impossible.",
        });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
