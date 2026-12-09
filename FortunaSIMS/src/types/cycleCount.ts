export type CcPlanStatus =
  | "Draft"
  | "Released"
  | "In Progress"
  | "Reconciled"
  | "Pending Approval"
  | "Approved"
  | "Posted"
  | "Closed";

export type CcPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type ApiOne<T> = { success: boolean; message?: string; data: T };
export type ApiList<T> = { success: boolean; message?: string; data: T[]; pagination: CcPagination };

export type CcPermissions = {
  manage: boolean;
  count: boolean;
  reconcile: boolean;
  approve: boolean;
  post: boolean;
  settings: boolean;
};

export type CcMe = {
  id: number;
  employee_id: string | null;
  name: string;
  email: string;
  role: string;
  department: string | null;
  permissions: CcPermissions;
};

export type CcReason = { code: string; name: string };

export type CcOptions = {
  planStatuses: CcPlanStatus[];
  approvalStatuses: string[];
  countTypes: string[];
  countModes: string[];
  frequencies: string[];
  scopeTypes: string[];
  assignmentTypes: string[];
  countMethods: string[];
  reconciliationActions: string[];
  approvalDecisions: string[];
  varianceReasons: CcReason[];
};

export type CcPlanActions = {
  edit: boolean;
  delete: boolean;
  release: boolean;
  assign: boolean;
  recount: boolean;
  reconcile: boolean;
  reopen: boolean;
  submitApproval: boolean;
  approve: boolean;
  post: boolean;
  close: boolean;
};

export type CcWarehouse = { warehouse_id: string; warehouse_code: string; warehouse_name: string; city: string | null };
export type CcZone = { zone_id: string; zone_name: string; zone_type: string | null };
export type CcRack = { rack_id: string; rack_name: string; aisle_name: string | null };
export type CcBin = { bin_id: string; bin_code: string; status: string | null; rack_name: string; zone_name: string };
export type CcItem = {
  item_id: string;
  item_code: string;
  item_name: string;
  category: string | null;
  uom: string | null;
  barcode: string | null;
};

export type CcSettings = {
  warehouse_id: string | null;
  tolerance_percent: number;
  high_value_threshold: number;
  max_recount_rounds: number;
  default_count_mode: string;
};

export type CcPlanListRow = {
  cycle_count_id: string;
  count_number: string;
  count_type: string;
  count_status: CcPlanStatus;
  approval_status: string | null;
  plan_date: string;
  frequency: string | null;
  count_mode: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  total_bins: number | null;
  total_items: number | null;
  tolerance_percent: number;
  created_at: string;
  released_at: string | null;
  approved_at: string | null;
  posted_at: string | null;
  closed_at: string | null;
  created_by_name: string | null;
  line_count: number;
  counted_lines: number;
  variance_lines: number | null;
  breach_lines: number | null;
  net_variance_value: number | null;
  abs_variance_value: number | null;
  counters: number;
  open_tasks: number;
  is_counter: boolean;
  actions: CcPlanActions;
};

export type CcPlanListSummary = { total: number; byStatus: Record<CcPlanStatus, number> };

export type CcScopeType = "BIN" | "ITEM" | "CATEGORY" | "WAREHOUSE";

export type CcScopeRow = {
  scope_id: string;
  scope_type: CcScopeType;
  zone_id: string | null;
  zone_name: string | null;
  rack_id: string | null;
  rack_name: string | null;
  bin_id: string | null;
  bin_code: string | null;
  item_id: string | null;
  item_code: string | null;
  item_name: string | null;
  category: string | null;
};

export type CcPlanStats = {
  total_lines: number;
  pending_lines: number;
  counted_lines: number;
  recount_open_lines: number;
  unassigned_lines: number;
  found_lines: number;
  matched_lines: number | null;
  variance_lines: number | null;
  breach_lines: number | null;
  undecided_lines: number | null;
  gain_value: number | null;
  loss_value: number | null;
  net_value: number | null;
  counters: number;
  recount_tasks: number;
  open_tasks: number;
  submitted_tasks: number;
};

export type CcPlanDetail = {
  cycle_count_id: string;
  count_number: string;
  count_type: string;
  count_status: CcPlanStatus;
  approval_status: string | null;
  approval_remarks: string | null;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  plan_date: string;
  frequency: string | null;
  count_mode: string;
  include_blocked_stock: boolean;
  include_expired_stock: boolean;
  tolerance_percent: number;
  high_value_threshold: number;
  recount_enabled: boolean;
  max_recount_rounds: number;
  adjustment_allowed: boolean;
  total_bins: number | null;
  total_items: number | null;
  remarks: string | null;
  created_at: string;
  released_at: string | null;
  reconciled_at: string | null;
  approved_at: string | null;
  posted_at: string | null;
  closed_at: string | null;
  created_by_name: string | null;
  released_by_name: string | null;
  reconciled_by_name: string | null;
  approved_by_name: string | null;
  posted_by_name: string | null;
  closed_by_name: string | null;
  scope: CcScopeRow[];
  stats: CcPlanStats;
  can_see_system_qty: boolean;
  is_counter: boolean;
  actions: CcPlanActions;
};

export type CcPlanHistoryRow = {
  history_id: number;
  action: string;
  previous_status: string | null;
  new_status: string | null;
  remarks: string | null;
  action_by_name: string | null;
  action_at: string;
};

export type CcScopeInput = {
  scope_type: "BIN" | "ITEM" | "CATEGORY";
  zone_id?: string | null;
  rack_id?: string | null;
  bin_id?: string | null;
  item_id?: string | null;
  category?: string | null;
};

export type CcPlanInput = {
  count_type: string;
  warehouse_id: string;
  plan_date: string;
  frequency: string | null;
  count_mode: string;
  include_blocked_stock: boolean;
  include_expired_stock: boolean;
  tolerance_percent: number;
  high_value_threshold: number;
  recount_enabled: boolean;
  max_recount_rounds: number;
  remarks: string;
  scope: CcScopeInput[];
};
