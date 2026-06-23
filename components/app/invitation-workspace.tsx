"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock3,
  Download,
  FileArchive,
  FileSpreadsheet,
  History,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Play,
  Save,
  Settings,
  Shield,
  UploadCloud,
  Users,
  XCircle,
} from "lucide-react";
import * as XLSX from "xlsx";
import type { Session } from "@supabase/supabase-js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import type { DashboardStats, EventForm, GuestDraft, SendProgressEvent, ServiceSettings } from "@/lib/types";
import { cn, downloadCsv, formatDate } from "@/lib/utils";
import { imageExtension, isValidEmail, isValidPhone, normalizeName, normalizePhone } from "@/lib/normalize";

type View = "dashboard" | "import" | "preview" | "settings" | "history" | "errors";

const supabase = createSupabaseBrowserClient();

const navItems: Array<{ id: View; label: string; icon: React.ElementType }> = [
  { id: "dashboard", label: "Tableau de bord", icon: BarChart3 },
  { id: "import", label: "Importation", icon: UploadCloud },
  { id: "preview", label: "Prévisualisation", icon: CheckCircle2 },
  { id: "settings", label: "Paramètres", icon: Settings },
  { id: "history", label: "Historique", icon: History },
  { id: "errors", label: "Journal erreurs", icon: AlertTriangle },
];

const emptyStats: DashboardStats = {
  totalGuests: 0,
  successCount: 0,
  failedCount: 0,
  emailSent: 0,
  whatsappSent: 0,
};

const emptySettings: ServiceSettings = {
  whatsapp_phone_number_id: "",
  whatsapp_business_account_id: "",
  resend_sender_email: "",
};

function validateGuest(row: Pick<GuestDraft, "nom" | "telephone" | "email" | "imageFileName">) {
  const errors = [];
  if (!row.nom.trim()) errors.push("Nom manquant");
  if (!isValidPhone(row.telephone)) errors.push("Numéro invalide");
  if (!isValidEmail(row.email)) errors.push("Adresse e-mail invalide");
  if (!row.imageFileName) errors.push("Invitation absente");
  return errors;
}

function statusTone(status?: string): "neutral" | "success" | "danger" | "warning" | "info" {
  if (status === "envoye" || status === "pret") return "success";
  if (status === "echec" || status === "erreur") return "danger";
  if (status === "reessaye") return "warning";
  if (status === "en_attente") return "info";
  return "neutral";
}

function statusLabel(status?: string) {
  const labels: Record<string, string> = {
    pret: "Prêt",
    erreur: "Erreur",
    en_attente: "En attente",
    envoye: "Envoyé",
    echec: "Échec",
    reessaye: "Réessayé",
  };
  return labels[status || ""] || "-";
}

async function getAccessToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || "";
}

async function apiFetch(path: string, init: RequestInit = {}) {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  return fetch(path, { ...init, headers });
}

export function InvitationWorkspace({ initialView = "dashboard" }: { initialView?: View }) {
  const imageFilesRef = useRef(new Map<string, File>());
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [view, setView] = useState<View>(initialView);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<DashboardStats>(emptyStats);
  const [historyRows, setHistoryRows] = useState<Array<Record<string, unknown>>>([]);
  const [errorRows, setErrorRows] = useState<Array<Record<string, unknown>>>([]);
  const [eventId, setEventId] = useState<string>("");
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [eventForm, setEventForm] = useState<EventForm>({
    titre: "",
    description: "",
    date_evenement: "",
    lieu: "",
  });
  const [guests, setGuests] = useState<GuestDraft[]>([]);
  const [sendWhatsapp, setSendWhatsapp] = useState(true);
  const [sendEmail, setSendEmail] = useState(true);
  const [settings, setSettings] = useState<ServiceSettings>(emptySettings);
  const [secrets, setSecrets] = useState({ whatsapp: false, resend: false, brevo: false });
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [testEmail, setTestEmail] = useState("");

  const readyGuests = useMemo(() => guests.filter((guest) => guest.errors.length === 0), [guests]);
  const invalidGuests = guests.length - readyGuests.length;
  const percent = progress.total ? Math.round((progress.current / progress.total) * 100) : 0;

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 4200);
  }, []);

  const loadStats = useCallback(async () => {
    if (!session) return;
    const response = await apiFetch("/api/stats");
    if (response.ok) setStats(await response.json());
  }, [session]);

  const loadHistory = useCallback(async () => {
    const response = await apiFetch("/api/history");
    if (response.ok) setHistoryRows((await response.json()).history);
  }, []);

  const loadErrors = useCallback(async () => {
    const response = await apiFetch("/api/errors");
    if (response.ok) setErrorRows((await response.json()).errors);
  }, []);

  const loadSettings = useCallback(async () => {
    const response = await apiFetch("/api/settings");
    if (response.ok) {
      const payload = await response.json();
      setSettings(payload.settings);
      setSecrets(payload.secrets);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    loadStats();
    loadSettings();
  }, [loadSettings, loadStats, session]);

  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (!session) return;
    if (view === "history") loadHistory();
    if (view === "errors") loadErrors();
    if (view === "dashboard") loadStats();
    if (view === "settings") loadSettings();
  }, [loadErrors, loadHistory, loadSettings, loadStats, session, view]);

  async function login(mode: "signin" | "signup") {
    setBusy(true);
    const action =
      mode === "signin"
        ? supabase.auth.signInWithPassword(loginForm)
        : supabase.auth.signUp({ email: loginForm.email, password: loginForm.password });
    const { error } = await action;
    setBusy(false);
    if (error) showToast(error.message);
    else showToast(mode === "signin" ? "Connexion réussie." : "Compte admin créé, vérifie l'e-mail si Supabase le demande.");
  }

  async function parseExcel(file: File) {
    if (!file.name.match(/\.(xlsx|csv)$/i)) {
      showToast("Format Excel invalide. Utilise .xlsx ou .csv.");
      return;
    }

    const data = await file.arrayBuffer();
    const workbook = XLSX.read(data);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
    const headers = Object.keys(rows[0] || {});
    const findColumn = (candidates: string[]) =>
      headers.find((header) => candidates.includes(normalizeName(header))) || "";

    const nameColumn = findColumn(["nom", "name"]);
    const phoneColumn = findColumn(["telephone", "tel", "phone"]);
    const emailColumn = findColumn(["email", "e mail", "mail"]);

    if (!nameColumn || !phoneColumn || !emailColumn) {
      showToast("Colonnes obligatoires manquantes: Nom, Téléphone, Email.");
      return;
    }

    const parsed = rows.map((row) => {
      const draft: GuestDraft = {
        tempId: crypto.randomUUID(),
        nom: String(row[nameColumn] || "").trim(),
        telephone: normalizePhone(String(row[phoneColumn] || "")),
        email: String(row[emailColumn] || "").trim(),
        status: "erreur",
        errors: [],
      };
      draft.errors = validateGuest(draft);
      draft.status = draft.errors.length ? "erreur" : "pret";
      return draft;
    });

    setGuests(parsed);
    setEventId("");
    showToast(`${parsed.length} invité(s) chargés depuis le fichier.`);
  }

  async function parseZip(file: File) {
    if (!file.name.match(/\.zip$/i)) {
      showToast("Dépose un fichier ZIP valide.");
      return;
    }

    const zip = await JSZip.loadAsync(file);
    const images = new Map<string, { file: File; filename: string; previewUrl: string }>();

    for (const entry of Object.values(zip.files)) {
      if (entry.dir || !imageExtension(entry.name)) continue;
      const filename = entry.name.split("/").pop() || entry.name;
      const blob = await entry.async("blob");
      const imageFile = new File([blob], filename, { type: `image/${imageExtension(filename) === "jpg" ? "jpeg" : imageExtension(filename)}` });
      images.set(normalizeName(filename), {
        file: imageFile,
        filename,
        previewUrl: URL.createObjectURL(imageFile),
      });
    }

    imageFilesRef.current.clear();
    setGuests((current) =>
      current.map((guest) => {
        const match = images.get(normalizeName(guest.nom));
        const next = {
          ...guest,
          imageKey: match ? guest.tempId : undefined,
          imageFileName: match?.filename,
          imagePreviewUrl: match?.previewUrl,
        };
        if (match) imageFilesRef.current.set(guest.tempId, match.file);
        next.errors = validateGuest(next);
        next.status = next.errors.length ? "erreur" : "pret";
        return next;
      }),
    );
    showToast(`${images.size} image(s) trouvée(s) dans le ZIP.`);
  }

  function updateGuest(tempId: string, field: "nom" | "telephone" | "email", value: string) {
    setGuests((current) =>
      current.map((guest) => {
        if (guest.tempId !== tempId) return guest;
        const next = {
          ...guest,
          [field]: field === "telephone" ? normalizePhone(value) : value,
        };
        next.errors = validateGuest(next);
        next.status = next.errors.length ? "erreur" : "pret";
        return next;
      }),
    );
  }

  async function saveImport() {
    if (!guests.length) {
      showToast("Importe d'abord un fichier Excel.");
      return "";
    }
    if (invalidGuests > 0) {
      showToast("Corrige les lignes en rouge avant de sauvegarder.");
      setView("preview");
      return "";
    }

    setBusy(true);
    const formData = new FormData();
    formData.append("event", JSON.stringify(eventForm));
    formData.append(
      "guests",
      JSON.stringify(
        guests.map((guest) => ({
          tempId: guest.tempId,
          nom: guest.nom,
          telephone: guest.telephone,
          email: guest.email,
          imageKey: guest.imageKey,
          imageFileName: guest.imageFileName,
        })),
      ),
    );

    for (const guest of guests) {
      const file = imageFilesRef.current.get(guest.tempId);
      if (file) formData.append(`image_${guest.tempId}`, file);
    }

    const response = await apiFetch("/api/import", { method: "POST", body: formData });
    const payload = await response.json();
    setBusy(false);

    if (!response.ok) {
      showToast(payload.error || "Import impossible.");
      return "";
    }

    setEventId(payload.eventId);
    setGuests((current) =>
      current.map((guest) => {
        const imported = payload.guests.find((item: { tempId: string }) => item.tempId === guest.tempId);
        return imported
          ? {
              ...guest,
              guestId: imported.guestId,
              invitationUrl: imported.invitationUrl,
              status: imported.invitationFound ? "pret" : "erreur",
              errors: imported.invitationFound ? [] : ["Invitation absente"],
            }
          : guest;
      }),
    );
    await loadStats();
    showToast("Import sauvegardé dans Supabase.");
    return payload.eventId as string;
  }

  async function startSending() {
    if (!sendWhatsapp && !sendEmail) {
      showToast("Sélectionne au moins WhatsApp ou E-mail.");
      return;
    }

    const currentEventId = eventId || (await saveImport());
    if (!currentEventId) return;

    setBusy(true);
    setProgress({ current: 0, total: guests.length });
    setGuests((current) => current.map((guest) => ({ ...guest, status: "en_attente" })));

    const response = await apiFetch("/api/send", {
      method: "POST",
      body: JSON.stringify({ eventId: currentEventId, sendWhatsapp, sendEmail }),
    });

    if (!response.ok || !response.body) {
      const payload = await response.json().catch(() => ({ error: "Envoi impossible." }));
      showToast(payload.error || "Envoi impossible.");
      setBusy(false);
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as SendProgressEvent;
        if (event.current !== undefined && event.total !== undefined) {
          setProgress({ current: event.current, total: event.total });
        }
        if (event.type === "guest" && event.guestId) {
          setGuests((current) =>
            current.map((guest) =>
              guest.guestId === event.guestId
                ? {
                    ...guest,
                    status: event.status || guest.status,
                    whatsappStatus: event.whatsappStatus || guest.whatsappStatus,
                    emailStatus: event.emailStatus || guest.emailStatus,
                  }
                : guest,
            ),
          );
        }
        if (event.type === "error") showToast(event.message || "Erreur d'envoi.");
        if (event.type === "done") showToast(event.message || "Campagne terminée.");
      }
    }

    setBusy(false);
    loadStats();
    loadHistory();
    loadErrors();
  }

  async function saveSettings() {
    setBusy(true);
    const response = await apiFetch("/api/settings", { method: "POST", body: JSON.stringify(settings) });
    setBusy(false);
    showToast(response.ok ? "Paramètres sauvegardés." : (await response.json()).error || "Sauvegarde impossible.");
    if (response.ok) loadSettings();
  }

  async function testService(channel: "whatsapp" | "email") {
    setBusy(true);
    const response = await apiFetch("/api/settings/test", {
      method: "POST",
      body: JSON.stringify({ channel, email: testEmail }),
    });
    const payload = await response.json().catch(() => ({}));
    setBusy(false);
    showToast(response.ok ? "Test réussi." : payload.error || "Test impossible.");
  }

  if (!authReady) {
    return (
      <main className="grid min-h-screen place-items-center bg-zinc-50">
        <Loader2 className="h-8 w-8 animate-spin text-zinc-700" />
      </main>
    );
  }

  if (!session) {
    return (
      <main className="grid min-h-screen place-items-center bg-[linear-gradient(135deg,#f8fafc,#eefcf8_52%,#fff7ed)] px-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-zinc-950 text-white">
              <Shield className="h-5 w-5" />
            </div>
            <CardTitle className="text-xl">Connexion administrateur</CardTitle>
            <p className="mt-2 text-sm text-zinc-500">Accès sécurisé par Supabase Auth.</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>E-mail</Label>
              <Input type="email" value={loginForm.email} onChange={(event) => setLoginForm({ ...loginForm, email: event.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>Mot de passe</Label>
              <Input
                type="password"
                value={loginForm.password}
                onChange={(event) => setLoginForm({ ...loginForm, password: event.target.value })}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button disabled={busy} onClick={() => login("signin")}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Connexion
              </Button>
              <Button disabled={busy} variant="secondary" onClick={() => login("signup")}>
                Créer admin
              </Button>
            </div>
          </CardContent>
        </Card>
        {toast && <Toast message={toast} />}
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-950">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-72 border-r border-zinc-200 bg-white lg:block">
        <div className="flex h-16 items-center gap-3 border-b border-zinc-100 px-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-950 text-white">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <p className="font-semibold">InviteFlow</p>
            <p className="text-xs text-zinc-500">Distribution digitale</p>
          </div>
        </div>
        <nav className="space-y-1 p-3">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={cn(
                "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950",
                view === item.id && "bg-zinc-950 text-white hover:bg-zinc-900 hover:text-white",
              )}
              onClick={() => setView(item.id)}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </button>
          ))}
        </nav>
      </aside>

      <div className="lg:pl-72">
        <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/95 backdrop-blur">
          <div className="flex min-h-16 flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-8">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Gestion des invitations</p>
              <h1 className="text-xl font-semibold text-zinc-950">{navItems.find((item) => item.id === view)?.label}</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 overflow-x-auto lg:hidden">
                {navItems.map((item) => (
                  <Button key={item.id} size="icon" variant={view === item.id ? "primary" : "secondary"} onClick={() => setView(item.id)}>
                    <item.icon className="h-4 w-4" />
                  </Button>
                ))}
              </div>
              <Button variant="secondary" onClick={() => supabase.auth.signOut()}>
                <LogOut className="h-4 w-4" />
                Déconnexion
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-8">
          {view === "dashboard" && <DashboardView stats={stats} guests={guests} />}
          {view === "import" && (
            <ImportView
              busy={busy}
              eventForm={eventForm}
              guests={guests}
              invalidGuests={invalidGuests}
              readyGuests={readyGuests.length}
              onEventChange={setEventForm}
              onExcel={parseExcel}
              onZip={parseZip}
              onSave={saveImport}
              onPreview={() => setView("preview")}
            />
          )}
          {view === "preview" && (
            <PreviewView
              busy={busy}
              guests={guests}
              progress={progress}
              percent={percent}
              sendWhatsapp={sendWhatsapp}
              sendEmail={sendEmail}
              onUpdateGuest={updateGuest}
              onSendWhatsapp={setSendWhatsapp}
              onSendEmail={setSendEmail}
              onStart={startSending}
            />
          )}
          {view === "settings" && (
            <SettingsView
              busy={busy}
              settings={settings}
              secrets={secrets}
              testEmail={testEmail}
              onSettings={setSettings}
              onTestEmail={setTestEmail}
              onSave={saveSettings}
              onTest={testService}
            />
          )}
          {view === "history" && <HistoryView rows={historyRows} />}
          {view === "errors" && <ErrorsView rows={errorRows} />}
        </main>
      </div>
      {toast && <Toast message={toast} />}
    </div>
  );
}

function Toast({ message }: { message: string }) {
  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-lg border border-zinc-200 bg-white px-4 py-3 text-sm font-medium text-zinc-800 shadow-lg">
      {message}
    </div>
  );
}

function DashboardView({ stats, guests }: { stats: DashboardStats; guests: GuestDraft[] }) {
  const cards = [
    { label: "Total invités", value: stats.totalGuests || guests.length, icon: Users, tone: "bg-cyan-50 text-cyan-700" },
    { label: "Envois réussis", value: stats.successCount, icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-700" },
    { label: "Échecs", value: stats.failedCount, icon: XCircle, tone: "bg-red-50 text-red-700" },
    { label: "E-mails envoyés", value: stats.emailSent, icon: Mail, tone: "bg-indigo-50 text-indigo-700" },
    { label: "WhatsApp envoyés", value: stats.whatsappSent, icon: MessageCircle, tone: "bg-lime-50 text-lime-700" },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map((card) => (
          <Card key={card.label}>
            <CardContent className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm text-zinc-500">{card.label}</p>
                <p className="mt-2 text-3xl font-semibold">{card.value}</p>
              </div>
              <div className={cn("flex h-11 w-11 items-center justify-center rounded-lg", card.tone)}>
                <card.icon className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Flux global</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-5">
            {["EVENT", "GUESTS", "GUEST_INVITATIONS", "SEND_CAMPAIGN", "LOGS"].map((step, index) => (
              <div key={step} className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-xs font-semibold text-zinc-500">Étape {index + 1}</p>
                <p className="mt-2 text-sm font-semibold text-zinc-950">{step}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ImportView(props: {
  busy: boolean;
  eventForm: EventForm;
  guests: GuestDraft[];
  invalidGuests: number;
  readyGuests: number;
  onEventChange: (event: EventForm) => void;
  onExcel: (file: File) => void;
  onZip: (file: File) => void;
  onSave: () => void;
  onPreview: () => void;
}) {
  return (
    <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
      <Card>
        <CardHeader>
          <CardTitle>Événement</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-2">
            <Label>Titre</Label>
            <Input value={props.eventForm.titre} onChange={(event) => props.onEventChange({ ...props.eventForm, titre: event.target.value })} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Date</Label>
              <Input
                type="date"
                value={props.eventForm.date_evenement}
                onChange={(event) => props.onEventChange({ ...props.eventForm, date_evenement: event.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Lieu</Label>
              <Input value={props.eventForm.lieu} onChange={(event) => props.onEventChange({ ...props.eventForm, lieu: event.target.value })} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Description</Label>
            <Textarea
              value={props.eventForm.description}
              onChange={(event) => props.onEventChange({ ...props.eventForm, description: event.target.value })}
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4">
        <FileDrop
          icon={FileSpreadsheet}
          title="Importer le fichier Excel"
          text="Colonnes attendues: Nom, Téléphone, Email."
          accept=".xlsx,.csv"
          onFile={props.onExcel}
        />
        <FileDrop
          icon={FileArchive}
          title="Importer le ZIP des invitations"
          text="Images attendues: JPG, JPEG ou PNG, nommées comme les invités."
          accept=".zip"
          onFile={props.onZip}
        />
        <Card>
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <Badge tone="info">{props.guests.length} invités</Badge>
              <Badge tone="success">{props.readyGuests} prêts</Badge>
              <Badge tone={props.invalidGuests ? "danger" : "neutral"}>{props.invalidGuests} à corriger</Badge>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={props.onPreview}>
                Aperçu
              </Button>
              <Button disabled={props.busy || !props.guests.length} onClick={props.onSave}>
                {props.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Sauvegarder
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function FileDrop(props: {
  icon: React.ElementType;
  title: string;
  text: string;
  accept: string;
  onFile: (file: File) => void;
}) {
  return (
    <label className="block cursor-pointer rounded-lg border border-dashed border-zinc-300 bg-white p-6 transition hover:border-zinc-500 hover:bg-zinc-50">
      <input
        className="sr-only"
        type="file"
        accept={props.accept}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) props.onFile(file);
          event.currentTarget.value = "";
        }}
      />
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-zinc-950 text-white">
          <props.icon className="h-5 w-5" />
        </div>
        <div>
          <p className="font-semibold">{props.title}</p>
          <p className="mt-1 text-sm text-zinc-500">{props.text}</p>
        </div>
      </div>
    </label>
  );
}

function PreviewView(props: {
  busy: boolean;
  guests: GuestDraft[];
  progress: { current: number; total: number };
  percent: number;
  sendWhatsapp: boolean;
  sendEmail: boolean;
  onUpdateGuest: (tempId: string, field: "nom" | "telephone" | "email", value: string) => void;
  onSendWhatsapp: (value: boolean) => void;
  onSendEmail: (value: boolean) => void;
  onStart: () => void;
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-center">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm font-medium text-zinc-700">
                Envoi {props.progress.current} / {props.progress.total || props.guests.length}
              </p>
              <p className="text-sm text-zinc-500">{props.percent}%</p>
            </div>
            <Progress value={props.percent} />
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox checked={props.sendWhatsapp} onChange={(event) => props.onSendWhatsapp(event.target.checked)} />
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox checked={props.sendEmail} onChange={(event) => props.onSendEmail(event.target.checked)} />
                <Mail className="h-4 w-4" />
                E-mail
              </label>
            </div>
          </div>
          <Button disabled={props.busy || !props.guests.length || (!props.sendWhatsapp && !props.sendEmail)} onClick={props.onStart}>
            {props.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Lancer l'envoi
          </Button>
        </CardContent>
      </Card>
      <GuestsTable guests={props.guests} editable onUpdateGuest={props.onUpdateGuest} />
    </div>
  );
}

function GuestsTable({
  guests,
  editable = false,
  onUpdateGuest,
}: {
  guests: GuestDraft[];
  editable?: boolean;
  onUpdateGuest?: (tempId: string, field: "nom" | "telephone" | "email", value: string) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Vérification avant envoi</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead className="border-b border-zinc-100 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Nom</th>
              <th className="px-4 py-3">Téléphone</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Invitation</th>
              <th className="px-4 py-3">Statut</th>
              <th className="px-4 py-3">WhatsApp</th>
              <th className="px-4 py-3">E-mail</th>
            </tr>
          </thead>
          <tbody>
            {guests.map((guest) => (
              <tr key={guest.tempId} className={cn("border-b border-zinc-100", guest.errors.length && "bg-red-50/70")}>
                <td className="px-4 py-3">
                  {editable ? <Input value={guest.nom} onChange={(event) => onUpdateGuest?.(guest.tempId, "nom", event.target.value)} /> : guest.nom}
                </td>
                <td className="px-4 py-3">
                  {editable ? (
                    <Input value={guest.telephone} onChange={(event) => onUpdateGuest?.(guest.tempId, "telephone", event.target.value)} />
                  ) : (
                    guest.telephone
                  )}
                </td>
                <td className="px-4 py-3">
                  {editable ? <Input value={guest.email} onChange={(event) => onUpdateGuest?.(guest.tempId, "email", event.target.value)} /> : guest.email}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={guest.imageFileName ? "success" : "danger"}>{guest.imageFileName ? "Oui" : "Non"}</Badge>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-col gap-1">
                    <Badge tone={statusTone(guest.status)}>{statusLabel(guest.status)}</Badge>
                    {guest.errors.length > 0 && <span className="max-w-xs text-xs text-red-700">{guest.errors.join(", ")}</span>}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <Badge tone={statusTone(guest.whatsappStatus)}>{statusLabel(guest.whatsappStatus)}</Badge>
                </td>
                <td className="px-4 py-3">
                  <Badge tone={statusTone(guest.emailStatus)}>{statusLabel(guest.emailStatus)}</Badge>
                </td>
              </tr>
            ))}
            {!guests.length && (
              <tr>
                <td className="px-4 py-10 text-center text-zinc-500" colSpan={7}>
                  Aucun invité chargé.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function SettingsView(props: {
  busy: boolean;
  settings: ServiceSettings;
  secrets: { whatsapp: boolean; resend: boolean; brevo: boolean };
  testEmail: string;
  onSettings: (settings: ServiceSettings) => void;
  onTestEmail: (value: string) => void;
  onSave: () => void;
  onTest: (channel: "whatsapp" | "email") => void;
}) {
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>WhatsApp Cloud API</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Access Token</Label>
            <Input value={props.secrets.whatsapp ? "Configuré côté serveur" : ""} disabled placeholder="WHATSAPP_ACCESS_TOKEN dans .env.local" />
          </div>
          <div className="space-y-2">
            <Label>Phone Number ID</Label>
            <Input
              value={props.settings.whatsapp_phone_number_id}
              onChange={(event) => props.onSettings({ ...props.settings, whatsapp_phone_number_id: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>Business Account ID</Label>
            <Input
              value={props.settings.whatsapp_business_account_id}
              onChange={(event) => props.onSettings({ ...props.settings, whatsapp_business_account_id: event.target.value })}
            />
          </div>
          <div className="flex gap-2">
            <Button disabled={props.busy} onClick={props.onSave}>
              <Save className="h-4 w-4" />
              Sauvegarder
            </Button>
            <Button disabled={props.busy} variant="secondary" onClick={() => props.onTest("whatsapp")}>
              Tester
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>E-mail Resend ou Brevo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Badge tone={props.secrets.resend ? "success" : "neutral"}>Resend {props.secrets.resend ? "configuré" : "absent"}</Badge>
            <Badge tone={props.secrets.brevo ? "success" : "neutral"}>Brevo {props.secrets.brevo ? "configuré" : "absent"}</Badge>
          </div>
          <div className="space-y-2">
            <Label>Adresse expéditrice</Label>
            <Input
              value={props.settings.resend_sender_email}
              onChange={(event) => props.onSettings({ ...props.settings, resend_sender_email: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>Adresse de test</Label>
            <Input type="email" value={props.testEmail} onChange={(event) => props.onTestEmail(event.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button disabled={props.busy} onClick={props.onSave}>
              <Save className="h-4 w-4" />
              Sauvegarder
            </Button>
            <Button disabled={props.busy} variant="secondary" onClick={() => props.onTest("email")}>
              Tester
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function HistoryView({ rows }: { rows: Array<Record<string, unknown>> }) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>Campagnes d'envoi</CardTitle>
        <Button variant="secondary" disabled={!rows.length} onClick={() => downloadCsv("historique-campagnes.csv", rows)}>
          <Download className="h-4 w-4" />
          Rapport CSV
        </Button>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="border-b border-zinc-100 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Destinataires</th>
              <th className="px-4 py-3">Réussites</th>
              <th className="px-4 py-3">Échecs</th>
              <th className="px-4 py-3">Canal</th>
              <th className="px-4 py-3">Statut</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={String(row.id)} className="border-b border-zinc-100">
                <td className="px-4 py-3">{formatDate(String(row.created_at || ""))}</td>
                <td className="px-4 py-3">{String(row.total_guests || 0)}</td>
                <td className="px-4 py-3">{String(row.success_count || 0)}</td>
                <td className="px-4 py-3">{String(row.failed_count || 0)}</td>
                <td className="px-4 py-3">
                  {row.send_whatsapp && row.send_email ? "WhatsApp + E-mail" : row.send_whatsapp ? "WhatsApp" : "E-mail"}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={String(row.status).includes("erreur") ? "warning" : "success"}>{String(row.status || "-")}</Badge>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td className="px-4 py-10 text-center text-zinc-500" colSpan={6}>
                  Aucune campagne enregistrée.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function ErrorsView({ rows }: { rows: Array<Record<string, unknown>> }) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>Journal des erreurs</CardTitle>
        <Button variant="secondary" disabled={!rows.length} onClick={() => downloadCsv("journal-erreurs.csv", rows)}>
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-zinc-100 bg-zinc-50 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Message</th>
              <th className="px-4 py-3">Invité</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={String(row.id)} className="border-b border-zinc-100">
                <td className="px-4 py-3">{formatDate(String(row.created_at || ""))}</td>
                <td className="px-4 py-3">
                  <Badge tone="danger">{String(row.type || "-")}</Badge>
                </td>
                <td className="px-4 py-3">{String(row.message || "-")}</td>
                <td className="px-4 py-3">{String(row.guest_id || "-")}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td className="px-4 py-10 text-center text-zinc-500" colSpan={4}>
                  Aucun incident enregistré.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
