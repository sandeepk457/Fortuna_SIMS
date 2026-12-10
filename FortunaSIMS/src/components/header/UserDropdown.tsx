"use client";

import Image from "next/image";
import Link from "next/link";
import React, { useState, useEffect } from "react";
import { LifeBuoy, LogOut, Settings, UserPen } from "lucide-react";
import { Dropdown } from "../ui/dropdown/Dropdown";
import { DropdownItem } from "../ui/dropdown/DropdownItem";
import { headerMenuIconCls, headerMenuLabelCls, headerPanelCls } from "./headerUi";

const userMenuItemCls =
  "group flex items-center gap-3 rounded-xl px-3 py-2 text-theme-sm font-medium text-gray-700 hover:bg-blue-light-50! hover:text-blue-light-700! " +
  "focus-visible:outline-none focus-visible:bg-blue-light-50! dark:text-gray-300 dark:hover:bg-white/[0.06]! dark:hover:text-white! dark:focus-visible:bg-white/[0.06]!";

export default function UserDropdown() {

  const [isOpen, setIsOpen] = useState(false);
  const [user, setUser] = useState<any>(null);

  useEffect(() => {

    const storedUser = localStorage.getItem("sims_user");

    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (error) {
        console.log("User parse error");
      }
    }

  }, []);

  function toggleDropdown(e: React.MouseEvent<HTMLButtonElement, MouseEvent>) {
    e.stopPropagation();
    setIsOpen((prev) => !prev);
  }

  function closeDropdown() {
    setIsOpen(false);
  }

  function handleLogout() {

    localStorage.removeItem("sims_user");
    localStorage.removeItem("sims_token");

    window.location.href = "/signin";

  }

  return (
    <div className="relative">

      <button
        onClick={toggleDropdown}
        aria-expanded={isOpen}
        className="group flex min-w-0 items-center gap-2 rounded-full border border-transparent py-px pl-px pr-2.5 text-gray-700 dark:text-gray-300 dropdown-toggle transition-[color,background-color,border-color,box-shadow,transform]! duration-200! hover:border-blue-light-200 hover:bg-blue-light-50 hover:shadow-[0_0_0_4px_rgba(0,95,153,0.08),0_10px_20px_-12px_rgba(0,95,153,0.55)]! aria-expanded:border-blue-light-200 aria-expanded:bg-blue-light-50 focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_#ffffff,0_0_0_4px_rgba(0,95,153,0.65)]! motion-reduce:transition-none! dark:hover:border-white/10 dark:hover:bg-white/[0.06] dark:hover:shadow-[0_0_0_4px_rgba(51,142,203,0.18)]! dark:aria-expanded:border-white/10 dark:aria-expanded:bg-white/[0.06] dark:focus-visible:shadow-[0_0_0_2px_var(--color-gray-900),0_0_0_4px_rgba(102,170,216,0.8)]!"
      >

        <span className="shrink-0 rounded-full bg-linear-to-br from-brand-500 to-blue-light-500 p-0.5 shadow-[0_4px_12px_-4px_rgba(200,16,46,0.55)] transition-shadow duration-200 group-hover:shadow-[0_6px_16px_-4px_rgba(0,95,153,0.65)]">
          <span className="block overflow-hidden rounded-full h-9 w-9 ring-2 ring-white dark:ring-gray-900">
            <Image
              width={44}
              height={44}
              src="/images/user/owner.jpg"
              alt="User"
              className="h-full w-full object-cover"
            />
          </span>
        </span>

        <span className="block min-w-0 max-w-[6.5rem] truncate font-semibold text-theme-sm sm:max-w-[10rem] lg:max-w-[7rem] xl:max-w-[10rem]">
          {user?.full_name}
        </span>

        <svg
          className={`shrink-0 stroke-gray-500 dark:stroke-gray-400 transition-transform duration-200 group-hover:text-blue-light-600 dark:group-hover:text-blue-light-300 ${
            isOpen ? "rotate-180" : ""
          }`}
          width="18"
          height="20"
          viewBox="0 0 18 20"
          fill="none"
        >
          <path
            d="M4.3125 8.65625L9 13.3437L13.6875 8.65625"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

      </button>

      <Dropdown
        isOpen={isOpen}
        onClose={closeDropdown}
        className={`absolute right-0 mt-[17px] flex w-[260px] max-w-[calc(100vw-2rem)] flex-col p-3 before:right-5 ${headerPanelCls}`}
      >

        {/* User Info */}
        <div className="min-w-0 rounded-xl border border-gray-100 bg-linear-to-r from-brand-25 to-blue-light-25 px-3 py-2.5 dark:border-white/5 dark:from-white/[0.05] dark:to-white/[0.02]">
          <span className="block truncate font-semibold text-gray-800 text-theme-sm dark:text-white/90">
            {user?.full_name}
          </span>

          <span className="mt-0.5 block truncate text-theme-xs text-gray-500 dark:text-gray-400">
            {user?.email}
          </span>
        </div>

        {/* Menu */}
        <ul className="flex flex-col gap-1 pt-4 pb-3 border-b border-gray-200 dark:border-gray-800">

          <li>
            <DropdownItem
              onItemClick={closeDropdown}
              tag="a"
              href="/profile"
              className={userMenuItemCls}
            >
              <span className={headerMenuIconCls}>
                <UserPen className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className={headerMenuLabelCls}>Edit profile</span>
            </DropdownItem>
          </li>

          <li>
            <DropdownItem
              onItemClick={closeDropdown}
              tag="a"
              href="/settings"
              className={userMenuItemCls}
            >
              <span className={headerMenuIconCls}>
                <Settings className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className={headerMenuLabelCls}>Account settings</span>
            </DropdownItem>
          </li>

          <li>
            <DropdownItem
              onItemClick={closeDropdown}
              tag="a"
              href="/support"
              className={userMenuItemCls}
            >
              <span className={headerMenuIconCls}>
                <LifeBuoy className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className={headerMenuLabelCls}>Support</span>
            </DropdownItem>
          </li>

        </ul>

        {/* Logout */}
        <button
          onClick={handleLogout}
          className="group flex items-center gap-3 px-3 py-2 mt-3 font-medium text-brand-600 rounded-xl text-theme-sm transition-[color,background-color,transform]! duration-200! hover:bg-brand-50 hover:text-brand-700 hover:shadow-none! focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_rgba(200,16,46,0.45)]! motion-reduce:transition-none! dark:text-brand-300 dark:hover:bg-brand-500/15 dark:hover:text-brand-200"
        >
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100 transition-colors duration-200 group-hover:bg-white group-hover:ring-brand-200 dark:bg-brand-500/15 dark:text-brand-300 dark:ring-brand-500/25 dark:group-hover:bg-brand-500/20">
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className={headerMenuLabelCls}>Sign out</span>
        </button>

      </Dropdown>

    </div>
  );
}