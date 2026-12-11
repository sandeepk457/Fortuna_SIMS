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
export type CcAssignmentStatus = "Assigned" | "In Progress" | "Paused" | "Submitted" | "Cancelled";

export type CcAssignment = {
  assignment_id: string;
  task_number?: string | null;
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

export type CcTaskOptions = {
  statuses: string[];
  countMethods: string[];
  warehouses: Pick<CcWarehouse, "warehouse_id" | "warehouse_code" | "warehouse_name">[];
  assignees: { id: number; name: string; employee_id: string | null }[];
  can_view_all: boolean;
};

export type CcTaskState = {
  task_number: string | null;
  counter_remarks: string | null;
  assignment_status: CcAssignmentStatus;
  display_status: string;
  lines_total: number;
  lines_counted: number;
  progress_pct: number;
  is_owner: boolean;
  pending: number;
  can_edit: boolean;
  can_pause: boolean;
  can_submit: boolean;
  can_add_found: boolean;
};

export type CcTaskRow = Omit<CcTaskState, "counter_remarks"> & {
  assignment_id: string;
  cycle_count_id: string;
  count_number: string;
  count_type: string;
  plan_type: string;
  count_mode: string;
  plan_status: CcPlanStatus;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  scope_type: CcAssignmentType;
  scope_summary: string | null;
  recount_round: number;
  due_date: string | null;
  assigned_user_id: number;
  assignee_name: string;
  assignee_employee_id: string | null;
  targets: number;
};

export type CcTaskSummary = { total: number; byStatus: Record<string, number>; avgProgress: number };

export type CcTaskTarget = {
  bin_id: string | null;
  bin_code: string | null;
  zone_name: string | null;
  rack_name: string | null;
  item_id: string | null;
  item_code: string | null;
  item_name: string | null;
  uom: string | null;
};

export type CcTaskDetail = CcTaskState & {
  assignment_id: string;
  remarks: string | null;
  recount_round: number;
  assignment_type: CcAssignmentType;
  due_date: string | null;
  count_number: string;
  count_mode: string;
  count_status: CcPlanStatus;
  plan_type: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  assignee_name: string;
  assignee_employee_id: string | null;
  assigned_by_name: string | null;
  scope_summary: string | null;
  target_count: number;
  targets: CcTaskTarget[];
};

export type CcTaskLine = {
  cycle_count_dtl_id: string;
  bin_code: string;
  zone_name: string | null;
  rack_name: string | null;
  item_code: string;
  item_name: string;
  barcode: string | null;
  uom: string | null;
  batch_number: string | null;
  is_found_item: boolean;
  count_status: string;
  count_method: string | null;
  counted_qty: number | null;
  system_qty: number | null;
  variance_qty: number | null;
};

export type CcCountEntry = { line_id: string; counted_qty: number; count_method: string };

export type CcFoundItemInput = { bin_code: string; item_code: string; counted_qty: number; count_method: string; batch_number?: string; remarks?: string };

type CcRecountPlanRules = {
  count_number: string;
  count_type: string;
  plan_type: string;
  count_mode: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  tolerance_percent: number;
  high_value_threshold: number;
  max_recount_rounds: number;
};

export type CcRecountRow = CcRecountPlanRules & {
  row_type: "plan" | "task";
  row_id: string;
  cycle_count_id: string;
  plan_status: CcPlanStatus;
  scope_type: CcAssignmentType;
  scope_summary: string | null;
  line_count: number;
  sku_count: number;
  variance_qty: number | null;
  abs_variance: number | null;
  variance_value: number | null;
  abs_variance_value: number | null;
  severity: string;
  queue_status: string;
  first_counters: string[];
  last_activity: string | null;
  show_system_qty: boolean;
  next_round: number | null;
  mixed_rounds: boolean;
  assignment_id: string | null;
  task_number: string | null;
  recount_round: number | null;
  assignment_status: string | null;
  assigned_user_id: number | null;
  assignee_name: string | null;
  assignee_employee_id: string | null;
  due_date: string | null;
  remarks: string | null;
  counter_remarks: string | null;
};

export type CcRecountSummary = { total: number; byStatus: Record<string, number>; highOrCritical: number; avgAbsVariance: number };

export type CcRecountOptions = { statuses: string[]; severities: string[]; warehouses: CcWarehouseRef[] };

type CcWarehouseRef = { warehouse_id: string; warehouse_code: string; warehouse_name: string };

type CcRecountLineBase = {
  cycle_count_dtl_id: string;
  bin_code: string;
  zone_name: string | null;
  item_code: string;
  item_name: string;
  uom: string | null;
  batch_number: string | null;
  system_qty: number | null;
  variance_qty: number | null;
  variance_percent: number | null;
  variance_value: number | null;
  count_status: string;
  severity: string;
};

export type CcRecountPlanLine = CcRecountLineBase & {
  counted_qty: number | null;
  recount_required: boolean;
  recount_round: number;
  counted_by_name: string | null;
  counted_at: string | null;
  due: boolean;
  selectable: boolean;
  next_round: number;
};

export type CcRecountCounter = { id: number; employee_id: string | null; name: string; role: string; is_first_counter: boolean };

export type CcRecountPlan = {
  plan: CcRecountPlanRules & {
    cycle_count_id: string;
    count_status: CcPlanStatus;
    plan_date: string;
    recount_enabled: boolean;
    min_due_date: string;
    scope_type: CcAssignmentType;
    can_recount: boolean;
    show_system_qty: boolean;
    due_lines: number;
  };
  lines: CcRecountPlanLine[];
  counters: CcRecountCounter[];
};

export type CcRecountTask = {
  task: CcRecountPlanRules & {
    assignment_id: string;
    task_number: string;
    cycle_count_id: string;
    recount_round: number;
    assignment_type: CcAssignmentType;
    assignment_status: string;
    queue_status: string;
    due_date: string | null;
    remarks: string | null;
    counter_remarks: string | null;
    assignee_name: string;
    assignee_employee_id: string | null;
    assigned_at: string | null;
    started_at: string | null;
    completed_at: string | null;
    count_status: CcPlanStatus;
    show_system_qty: boolean;
  };
  lines: (CcRecountLineBase & { previous_qty: number | null; recount_qty: number | null; recount_by_name: string | null; recount_at: string | null; first_counter_name: string | null })[];
};

export type CcRecountInput = { line_ids: string[]; assigned_user_id: number; due_date?: string; remarks?: string };

export type CcReconAction = "Accept" | "Adjust" | "Reject";

export type CcDecisionBlock = "no_permission" | "plan_status" | "hidden" | "not_counted" | "open_task" | "recount_due";

export type CcReconLine = {
  cycle_count_dtl_id: string;
  cycle_count_id: string;
  count_number: string;
  count_type: string;
  plan_type: string;
  count_mode: string;
  plan_status: CcPlanStatus;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  tolerance_percent: number;
  high_value_threshold: number;
  recount_enabled: boolean;
  max_recount_rounds: number;
  bin_code: string;
  zone_name: string | null;
  item_code: string;
  item_name: string;
  category: string | null;
  uom: string | null;
  batch_number: string | null;
  system_qty: number | null;
  counted_qty: number | null;
  variance_qty: number | null;
  variance_percent: number | null;
  variance_value: number | null;
  unit_cost: number | null;
  count_status: string;
  recount_round: number;
  is_found_item: boolean;
  counted_by_name: string | null;
  counted_at: string | null;
  last_activity: string | null;
  reconciliation_action: CcReconAction | null;
  recon_status: string;
  final_qty: number | null;
  variance_reason: string | null;
  variance_reason_name: string | null;
  reconciliation_remarks: string | null;
  reconciled_by_name: string | null;
  reconciled_at: string | null;
  tolerance_breach: boolean | null;
  high_value: boolean | null;
  found_stock: boolean | null;
  severity: string | null;
  reason_required: boolean | null;
  recount_due: boolean | null;
  in_open_task: boolean;
  recount_status: string;
  recount_task_number: string | null;
  recount_task_status: string | null;
  recount_assignee_name: string | null;
  recount_due_date: string | null;
  previous_qty: number | null;
  recount_qty: number | null;
  show_system_qty: boolean;
  can_decide: boolean;
  decision_block: CcDecisionBlock | null;
};

export type CcReconSummary = {
  total: number;
  variance_lines: number;
  breach_lines: number;
  high_value_lines: number;
  found_stock_lines: number;
  undecided_lines: number;
  recount_due_lines: number;
  hidden_lines: number;
  net_variance_qty: number;
  net_variance_value: number;
  abs_variance_value: number;
  byReconStatus: Record<string, number>;
  byRecountStatus: Record<string, number>;
};

export type CcReconOptions = {
  warehouses: CcWarehouseRef[];
  plans: { cycle_count_id: string; count_number: string; count_type: string; plan_type: string; count_status: CcPlanStatus; warehouse_id: string }[];
  plan_statuses: CcPlanStatus[];
  recon_statuses: string[];
  recount_statuses: string[];
  reason_codes: { reason_code: string; reason_name: string }[];
};

export type CcReconPlan = {
  cycle_count_id: string;
  count_number: string;
  count_type: string;
  plan_type: string;
  count_mode: string;
  count_status: CcPlanStatus;
  approval_status: string | null;
  plan_date: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  tolerance_percent: number;
  high_value_threshold: number;
  recount_enabled: boolean;
  max_recount_rounds: number;
  adjustment_allowed: boolean;
  reconciled_at: string | null;
  reconciled_by_name: string | null;
  submitted_at: string | null;
  approval_remarks: string | null;
  line_count: number;
  counted_lines: number;
  uncounted_lines: number;
  variance_lines: number | null;
  undecided_lines: number | null;
  recount_due_lines: number | null;
  net_variance_qty: number | null;
  net_variance_value: number | null;
  open_tasks: number;
  by_recon_status: Record<string, number>;
  ready_to_reconcile: boolean;
  show_system_qty: boolean;
  can_decide: boolean;
  decision_block: CcDecisionBlock | null;
  actions: CcPlanActions;
};

export type CcReconDecision = { line_id: string; action: CcReconAction; final_qty?: number; variance_reason?: string; remarks?: string };

export type CcApprovalBlock = "plan_status" | "no_permission" | "counter";

export type CcApprovalPlan = {
  cycle_count_id: string;
  count_number: string;
  count_type: string;
  plan_type: string;
  count_mode: string;
  count_status: CcPlanStatus;
  approval_status: string | null;
  plan_date: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  tolerance_percent: number;
  high_value_threshold: number;
  recount_enabled: boolean;
  max_recount_rounds: number;
  adjustment_allowed: boolean;
  approval_remarks: string | null;
  reconciled_at: string | null;
  reconciled_by_name: string | null;
  submitted_at: string | null;
  submitted_by_name: string | null;
  approved_at: string | null;
  approved_by_name: string | null;
  posted_at: string | null;
  created_at: string;
  last_decision: string | null;
  last_decision_by_name: string | null;
  last_decision_at: string | null;
  last_decision_remarks: string | null;
  scope_kind: string;
  scope_count: number;
  scope_summary: string | null;
  line_count: number;
  sku_count: number;
  counted_lines: number;
  variance_lines: number | null;
  pending_recon_lines: number;
  recount_required_lines: number;
  recount_pending_lines: number | null;
  high_impact_lines: number | null;
  threshold_lines: number | null;
  net_variance_qty: number | null;
  net_variance_value: number | null;
  abs_variance_value: number | null;
  adjustment_lines: number | null;
  net_adjustment_qty: number | null;
  net_adjustment_value: number | null;
  is_counter: boolean;
  show_system_qty: boolean;
  can_decide: boolean;
  decision_block: CcApprovalBlock | null;
  decision_reason: string | null;
};

export type CcApprovalSummary = { total: number; eligible_now: number; high_impact: number; byStatus: Record<string, number> };

export type CcApprovalDecision = "Approve" | "Hold" | "Reject";

export type CcApprovalOptions = {
  warehouses: CcWarehouseRef[];
  approval_statuses: string[];
  risks: string[];
  decisions: { decision: CcApprovalDecision; remarks_required: boolean }[];
  approver_roles: string[];
  can_approve: boolean;
};

export type CcApprovalHistory = {
  history_id: string;
  action: string;
  previous_status: string | null;
  new_status: string | null;
  remarks: string | null;
  action_by_name: string | null;
  action_at: string;
};

export type CcApprovalDetail = { plan: CcApprovalPlan; lines: CcReconLine[]; lines_total: number; history: CcApprovalHistory[] };

export type CcPostStatus = "Ready" | "Posted" | "Failed" | "Skipped" | "Reversed";

export type CcPostLine = {
  line_id: string;
  plan_id: string;
  plan_no: string;
  count_type: string;
  plan_type: string;
  plan_status: CcPlanStatus;
  approval_status: string | null;
  plan_posted_at: string | null;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  warehouse_active: boolean;
  zone_name: string | null;
  bin_code: string;
  scope_ref: string;
  item_code: string;
  item_name: string;
  category: string | null;
  uom: string | null;
  batch_number: string | null;
  system_qty: number;
  counted_qty: number | null;
  final_qty: number | null;
  variance_qty: number | null;
  variance_value: number | null;
  unit_cost: number;
  reconciliation_action: string | null;
  variance_reason: string | null;
  adjustment_type: "IN" | "OUT" | null;
  adjustment_delta: number;
  adjustment_qty: number;
  line_value: number;
  current_qty: number | null;
  stock_changed: boolean;
  posted_at: string | null;
  posted_by_name: string | null;
  post_batch_id: string | null;
  post_batch_no: string | null;
  reversal_batch_id: string | null;
  reversal_batch_no: string | null;
  post_status: CcPostStatus;
  failed_reason: string | null;
  plan_can_post: boolean;
  reference: string;
};

export type CcPostSummary = {
  total: number;
  byStatus: Record<CcPostStatus, number>;
  net_qty_to_post: number;
  net_value_to_post: number;
  plans_ready: number;
};

export type CcPostPlanOption = {
  plan_id: string;
  plan_no: string;
  count_type: string;
  plan_type: string;
  plan_status: CcPlanStatus;
  approval_status: string | null;
  plan_posted_at: string | null;
  warehouse_id: string;
  can_post: boolean;
  ready_lines: number;
  failed_lines: number;
};

export type CcPostOptions = {
  warehouses: (CcWarehouseRef & { is_active: boolean })[];
  plans: CcPostPlanOption[];
  post_statuses: CcPostStatus[];
  can_post: boolean;
  can_reverse: boolean;
};

export type CcPostBatch = {
  batch_id: string;
  batch_no: string;
  batch_type: "POST" | "REVERSAL";
  plan_id: string;
  plan_no: string;
  plan_status: CcPlanStatus;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  line_count: number;
  qty_in: number;
  qty_out: number;
  net_qty: number;
  net_value: number;
  remarks: string | null;
  posted_by: number | null;
  posted_by_name: string | null;
  posted_at: string;
  reverses_batch_id: string | null;
  reverses_batch_no: string | null;
  reversed_by_batch_id: string | null;
  reversed_by_batch_no: string | null;
  reversed_at: string | null;
  can_reverse: boolean;
  reverse_block: string | null;
  reverse_reason: string | null;
};

export type CcPostBatchLine = {
  inventory_transaction_id: string;
  line_id: string | null;
  zone_name: string | null;
  bin_code: string;
  scope_ref: string;
  item_code: string;
  item_name: string;
  uom: string | null;
  batch_number: string | null;
  adjustment_type: "IN" | "OUT";
  adjustment_qty: number;
  before_qty: number;
  after_qty: number;
  unit_cost: number;
  line_value: number;
  reference: string;
  remarks: string | null;
  transaction_date: string;
};

export type CcPostBatchDetail = { batch: CcPostBatch; lines: CcPostBatchLine[] };

export type CcPostResult = {
  batch_id: string | null;
  batch_no: string | null;
  adjustments: number;
  line_count: number;
  qty_in: number;
  qty_out: number;
  net_value: number;
};
