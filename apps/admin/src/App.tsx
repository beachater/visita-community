import { useEffect, useState, type ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { Menu } from "lucide-react";
import { Button } from "@visita/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@visita/ui/sheet";
import { Toaster } from "@visita/ui/sonner";
import { AuthProvider, useAuth } from "@/auth/AuthProvider";
import { SignIn } from "@/auth/SignIn";
import { homeFor } from "@/routes/home";
import { Sidebar } from "@/shell/Sidebar";
import { CafeTabBar } from "@/shell/CafeTabBar";
import { venueIdFrom, workspaceFor } from "@/routes/nav";
import { cn } from "@visita/ui/utils";
import { ClaimPage } from "@/pages/claim/ClaimPage";
import { StatusPage } from "@/pages/pending/StatusPage";
import { ApprovalsPage } from "@/pages/admin/approvals/ApprovalsPage";
import { AmenityCatalog } from "@/pages/admin/AmenityCatalog";
import { AmenityQueue } from "@/pages/admin/AmenityQueue";
import { AmenityReports } from "@/pages/admin/AmenityReports";
import { DemandQueue } from "@/pages/admin/DemandQueue";
import { BillingList } from "@/pages/admin/billing/BillingList";
import { VenueBilling } from "@/pages/admin/billing/VenueBilling";
import { Moderation } from "@/pages/admin/Moderation";
import { Settings } from "@/pages/admin/Settings";
import { Blog } from "@/pages/admin/Blog";
import { Points } from "@/pages/admin/Points";
import { Vouchers } from "@/pages/admin/Vouchers";
import { Rewards } from "@/pages/venue/Rewards";
import { VenueForm } from "@/pages/admin/VenueForm";
import { ScanWorkspace } from "@/pages/admin/ScanWorkspace";
import { ScanSetupPage } from "@/pages/admin/ScanSetupPage";
import { Venues } from "@/pages/admin/Venues";
import { Analytics } from "@/pages/venue/Analytics";
import { MonthlySummary } from "@/pages/venue/MonthlySummary";
import { Billing } from "@/pages/venue/Billing";
import { EventsEditor } from "@/pages/venue/EventsEditor";
import { ListingEditor } from "@/pages/venue/ListingEditor";
import { Reviews } from "@/pages/venue/Reviews";
import { VenueDashboard } from "@/pages/venue/VenueDashboard";
import { VenueLayout } from "@/pages/venue/VenueLayout";
import { VenuesPage } from "@/pages/venue/VenuesPage";

// Owner and admin app (PRD 4.4, 4.5). Access is enforced by Supabase RLS, not
// by these routes (PRD 5.3); the guards only send people to the right place.

function Centered({ children }: { children: ReactNode }) {
  return <div className="grid min-h-dvh place-items-center p-6 text-center">{children}</div>;
}

// A sidebar on wide screens; on phones a slim top bar opens the same sidebar
// in a sheet, which closes once a page is picked.
function Shell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const { access } = useAuth();
  const adminSpace = workspaceFor(access?.isAdmin ?? false, pathname) === "admin";
  const venueId = venueIdFrom(pathname);
  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] print:block">
      <aside className="sticky top-0 hidden h-dvh p-3 pr-0 lg:block print:hidden">
        <Sidebar />
      </aside>

      <header className="sticky top-0 z-40 px-3 lg:hidden print:hidden" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 0.75rem)" }}>
        <div className="glass flex h-14 items-center gap-2 rounded-full pr-5 pl-2">
          <Button variant="ghost" size="icon" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen}>
            <Menu aria-hidden="true" />
          </Button>
          <Link to="/" className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap" aria-label={adminSpace ? "Visita admin console" : "Visita for cafes home"}>
            <img src="/brand/visita-logo.svg" alt="Visita" className="h-5.5 w-auto" />
            <span className="text-xs font-semibold text-muted-foreground">{adminSpace ? "Admin console" : "for cafes"}</span>
          </Link>
        </div>
      </header>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className={cn("w-[min(18rem,85vw)] gap-0 rounded-r-[var(--radius-card)] border-0 p-0", adminSpace ? "bg-scan" : "bg-card")} style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Pages in your workspace</SheetDescription>
          <Sidebar onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>

      <main className={cn("mx-auto w-full min-w-0 max-w-[112rem] px-4 py-6 sm:px-6 lg:px-8 lg:py-8", venueId ? "pb-32 lg:pb-16" : "pb-16", "print:max-w-none print:p-0")}>
        <Outlet />
      </main>

      {venueId && <CafeTabBar venueId={venueId} />}
    </div>
  );
}

function RequireSignIn({ bare = false }: { bare?: boolean }) {
  const { session, loading, accessError, refreshAccess } = useAuth();
  const location = useLocation();
  if (loading) return <Centered><p className="text-muted-foreground">Loading…</p></Centered>;
  if (!session) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  if (accessError)
    return (
      <Centered>
        <div className="grid justify-items-center gap-3">
          <p role="alert">{accessError}</p>
          <Button variant="outline" onClick={() => void refreshAccess()}>
            Try again
          </Button>
        </div>
      </Centered>
    );
  // bare: full-screen tools (the walkthrough setup) without the admin frame.
  return bare ? <Outlet /> : <Shell />;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { access } = useAuth();
  return access?.isAdmin ? children : <Navigate to="/" replace />;
}

function Home() {
  const { access } = useAuth();
  // Never guess: without access loaded, an owner would be sent to the claim form.
  if (!access) return <Centered><p className="text-muted-foreground">Loading…</p></Centered>;
  return <Navigate to={homeFor(access)} replace />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/sign-in" element={<SignIn />} />
          <Route element={<RequireSignIn bare />}>
            <Route path="admin/venues/:venueId/scan/:scanId/setup" element={<RequireAdmin><ScanSetupPage /></RequireAdmin>} />
          </Route>
          <Route element={<RequireSignIn />}>
            <Route index element={<Home />} />
            <Route path="claim" element={<ClaimPage />} />
            <Route path="status" element={<StatusPage />} />
            <Route path="venues" element={<VenuesPage />} />
            <Route path="venue/:venueId" element={<VenueLayout />}>
              <Route index element={<VenueDashboard />} />
              <Route path="listing" element={<ListingEditor />} />
              <Route path="events" element={<EventsEditor />} />
              <Route path="reviews" element={<Reviews />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="summary" element={<MonthlySummary />} />
              <Route path="billing" element={<Billing />} />
              <Route path="rewards" element={<Rewards />} />
            </Route>
            <Route path="admin/approvals" element={<RequireAdmin><ApprovalsPage /></RequireAdmin>} />
            <Route path="admin/venues" element={<RequireAdmin><Venues /></RequireAdmin>} />
            <Route path="admin/venues/new" element={<RequireAdmin><VenueForm /></RequireAdmin>} />
            <Route path="admin/venues/:venueId" element={<RequireAdmin><VenueForm /></RequireAdmin>} />
            <Route path="admin/venues/:venueId/scan" element={<RequireAdmin><ScanWorkspace /></RequireAdmin>} />
            <Route path="admin/demand" element={<RequireAdmin><DemandQueue /></RequireAdmin>} />
            <Route path="admin/billing" element={<RequireAdmin><BillingList /></RequireAdmin>} />
            <Route path="admin/billing/:venueId" element={<RequireAdmin><VenueBilling /></RequireAdmin>} />
            <Route path="admin/amenities" element={<RequireAdmin><AmenityQueue /></RequireAdmin>} />
            <Route path="admin/amenity-reports" element={<RequireAdmin><AmenityReports /></RequireAdmin>} />
            <Route path="admin/amenity-catalog" element={<RequireAdmin><AmenityCatalog /></RequireAdmin>} />
            <Route path="admin/reviews" element={<RequireAdmin><Moderation /></RequireAdmin>} />
            <Route path="admin/settings" element={<RequireAdmin><Settings /></RequireAdmin>} />
            <Route path="admin/blog" element={<RequireAdmin><Blog /></RequireAdmin>} />
            <Route path="admin/points" element={<RequireAdmin><Points /></RequireAdmin>} />
            <Route path="admin/vouchers" element={<RequireAdmin><Vouchers /></RequireAdmin>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <Toaster position="top-center" />
    </AuthProvider>
  );
}
