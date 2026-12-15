import type {
  ApiList,
  ApiOne,
  CcApprovalDecision,
  CcApprovalDetail,
  CcApprovalOptions,
  CcApprovalPlan,
  CcApprovalSummary,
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
  CcPostBatch,
  CcPostBatchDetail,
  CcPostLine,
  CcPostOptions,
  CcPostResult,
  CcPostSummary,
  CcBin,
  CcCountEntry,
  CcFoundItemInput,
  CcRack,
  CcReasonCode,
  CcReconDecision,
  CcReconLine,
  CcReconOptions,
  CcReconPlan,
  CcReconSummary,
  CcRecountInput,
  CcRecountOptions,
  CcRecountPlan,
  CcRecountRow,
  CcRecountSummary,
  CcRecountTask,
  CcSettings,
  CcSettingsHistoryRow,
  CcSettingsInput,
  CcSplitInput,
  CcSplitResult,
  CcTaskDetail,
  CcTaskLine,
  CcTaskOptions,
  CcTaskRow,
  CcTaskState,
  CcTaskSummary,
  CcWarehouse,
  CcWarehouseSettings,
  CcZone,
} from "@/types/cycleCount";

const API_BASE = `${(process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "")}/api/cycle-count`;
const TOKEN_KEY = "sims_token";
const USER_KEY = "sims_user";
const EXPORT_PAGE_SIZE = 100;
const LINE_PAGE_SIZE = 200;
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

  taskOptions: (signal?: AbortSignal) => request<ApiOne<CcTaskOptions>>("/tasks/options", { signal }),
  tasks: (query: Query, signal?: AbortSignal) => request<ApiList<CcTaskRow> & { summary: CcTaskSummary }>("/tasks", { query, signal }),
  task: (id: string, signal?: AbortSignal) => request<ApiOne<CcTaskDetail>>(`/my-tasks/${encodeURIComponent(id)}`, { signal }),
  taskLines: (id: string, query: Query, signal?: AbortSignal) =>
    request<ApiList<CcTaskLine> & { can_see_system_qty: boolean; task: CcTaskState }>(`/my-tasks/${encodeURIComponent(id)}/lines`, { query, signal }),
  saveCounts: (id: string, body: { lines: CcCountEntry[]; counter_remarks: string | null }) =>
    request<ApiOne<{ saved: number; assignment_status: string }> & { message: string }>(`/my-tasks/${encodeURIComponent(id)}/counts`, { method: "PUT", body }),
  pauseTask: (id: string, counterRemarks: string | null) =>
    request<{ success: boolean; message: string }>(`/my-tasks/${encodeURIComponent(id)}/pause`, { method: "POST", body: { counter_remarks: counterRemarks } }),
  submitTask: (id: string, counterRemarks: string | null) =>
    request<{ success: boolean; message: string }>(`/my-tasks/${encodeURIComponent(id)}/submit`, { method: "POST", body: { counter_remarks: counterRemarks } }),
  addFoundItem: (id: string, body: CcFoundItemInput) =>
    request<{ success: boolean; message: string }>(`/my-tasks/${encodeURIComponent(id)}/found-items`, { method: "POST", body }),

  recountQueue: (query: Query, signal?: AbortSignal) =>
    request<ApiList<CcRecountRow> & { summary: CcRecountSummary }>("/recount-queue", { query, signal }),
  recountOptions: (signal?: AbortSignal) => request<ApiOne<CcRecountOptions>>("/recount-queue/options", { signal }),
  recountPlan: (id: string, signal?: AbortSignal) => request<ApiOne<CcRecountPlan>>(`/recount-queue/plans/${encodeURIComponent(id)}`, { signal }),
  recountTask: (id: string, signal?: AbortSignal) => request<ApiOne<CcRecountTask>>(`/recount-queue/tasks/${encodeURIComponent(id)}`, { signal }),
  createRecount: (planId: string, body: CcRecountInput) =>
    request<ApiOne<{ assignment_id: string; task_number: string; round: number; lines: number; same_counter: boolean }> & { message: string }>(
      `/plans/${encodeURIComponent(planId)}/recounts`,
      { method: "POST", body }
    ),
  reconLines: (query: Query, signal?: AbortSignal) =>
    request<ApiList<CcReconLine> & { summary: CcReconSummary }>("/reconciliation/lines", { query, signal }),
  reconOptions: (signal?: AbortSignal) => request<ApiOne<CcReconOptions>>("/reconciliation/options", { signal }),
  reconPlans: (query: Query, signal?: AbortSignal) => request<ApiOne<CcReconPlan[]>>("/reconciliation/plans", { query, signal }),
  reconPlan: (id: string, signal?: AbortSignal) => request<ApiOne<CcReconPlan>>(`/reconciliation/plans/${encodeURIComponent(id)}`, { signal }),
  saveReconciliation: (planId: string, lines: CcReconDecision[]) =>
    request<ApiOne<{ saved: number }> & { message: string }>(`/plans/${encodeURIComponent(planId)}/reconciliation`, { method: "PUT", body: { lines } }),
  reconcilePlan: (id: string) =>
    request<{ success: boolean; message: string }>(`/plans/${encodeURIComponent(id)}/reconcile`, { method: "POST" }),
  reopenPlan: (id: string, remarks: string) =>
    request<{ success: boolean; message: string }>(`/plans/${encodeURIComponent(id)}/reopen`, { method: "POST", body: { remarks } }),
  submitApproval: (id: string, remarks: string) =>
    request<{ success: boolean; message: string }>(`/plans/${encodeURIComponent(id)}/submit-approval`, { method: "POST", body: { remarks } }),
  approvals: (query: Query, signal?: AbortSignal) =>
    request<ApiList<CcApprovalPlan> & { summary: CcApprovalSummary }>("/approvals", { query, signal }),
  approvalOptions: (signal?: AbortSignal) => request<ApiOne<CcApprovalOptions>>("/approvals/options", { signal }),
  approvalPlan: (id: string, signal?: AbortSignal) => request<ApiOne<CcApprovalDetail>>(`/approvals/plans/${encodeURIComponent(id)}`, { signal }),
  decideApproval: (id: string, decision: CcApprovalDecision, remarks: string) =>
    request<{ success: boolean; message: string }>(`/plans/${encodeURIComponent(id)}/approval`, { method: "POST", body: { decision, remarks } }),
  postingLines: (query: Query, signal?: AbortSignal) =>
    request<ApiList<CcPostLine> & { summary: CcPostSummary }>("/posting/lines", { query, signal }),
  postingOptions: (signal?: AbortSignal) => request<ApiOne<CcPostOptions>>("/posting/options", { signal }),
  postPlan: (id: string) => request<ApiOne<CcPostResult> & { message: string }>(`/plans/${encodeURIComponent(id)}/post`, { method: "POST" }),
  postingBatches: (query: Query, signal?: AbortSignal) => request<ApiList<CcPostBatch>>("/posting/batches", { query, signal }),
  postingBatch: (id: string, signal?: AbortSignal) => request<ApiOne<CcPostBatchDetail>>(`/posting/batches/${encodeURIComponent(id)}`, { signal }),
  reverseBatch: (id: string, remarks: string) =>
    request<ApiOne<CcPostResult> & { message: string }>(`/posting/batches/${encodeURIComponent(id)}/reverse`, { method: "POST", body: { remarks } }),
};

const fetchAllPages = async <T>(load: (page: number) => Promise<ApiList<T>>) => {
  const all: T[] = [];
  let page = 1;
  let pages = 1;
  do {
    const result = await load(page);
    all.push(...result.data);
    pages = result.pagination.totalPages;
    page += 1;
  } while (page <= pages);
  return all;
};

export const fetchAllTasks = (query: Query) => fetchAllPages((page) => ccApi.tasks({ ...query, page, page_size: EXPORT_PAGE_SIZE }));

export async function fetchAllTaskLines(id: string, signal?: AbortSignal) {
  let canSee = false;
  let state: CcTaskState | null = null;
  const lines = await fetchAllPages((page) =>
    ccApi.taskLines(id, { page, page_size: LINE_PAGE_SIZE }, signal).then((result) => {
      canSee = result.can_see_system_qty;
      state = result.task;
      return result;
    })
  );
  return { lines, canSee, state: state as CcTaskState | null };
}

export const fetchAllPlans = (query: Query) => fetchAllPages((page) => ccApi.plans({ ...query, page, limit: EXPORT_PAGE_SIZE }));

export const fetchAllRecounts = (query: Query) => fetchAllPages((page) => ccApi.recountQueue({ ...query, page, limit: EXPORT_PAGE_SIZE }));

export const fetchAllApprovals = (query: Query) => fetchAllPages((page) => ccApi.approvals({ ...query, page, limit: EXPORT_PAGE_SIZE }));

export const fetchAllReconLines =(query: Query) => fetchAllPages((page) => ccApi.reconLines({ ...query, page, limit: LINE_PAGE_SIZE }));

export const fetchAllPostingLines = (query: Query) => fetchAllPages((page) => ccApi.postingLines({ ...query, page, limit: LINE_PAGE_SIZE }));
