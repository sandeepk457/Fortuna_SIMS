"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import { ErrorBanner, NoAccess } from "@/components/cycle-count/PageState";
import { useCcBase, useCcQuery, type CcBase } from "@/components/cycle-count/useCcData";
import { btnOutline, pageCls } from "@/components/cycle-count/ui";
import { ccApi } from "@/lib/cycleCountApi";
import PlanForm, { formFromPlan, newForm } from "./PlanForm";
import PlanView from "./PlanView";

const Loading = () => (
  <div className="space-y-4 sm:space-y-6" aria-busy="true">
    <div className="h-24 animate-pulse rounded-2xl bg-linear-to-r from-gray-100 via-blue-light-25 to-gray-100 dark:from-white/5 dark:via-white/8 dark:to-white/5" />
    <div className="h-72 animate-pulse rounded-2xl bg-linear-to-r from-gray-100 via-blue-light-25 to-gray-100 dark:from-white/5 dark:via-white/8 dark:to-white/5" />
  </div>
);

function CreatePlan({ base }: { base: CcBase }) {
  const settings = useCcQuery(base.me.permissions.manage ? "cc-settings" : null, (signal) => ccApi.settings(signal).then((r) => r.data));
  if (!base.me.permissions.manage) {
    return <NoAccess message={`Creating count plans needs a manager role. You are signed in as ${base.me.role}.`} />;
  }
  if (settings.error) return <ErrorBanner message={settings.error} onRetry={settings.reload} />;
  if (!settings.data) return <Loading />;
  return <PlanForm base={base} planId={null} planNumber={null} planStatus="Draft" canDelete={false} initialForm={newForm(base, settings.data)} initialLines={[]} />;
}

function EditPlan({ base, planId }: { base: CcBase; planId: string }) {
  const plan = useCcQuery(`plan|${planId}`, (signal) => ccApi.plan(planId, signal).then((r) => r.data));
  if (plan.error) return <ErrorBanner message={plan.error} onRetry={plan.reload} />;
  if (!plan.data) return <Loading />;
  if (!plan.data.actions.edit) {
    return (
      <div className="space-y-4">
        <NoAccess message={`Plan ${plan.data.count_number} is ${plan.data.count_status} and can no longer be edited.`} />
        <Link href={`/NewCCPForm?mode=view&id=${planId}`} className={btnOutline}>
          <Eye size={16} /> View plan
        </Link>
      </div>
    );
  }
  const { form, lines } = formFromPlan(plan.data);
  return (
    <PlanForm
      key={planId}
      base={base}
      planId={planId}
      planNumber={plan.data.count_number}
      planStatus={plan.data.count_status}
      canDelete={plan.data.actions.delete}
      initialForm={form}
      initialLines={lines}
    />
  );
}

export default function NewCCPFormClient() {
  const searchParams = useSearchParams();
  const mode = searchParams.get("mode");
  const id = searchParams.get("id");
  const base = useCcBase();

  let content: ReactNode = <Loading />;
  if (mode === "view" && id) {
    content = <PlanView key={id} planId={id} notice={searchParams.get("notice")} canOpenTasks={Boolean(base.data && (base.data.me.permissions.count || base.data.me.permissions.manage))} />;
  } else if (base.error) {
    content = <ErrorBanner message={base.error} onRetry={base.reload} />;
  } else if (base.data) {
    content = mode === "edit" && id ? <EditPlan key={id} base={base.data} planId={id} /> : <CreatePlan base={base.data} />;
  }

  return (
    <div className={pageCls}>
      <PageBreadcrumb pageTitle="Cycle Count" />
      {content}
    </div>
  );
}
