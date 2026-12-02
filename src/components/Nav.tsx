"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { useMe } from "@/lib/queries";

const LINKS = [
  { href: "/board", label: "Browse" },
  { href: "/board/listings", label: "My listings" },
  { href: "/board/requests", label: "My requests" },
  { href: "/board/incoming", label: "Incoming" },
] as const;

/**
 * The signed-in navigation.
 *
 * The admin link appears only for admins, which is a convenience rather than a
 * control: every admin query checks the role itself, so typing /admin into the
 * address bar as an ordinary user gets an empty page and a refusal from the
 * backend.
 */
export function Nav() {
  const pathname = usePathname();
  const me = useMe();

  return (
    <header className="border-b border-border bg-surface">
      <nav className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/" className="mr-2 text-sm font-semibold text-accent">
          LendLoop
        </Link>

        {LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            aria-current={pathname === link.href ? "page" : undefined}
            className={`text-sm ${
              pathname === link.href
                ? "font-medium text-text"
                : "text-muted hover:text-text"
            }`}
          >
            {link.label}
          </Link>
        ))}

        {me?.role === "admin" && (
          <Link
            href="/admin"
            aria-current={pathname === "/admin" ? "page" : undefined}
            className={`text-sm ${
              pathname === "/admin"
                ? "font-medium text-text"
                : "text-muted hover:text-text"
            }`}
          >
            Admin
          </Link>
        )}

        <div className="ml-auto flex items-center gap-3">
          {me !== undefined && me !== null && me.trustedLender && (
            <span className="text-xs text-accent">Trusted lender</span>
          )}
          <UserButton />
        </div>
      </nav>
    </header>
  );
}
