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

export type CcSettingsInput = {
  tolerance_percent: number;
  high_value_threshold: number;
  max_recount_rounds: number;
  default_count_mode: string;
  default_frequency: string | null;
  default_include_blocked: boolean;
  default_include_expired: boolean;
  default_freeze_movements: boolean;
};

export type CcSettings = CcSettingsInput & {
  warehouse_id: string | null;
  source: "Global" | "Warehouse";
  updated_at: string | null;
  updated_by_name: string | null;
};

export type CcWarehouseSettings = {
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  override: CcSettings | null;
};

export type CcSettingsHistoryRow = {
  history_id: string;
  area: string;
  warehouse_id: string | null;
  warehouse_code: string | null;
  warehouse_name: string | null;
  ref_key: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  changed_by_name: string | null;
  changed_at: string;
};

export type CcPermissionGrant = { role: string; permission: string };

export type CcPermissionMatrix = {
  roles: string[];
  permissions: { key: string; label: string }[];
  grants: CcPermissionGrant[];
  locked: CcPermissionGrant[];
};

export type CcReasonCode = {
  reason_code: string;
  reason_name: string;
  sort_order: number;
  is_active: boolean;
  updated_at: string | null;
  updated_by_name: string | null;
};

type CcAssignStatus = "Not Assigned" | "Partially Assigned" | "Fully Assigned";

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
  freeze_movements: boolean;
  scope_kind: CcScopeKind;
  scope_labels: string[];
  scope_count: number;
  sku_count: number | null;
  accuracy_percent: number | null;
  unassigned_lines: number;
  unassigned_targets: number;
  assignment_type: CcAssignmentType;
  assign_status: CcAssignStatus;
  assigned_user_names: string[];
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
  variance_qty: number | null;
  variance_value: number | null;
  abs_variance_value: number | null;
  counters: number;
  open_tasks: number;
  is_counter: boolean;
  actions: CcPlanActions;
};

export type CcPlanListSummary = {
  total: number;
  byStatus: Record<CcPlanStatus, number>;
  avg_accuracy_percent: number | null;
  total_variance_qty: number;
  total_variance_value: number;
};

export type CcScopeType = "BIN" | "ITEM" | "CATEGORY" | "WAREHOUSE";
type CcScopeKind = CcScopeType | "MIXED";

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
  freeze_movements: boolean;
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
  locked_bins: number;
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
  freeze_movements: boolean;
  tolerance_percent: number;
  high_value_threshold: number;
  recount_enabled: boolean;
  max_recount_rounds: number;
  remarks: string;
  scope: CcScopeInput[];
};

export type CcCounter = {
  id: number;
  employee_id: string | null;
  name: string;
  role: string;
  department: string | null;
  phone: string | null;
};

type CcAssignmentType = "BIN" | "ITEM";
export type CcAssignmentStatus = "Assigned" | "In Progress" | "Submitted" | "Cancelled";

export type CcAssignment = {
  assignment_id: string;
  assigned_user_id: number;
  assigned_to_name: string;
  employee_id: string | null;
  role: string;
  phone: string | null;
  assignment_type: CcAssignmentType;
  recount_round: number;
  assignment_status: CcAssignmentStatus;
  due_date: string | null;
  target_count_qty: number | null;
  assigned_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  remarks: string | null;
  assigned_by_name: string | null;
  targets: number;
  target_labels: string[];
  lines_total: number;
  lines_counted: number;
  allow_reassign: boolean;
  can_cancel: boolean;
  can_reassign: boolean;
};

export type CcSplitInput = {
  assigned_user_ids: number[];
  due_date?: string;
  remarks?: string;
  max_per_user: number;
  allow_reassign: boolean;
};

export type CcAssignableBin = {
  bin_id: string;
  bin_code: string;
  bin_status: string | null;
  zone_id: string;
  zone_name: string;
  rack_id: string;
  rack_name: string;
  line_count: number;
  assignment_id: string | null;
  assigned_to_name: string | null;
};

export type CcAssignableItem = {
  item_id: string;
  item_code: string;
  item_name: string;
  category: string | null;
  uom: string | null;
  line_count: number;
  assignment_id: string | null;
  assigned_to_name: string | null;
};

export type CcAssignInput = {
  assignment_type: CcAssignmentType;
  assigned_user_id: number;
  bin_ids?: string[];
  item_ids?: string[];
  zone_id?: string;
  rack_id?: string;
  due_date?: string;
  remarks?: string;
  allow_reassign: boolean;
};

export type CcSplitResult = {
  assignment_type: CcAssignmentType;
  assignments: { assignment_id: string; assigned_user_id: number; counter_name: string; targets: number; lines: number }[];
  assigned_targets: number;
  left_unassigned: number;
};
