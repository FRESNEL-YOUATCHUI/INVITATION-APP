export type SendChannel = "whatsapp" | "email";
export type RowStatus = "pret" | "erreur" | "en_attente" | "envoye" | "echec" | "reessaye";

export type GuestDraft = {
  tempId: string;
  nom: string;
  telephone: string;
  email: string;
  imageKey?: string;
  imageFileName?: string;
  imagePreviewUrl?: string;
  guestId?: string;
  invitationUrl?: string;
  status: RowStatus;
  errors: string[];
  whatsappStatus?: string;
  emailStatus?: string;
};

export type ImportPayloadGuest = {
  tempId: string;
  nom: string;
  telephone: string;
  email: string;
  imageKey?: string;
  imageFileName?: string;
};

export type EventForm = {
  titre: string;
  description: string;
  date_evenement: string;
  lieu: string;
};

export type ServiceSettings = {
  whatsapp_phone_number_id: string;
  whatsapp_business_account_id: string;
  resend_sender_email: string;
};

export type DashboardStats = {
  totalGuests: number;
  successCount: number;
  failedCount: number;
  emailSent: number;
  whatsappSent: number;
};

export type SendProgressEvent = {
  type: "campaign" | "guest" | "done" | "error";
  campaignId?: string;
  guestId?: string;
  nom?: string;
  status?: RowStatus;
  whatsappStatus?: string;
  emailStatus?: string;
  current?: number;
  total?: number;
  message?: string;
};
