import { imageExtension, isValidEmail, isValidPhone, normalizeName, normalizePhone } from "@/lib/normalize";
import { requireUser } from "@/lib/server-auth";
import type { EventForm, ImportPayloadGuest } from "@/lib/types";

export const runtime = "nodejs";

const MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const STORAGE_BUCKET = process.env.SUPABASE_INVITATIONS_BUCKET || "invitations";

export async function POST(request: Request) {
  const auth = await requireUser(request);
  if ("error" in auth) return auth.error;

  try {
    const formData = await request.formData();
    const event = JSON.parse(String(formData.get("event") || "{}")) as EventForm;
    const guests = JSON.parse(String(formData.get("guests") || "[]")) as ImportPayloadGuest[];

    if (!event.titre?.trim()) {
      return Response.json({ error: "Le titre de l'evenement est obligatoire." }, { status: 400 });
    }

    if (!Array.isArray(guests) || guests.length === 0) {
      return Response.json({ error: "Aucun invite valide a importer." }, { status: 400 });
    }

    const invalidGuests = guests.filter((guest) => !guest.nom || !isValidPhone(guest.telephone) || !isValidEmail(guest.email));
    if (invalidGuests.length) {
      return Response.json({ error: "Corrige les lignes invalides avant l'import." }, { status: 400 });
    }

    const { data: insertedEvent, error: eventError } = await auth.supabase
      .from("events")
      .insert({
        titre: event.titre,
        description: event.description || null,
        date_evenement: event.date_evenement || null,
        lieu: event.lieu || null,
        created_by: auth.user.id,
      })
      .select("id")
      .single();

    if (eventError || !insertedEvent) {
      return Response.json({ error: eventError?.message || "Creation de l'evenement impossible." }, { status: 500 });
    }

    const eventId = insertedEvent.id as string;
    const guestRows = guests.map((guest) => ({
      event_id: eventId,
      nom: guest.nom.trim(),
      telephone: normalizePhone(guest.telephone),
      email: guest.email.trim(),
    }));

    const { data: insertedGuests, error: guestsError } = await auth.supabase
      .from("guests")
      .insert(guestRows)
      .select("id, nom, telephone, email");

    if (guestsError || !insertedGuests) {
      return Response.json({ error: guestsError?.message || "Import des invites impossible." }, { status: 500 });
    }

    const guestsByName = new Map<string, { id: string; nom: string; telephone: string; email: string }>();
    for (const guest of insertedGuests as Array<{ id: string; nom: string; telephone: string; email: string }>) {
      guestsByName.set(normalizeName(guest.nom), guest);
    }

    const invitationRows = [];
    const importedGuests = [];

    for (const draft of guests) {
      const insertedGuest = guestsByName.get(normalizeName(draft.nom));
      if (!insertedGuest) continue;

      const uploadFile = draft.imageKey ? formData.get(`image_${draft.tempId}`) : null;
      let imageUrl = "";
      let invitationFound = false;

      if (uploadFile instanceof File && draft.imageFileName && imageExtension(draft.imageFileName)) {
        if (uploadFile.size > MAX_IMAGE_SIZE) {
          await auth.supabase.from("error_logs").insert({
            guest_id: insertedGuest.id,
            type: "file_size",
            message: `Image trop lourde: ${draft.imageFileName}`,
            raw_error: { size: uploadFile.size },
          });
        } else {
          const path = `${auth.user.id}/${eventId}/${insertedGuest.id}-${draft.imageFileName}`;
          const { error: uploadError } = await auth.supabase.storage
            .from(STORAGE_BUCKET)
            .upload(path, uploadFile, {
              cacheControl: "3600",
              contentType: uploadFile.type || "image/png",
              upsert: true,
            });

          if (uploadError) {
            await auth.supabase.from("error_logs").insert({
              guest_id: insertedGuest.id,
              type: "storage",
              message: uploadError.message,
              raw_error: uploadError,
            });
          } else {
            const { data } = auth.supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
            imageUrl = data.publicUrl;
            invitationFound = true;
          }
        }
      }

      invitationRows.push({
        event_id: eventId,
        guest_id: insertedGuest.id,
        image_url: imageUrl,
        nom_fichier: draft.imageFileName || null,
        invitation_found: invitationFound,
        whatsapp_status: "en_attente",
        email_status: "en_attente",
      });

      importedGuests.push({
        tempId: draft.tempId,
        guestId: insertedGuest.id,
        invitationUrl: imageUrl,
        invitationFound,
      });
    }

    const { error: invitationsError } = await auth.supabase.from("guest_invitations").insert(invitationRows);
    if (invitationsError) {
      return Response.json({ error: invitationsError.message }, { status: 500 });
    }

    return Response.json({ eventId, guests: importedGuests });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Import impossible." }, { status: 500 });
  }
}
