import type {
  ApiList,
  ApiOne,
  CcAssignableBin,
  CcAssignableItem,
  CcAssignInput,
  CcAssignment,
  CcCounter,
  CcItem,
  CcMe,
  CcOptions,
  CcPermissionGrant,
  CcPermissionMatrix,
  CcPlanDetail,
  CcPlanHistoryRow,
  CcPlanInput,
  CcPlanListRow,
  CcPlanListSummary,
  CcBin,
  CcRack,
  CcReasonCode,
  CcSettings,
  CcSettingsHistoryRow,
  CcSettingsInput,
  CcSplitInput,
  CcSplitResult,
  CcWarehouse,
  CcWarehouseSettings,
  CcZone,
} from "@/types/cycleCount";

const API_BASE = `${(process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "")}/api/cycle-count`;
const TOKEN_KEY = "sims_token";
const USER_KEY = "sims_user";
const EXPORT_PAGE_SIZE = 100;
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
  counters: (signal?: AbortSignal) => request<ApiOne<CcCounter[]> & { roles: string[] }>("/lookups/counters", { signal }),

  settings: (signal?: AbortSignal) => request<ApiOne<CcSettings>>("/settings", { signal }),
  saveSettings: (body: CcSettingsInput) => request<ApiOne<CcSettings> & { message: string }>("/settings", { method: "PUT", body }),
  effectiveSettings: (warehouseId: string, signal?: AbortSignal) =>
    request<ApiOne<CcSettings>>("/settings/effective", { query: { warehouse_id: warehouseId }, signal }),
  warehouseSettings: (signal?: AbortSignal) => request<ApiOne<CcWarehouseSettings[]>>("/settings/warehouses", { signal }),
  saveWarehouseSettings: (warehouseId: string, body: Partial<CcSettingsInput>) =>
    request<ApiOne<CcSettings>>(`/settings/warehouses/${encodeURIComponent(warehouseId)}`, { method: "PUT", body }),
  removeWarehouseSettings: (warehouseId: string) =>
    request<ApiOne<CcSettings>>(`/settings/warehouses/${encodeURIComponent(warehouseId)}`, { method: "DELETE" }),
  settingsHistory: (query: Query, signal?: AbortSignal) => request<ApiList<CcSettingsHistoryRow>>("/settings/history", { query, signal }),

  permissions: (signal?: AbortSignal) => request<ApiOne<CcPermissionMatrix>>("/permissions", { signal }),
  savePermissions: (grants: CcPermissionGrant[]) =>
    request<ApiOne<CcPermissionMatrix>>("/permissions", { method: "PUT", body: { grants } }),

  reasonCodes: (signal?: AbortSignal) => request<ApiOne<CcReasonCode[]>>("/reason-codes", { query: { include_inactive: true }, signal }),
  createReasonCode: (body: { reason_code: string; reason_name: string; sort_order: number }) =>
    request<ApiOne<CcReasonCode>>("/reason-codes", { method: "POST", body }),
  updateReasonCode: (code: string, body: { reason_name?: string; sort_order?: number; is_active?: boolean }) =>
    request<ApiOne<CcReasonCode>>(`/reason-codes/${encodeURIComponent(code)}`, { method: "PUT", body }),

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

  assignments: (planId: string, signal?: AbortSignal) =>
    request<ApiOne<CcAssignment[]>>(`/plans/${encodeURIComponent(planId)}/assignments`, { signal }),
  assignableBins: (planId: string, query: Query, signal?: AbortSignal) =>
    request<ApiList<CcAssignableBin>>(`/plans/${encodeURIComponent(planId)}/assignable-bins`, { query, signal }),
  assignableItems: (planId: string, query: Query, signal?: AbortSignal) =>
    request<ApiList<CcAssignableItem>>(`/plans/${encodeURIComponent(planId)}/assignable-items`, { query, signal }),
  createAssignment: (planId: string, body: CcAssignInput) =>
    request<ApiOne<{ assignment_id: string; targets: number; lines: number }> & { message: string }>(`/plans/${encodeURIComponent(planId)}/assignments`, {
      method: "POST",
      body,
    }),
  splitAssignments: (planId: string, body: CcSplitInput) =>
    request<ApiOne<CcSplitResult> & { message: string }>(`/plans/${encodeURIComponent(planId)}/assignments/split`, { method: "POST", body }),
  reassignAssignment: (assignmentId: string, assignedUserId: number) =>
    request<ApiOne<{ assignment_id: string }> & { message: string }>(`/assignments/${encodeURIComponent(assignmentId)}/reassign`, {
      method: "POST",
      body: { assigned_user_id: assignedUserId },
    }),
  cancelAssignment: (assignmentId: string) =>
    request<ApiOne<{ assignment_id: string }> & { message: string }>(`/assignments/${encodeURIComponent(assignmentId)}`, { method: "DELETE" }),
};

export async function fetchAllPlans(query: Query) {
  const all: CcPlanListRow[] = [];
  let page = 1;
  let pages = 1;
  do {
    const result = await ccApi.plans({ ...query, page, limit: EXPORT_PAGE_SIZE });
    all.push(...result.data);
    pages = result.pagination.totalPages;
    page += 1;
  } while (page <= pages);
  return all;
}
