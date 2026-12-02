import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import { SyncUser } from "@/components/SyncUser";

export default function BoardLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SyncUser />
      <Nav />
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
    </>
  );
}
