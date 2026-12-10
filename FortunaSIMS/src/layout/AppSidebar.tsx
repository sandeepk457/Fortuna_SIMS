"use client";

import React, { useState, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, ChartColumn, ClipboardCheck, Database, FileText, Receipt, ShoppingCart, Sparkles, Truck, Undo2, Warehouse } from "lucide-react";
import { useSidebar } from "../context/SidebarContext";
import {
  BoxCubeIcon,
  CalenderIcon,
  ChevronDownIcon,
  GridIcon,
  HorizontaLDots,
  PieChartIcon,
  PlugInIcon,
  UserCircleIcon,
} from "../icons/index";
import SidebarWidget from "./SidebarWidget";

type NavItem = {
  name: string;
  icon?: React.ReactNode;
  path?: string;
  subItems?: NavItem[];
};

/** Fortuna Theme */
const FORTUNA_SECONDARY_BLUE = "#005F99";

/* ===========================
   NAVIGATION STRUCTURE (YOUR FULL DATA)
=========================== */
const navItems: NavItem[] = [
  {
    name: "Dashboard",
    icon: <GridIcon />,
    subItems: [{ name: "Ecommerce", path: "/" }],
  },
  {
    name: "SIMS Modules",
    icon: <BoxCubeIcon />,
    subItems: [
      {
        name: "Masters",
        icon: <Database size={18} />,
        subItems: [
          { name: "Item Master", path: "/ItemMaster" },
          { name: "Warehouse Master", path: "/WarehouseMaster" },
          { name: "UOM Master", path: "/UOMmaster" },
          { name: "Vendor Master", path: "/VendorMaster" },
          { name: "Customer Master", path: "/CustomerMaster" },
        ],
      },

      {
        name: "Procurement",
        icon: <ShoppingCart size={18} />,
        subItems: [
          { name: "Purchase Requisition", path: "/PurchaseRequisitionList" },
          { name: "Request For Quote", path: "/RFQ" },
          { name: "Purchase Order", path: "/PurchaseOrderList" },
          { name: "Goods Receipt (GRN)", path: "/GRNList" },
          { name: "Supplier Performance", path: "/SPAnalysis" },
        ],
      },

      {
        name: "Sales & Orders",
        icon: <Receipt size={18} />,
        subItems: [
          { name: "Sales Quotation", path: "/SalesQuotation" },
          { name: "Sales Order (SO)", path: "/salesorder-list" },
          { name: "Dispatch Planning", path: "/sales/dispatch" },
          { name: "Invoicing", path: "/sales/invoice" },
        ],
      },

      {
        name: "Inventory & (WMS)",
        icon: <Warehouse size={18} />,
        subItems: [
          { name: "ASN List", path: "/asn/list" },
          { name: "Goods Inward / Receive", path: "/GoodsInwardList" },
          { name: "Goods Outward / Issue", path: "/goods-outward" },
          {
            name: "Returns",
            icon: <Undo2 size={17} />,
            subItems: [
              { name: "Supplier Returns", path: "/SupplierReturns" },
              { name: "Customer Returns", path: "/CustomerReturns" },
            ],
          },
          {
  name: "Stock Transfer",
  icon: <ArrowLeftRight size={17} />,
  subItems: [
    {
      name: "Transfer List",
      path: "/StockTransferRequest",
    },
    // {
    //   name: "Create Transfer",
    //   path: "/StockTransferForm",
    // },
    {
      name: "Dispatch",
      path: "/Dispatch",
    },
    {
      name: "Receive",
      path: "/Receive",
    },
    {
      name: "Approvals",
      path: "/StockTransferApproval",
    },
  ],
},
          { name: "Warehouse Layout", path: "/WarehouseLayout" },
          { name: "Batch & Serial Tracking", path: "sims/inventory/batch-tracking" },
          {
            name: "Cycle Count & Audit",
            icon: <ClipboardCheck size={17} />,
            subItems: [
              { name: "CCP List", path: "/CycleCountList" },
              { name: "CCP Assignment", path: "/CCPAssignment" },
              { name: "Count Execution", path: "/countexecution" },
              { name: "Recount Queue", path: "/RecountQueue" },
              { name: "Reconciliation & Variance", path: "/Reconciliation&Variance" },
              { name: "CCP Approvals", path: "/CCPApprovals" },
              { name: "Stock Adjustment Posting", path: "/StockAdjustmentPosting" },
            ],
          },
          { name: "Smart Alerts", path: "/SmartAlerts" },
          { name: "Stock Dashboard", path: "/StockDashboard" },
        ],
      },

      {
        name: "Fleet & Logistics",
        icon: <Truck size={18} />,
        subItems: [
          { name: "Vehicle Master", path: "vehiclemaster" },
          { name: "Driver Master", path: "/drivermaster" },
          { name: "Dispatch Planning", path: "/dispatchplanning" },
          { name: "Live Tracking", path: "/LiveTracking" },
          { name: "Trip Sheet Management", path: "/Tripsheetmanagement" },
          { name: "Fuel & Maintenance Logs", path: "sims/logistics/maintenance" },
        ],
      },


      {
        name: "Fortuna SIMS AI",
        icon: <Sparkles size={18} />,
        subItems: [
          { name: "Fortuna IntelliAI", path: "/ai-forecasting/demand-forecast" },
          { name: "Demand Forecast", path: "/DemandForecast" },
          { name: "Auto Replenishment", path: "sims/ai/replenishment" },
          { name: "Trend Analytics", path: "sims/ai/trends" },
          { name: "Multi-Warehouse Balancing", path: "sims/ai/balancing" },
        ],
      },

      {
        name: "Analytics & BI",
        icon: <ChartColumn size={18} />,
        subItems: [
          { name: "Executive Dashboard", path: "sims/bi/executive-dashboard" },
          { name: "Procurement Dashboard", path: "sims/bi/procurement-dashboard" },
          { name: "Inventory Dashboard", path: "sims/bi/inventory-dashboard" },
          { name: "Sales Dashboard", path: "/sales-dashboard" },
          { name: "Logistics Dashboard", path: "sims/bi/logistics-dashboard" },
          { name: "KPI Monitoring", path: "sims/bi/kpi-monitoring" },
          { name: "AI Predictive Insights", path: "sims/bi/predictive-insights" },
          { name: "Custom Report Builder", path: "sims/bi/report-builder" },
          { name: "Data Visualization", path: "sims/bi/data-visualization" },
          { name: "Export & Integration", path: "sims/bi/export-integration" },
        ],
      },

      {
        name: "Reports",
        icon: <FileText size={18} />,
        subItems: [
          { name: "Stock Movement Reports", path: "/sims/reports/stock" },
          { name: "Procurement Reports", path: "sims/reports/procurement" },
          { name: "Inventory Reports", path: "sims/reports/inventory" },
          { name: "Sales Reports", path: "sims/reports/sales" },
          { name: "Logistics Reports", path: "sims/reports/logistics" },
          { name: "Executive MIS Dashboard", path: "sims/reports/mis" },
          { name: "Cycle Count Reports", path: "/sims/inventory/cycle-count/reports" },
        ],
      },
    ],
  },
  { icon: <CalenderIcon />, name: "Calendar", path: "/calendar" },
];

const othersItems: NavItem[] = [
  {
    name: "Administration",
    icon: <UserCircleIcon />,
    subItems: [
      { name: "User Management", path: "/usermanagement" },
      { name: "Role & Permissions", path: "sims/admin/roles" },
      { name: "Workflow Configuration", path: "sims/admin/workflows" },
      { name: "Master Configuration", path: "sims/admin/config" },
      { name: "Audit Logs", path: "sims/admin/audit-logs" },
    ],
  },
  { icon: <UserCircleIcon />, name: "User Profile", path: "/profile" },
  {
    icon: <PieChartIcon />,
    name: "Charts",
    subItems: [
      { name: "Line Chart", path: "/line-chart" },
      { name: "Bar Chart", path: "/bar-chart" },
    ],
  },
  {
    icon: <PlugInIcon />,
    name: "Authentication",
    subItems: [
      { name: "Sign In", path: "/signin" },
      { name: "Sign Up", path: "/signup" },
    ],
  },
];

/* ===========================
   SIDEBAR COMPONENT
=========================== */
const AppSidebar: React.FC = () => {
  const { isExpanded, isMobileOpen, isHovered, setIsHovered } = useSidebar();
  const pathname = usePathname();

  // ✅ Only user-click should open menus (no auto expand on refresh)
  const [openMenus, setOpenMenus] = useState<string[]>([]);

  const showText = isExpanded || isHovered || isMobileOpen;

  const isActive = useCallback((path?: string) => !!path && pathname === path, [pathname]);

  const toggleMenu = (key: string) => {
    setOpenMenus((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  // unique stable key
  const buildKey = (parentKey: string, index: number, name: string) => `${parentKey}::${index}::${name}`;

  const hasActive = (item: NavItem): boolean => isActive(item.path) || !!item.subItems?.some(hasActive);

  const renderItems = (items: NavItem[], parentKey = "root", level = 0) => {
    return (
      <ul className={level === 0 ? "space-y-1" : "space-y-0.5"}>
        {items.map((item, idx) => {
          const key = buildKey(parentKey, idx, item.name);
          const isOpen = openMenus.includes(key);

          const itemCls = ["fortuna-nav-item", "pl-2.5", level > 0 ? "fortuna-nav-child" : "", showText ? "" : "justify-center"];
          const icon = item.icon ? <span className={`fortuna-nav-icon ${showText ? "mr-3" : ""}`}>{item.icon}</span> : null;

          if (item.subItems) {
            return (
              <li key={key} className="min-w-0">
                <button
                  type="button"
                  onClick={() => toggleMenu(key)}
                  aria-expanded={isOpen}
                  aria-label={showText ? undefined : item.name}
                  className={[...itemCls, isOpen ? "fortuna-nav-open" : "", hasActive(item) ? "fortuna-nav-trail" : ""].join(" ")}
                >
                  {icon}

                  {showText ? (
                    <>
                      <span className={`fortuna-nav-label min-w-0 flex-1 text-left ${level > 0 ? "line-clamp-2 leading-tight" : "truncate"}`} title={item.name}>
                        {item.name}
                      </span>
                      <ChevronDownIcon className={`fortuna-nav-chevron ml-2 w-4 h-4 shrink-0 ${isOpen ? "rotate-180" : ""}`} />
                    </>
                  ) : null}
                </button>

                {showText ? (
                  <div className={`fortuna-nav-sub ${isOpen ? "fortuna-nav-sub-open" : ""} ${level > 0 ? "pl-3" : "pl-6"}`} inert={!isOpen}>
                    <div>
                      <div className="fortuna-nav-panel mt-1">
                        <div className="p-1">{renderItems(item.subItems, key, level + 1)}</div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          }

          if (!item.path) return null;

          const active = isActive(item.path);

          return (
            <li key={key} className="min-w-0">
              <Link
                href={item.path}
                aria-current={active ? "page" : undefined}
                aria-label={showText ? undefined : item.name}
                className={[...itemCls, active ? "fortuna-nav-active" : ""].join(" ")}
              >
                {icon || (level > 0 ? <span className="fortuna-nav-dot mr-3" /> : null)}
                {showText ? (
                  <span className={level > 0 ? "fortuna-nav-label line-clamp-2 min-w-0 leading-tight" : "fortuna-nav-label min-w-0 truncate"} title={item.name}>
                    {item.name}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <aside
      className={`fortuna-nav fixed top-0 left-0 flex h-dvh max-w-[85vw] flex-col z-50 border-r border-gray-200
        bg-white dark:bg-gray-900 transition-all duration-300
        ${isExpanded || isHovered || isMobileOpen ? "w-[290px]" : "w-[90px]"}
        ${isMobileOpen ? "translate-x-0" : "-translate-x-full"}
        lg:translate-x-0
      `}
      onMouseEnter={() => !isExpanded && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="shrink-0 p-6">
        <Link href="/">
          <Image src="/images/logo/logo.svg" alt="Logo" width={175} height={60} />
        </Link>
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <h2 className="fortuna-nav-heading mb-3">{showText ? "Menu" : <HorizontaLDots />}</h2>
        {renderItems(navItems, "menu", 0)}

        <h2 className="fortuna-nav-heading mt-6 mb-3">{showText ? "Others" : <HorizontaLDots />}</h2>
        {renderItems(othersItems, "others", 0)}

        {showText ? <SidebarWidget /> : null}
      </div>
    </aside>
  );
};

export default AppSidebar;