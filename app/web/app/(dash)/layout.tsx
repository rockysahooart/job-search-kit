import { Nav } from "@/components/Nav";
import { contactOf, getMe } from "@/lib/me";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <Nav contact={contactOf(await getMe())} />
      <main className="content" id="main">
        {children}
      </main>
    </div>
  );
}
