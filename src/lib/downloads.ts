import { getPublicRuntimeConfig } from "./runtimeConfig";

export function formatFileSize(bytes?: number | string | null): string {
  const n = Number(bytes ?? 0);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return unit === 0 ? `${Math.round(value)} B` : `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unit]}`;
}

export function resolveApiUrl(relativePath: string): string {
  const base = (getPublicRuntimeConfig().apiBaseUrl || "").replace(/\/+$/, "");
  const path = relativePath.startsWith("/") ? relativePath : `/${relativePath}`;
  return base ? `${base}${path}` : path;
}

export async function downloadApiFile(
  relativeUrl: string,
  filename: string,
  getToken?: () => Promise<string | null>
): Promise<void> {
  const url = resolveApiUrl(relativeUrl);
  const token = getToken ? await getToken() : null;
  if (!token) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!resp.ok) {
    throw new Error(`Download failed (${resp.status})`);
  }
  const blob = await resp.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
