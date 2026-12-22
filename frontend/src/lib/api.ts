import type { Session } from "@supabase/supabase-js";
import { getApiUrl } from "./supabase";

type ApiError = {
  error?: unknown;
};

export async function apiRequest<T>(
  path: string,
  session: Session,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${session.access_token}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${getApiUrl()}${path}`, { ...options, headers });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload
      ? (payload as ApiError).error
      : null;
    throw new Error(typeof message === "string" ? message : "Permintaan gagal. Coba lagi.");
  }
  return payload as T;
}
