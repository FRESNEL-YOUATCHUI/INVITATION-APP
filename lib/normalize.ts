export function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\.[^.]+$/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function normalizePhone(value: string) {
  const trimmed = value.trim();
  const prefix = trimmed.startsWith("+") ? "+" : "";
  return prefix + trimmed.replace(/[^\d]/g, "");
}

export function isValidPhone(value: string) {
  const phone = normalizePhone(value);
  return /^\+?\d{7,15}$/.test(phone);
}

export function imageExtension(filename: string) {
  const match = filename.toLowerCase().match(/\.(jpg|jpeg|png)$/);
  return match?.[1] ?? null;
}
