import type {
  ApiList,
  ApiOne,
  CcItem,
  CcMe,
  CcOptions,
  CcPlanDetail,
  CcPlanHistoryRow,
  CcPlanInput,
  CcPlanListRow,
  CcPlanListSummary,
  CcBin,
  CcRack,
  CcSettings,
  CcWarehouse,
  CcZone,
} from "@/types/cycleCount";

const API_BASE = `${(process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "")}/api/cycle-count`;
const TOKEN_KEY = "sims_token";
const USER_KEY = "sims_user";
const NETWORK_MESSAGE = "Cannot reach the server. Check that the backend is running and try again.";
const SESSION_MESSAGE = "Your session has ended. Please sign in again.";

type Query = Record<string, string | number | boolean | null | undefined>;

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
};

const buildUrl = (path: string, query?: Query) => {
  const params = new URLSearchParams();
  Object.entries(query || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      params.append(key, String(value));
    }
  });
  const text = params.toString();
  return `${API_BASE}${path}${text ? `?${text}` : ""}`;
};

const endSession = () => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  window.location.href = "/signin";
};

async function request<T>(path: string, { method = "GET", query, body, signal }: RequestOptions = {}): Promise<T> {
  const token = typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
  if (!token) {
    endSession();
    throw new Error(SESSION_MESSAGE);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      cache: "no-store",
      signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error(NETWORK_MESSAGE);
  }

  let json: { success?: boolean; message?: string } | null = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }

  if (response.status === 401) {
    endSession();
    throw new Error(SESSION_MESSAGE);
  }
  if (!response.ok || !json || json.success === false) {
    throw new Error(json?.message || `Request failed (HTTP ${response.status}).`);
  }
  return json as T;
}

export const errorMessage = (error: unknown, fallback = "Something went wrong. Please try again.") =>
  error instanceof Error && error.message ? error.message : fallback;

export const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

export const ccApi = {
  me: (signal?: AbortSignal) => request<ApiOne<CcMe>>("/me", { signal }),
  options: (signal?: AbortSignal) => request<ApiOne<CcOptions>>("/options", { signal }),

  warehouses: (signal?: AbortSignal) => request<ApiOne<CcWarehouse[]>>("/lookups/warehouses", { signal }),
  zones: (warehouseId: string, signal?: AbortSignal) =>
    request<ApiOne<CcZone[]>>("/lookups/zones", { query: { warehouse_id: warehouseId }, signal }),
  racks: (zoneId: string, signal?: AbortSignal) =>
    request<ApiOne<CcRack[]>>("/lookups/racks", { query: { zone_id: zoneId }, signal }),
  bins: (query: { warehouse_id: string; zone_id?: string; rack_id?: string; search?: string; limit?: number }, signal?: AbortSignal) =>
    request<ApiList<CcBin>>("/lookups/bins", { query, signal }),
  items: (query: { search?: string; category?: string; limit?: number }, signal?: AbortSignal) =>
    request<ApiOne<CcItem[]>>("/lookups/items", { query, signal }),
  categories: (signal?: AbortSignal) => request<ApiOne<string[]>>("/lookups/categories", { signal }),

  settings: (warehouseId?: string, signal?: AbortSignal) =>
    request<ApiOne<CcSettings>>("/settings", { query: { warehouse_id: warehouseId }, signal }),
  saveSettings: (body: CcSettings) => request<ApiOne<CcSettings> & { message: string }>("/settings", { method: "PUT", body }),

  plans: (query: Query, signal?: AbortSignal) =>
    request<ApiList<CcPlanListRow> & { summary: CcPlanListSummary }>("/plans", { query, signal }),
  plan: (id: string, signal?: AbortSignal) => request<ApiOne<CcPlanDetail>>(`/plans/${encodeURIComponent(id)}`, { signal }),
  planHistory: (id: string, query: Query, signal?: AbortSignal) =>
    request<ApiList<CcPlanHistoryRow>>(`/plans/${encodeURIComponent(id)}/history`, { query, signal }),
  createPlan: (body: CcPlanInput) =>
    request<ApiOne<{ cycle_count_id: string; count_number: string }> & { message: string }>("/plans", { method: "POST", body }),
  updatePlan: (id: string, body: CcPlanInput) =>
    request<{ success: boolean; message: string }>(`/plans/${encodeURIComponent(id)}`, { method: "PUT", body }),
  deletePlan: (id: string) => request<{ success: boolean; message: string }>(`/plans/${encodeURIComponent(id)}`, { method: "DELETE" }),
  releasePlan: (id: string) =>
    request<{ success: boolean; message: string }>(`/plans/${encodeURIComponent(id)}/release`, { method: "POST" }),
  closePlan: (id: string, remarks: string) =>
    request<{ success: boolean; message: string }>(`/plans/${encodeURIComponent(id)}/close`, { method: "POST", body: { remarks } }),
};
