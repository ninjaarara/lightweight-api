import type { Metadata } from "next";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { baseOptions } from "../../lib/docs-tree";
import { BrandLogo } from "../../components/brand-logo";
import { DeveloperDashboard } from "../../components/developer-dashboard";
import "../landing.css";

export const metadata: Metadata = {
  title: "Developer Dashboard",
  description: "Manage your personal Bearer API key, live request quotas, and account plan.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export default function DashboardPage() {
  return (
    <div className="fuma-landing min-h-screen">
      <HomeLayout
        {...baseOptions}
        nav={{ ...baseOptions.nav, title: <BrandLogo /> }}
      >
        <DeveloperDashboard />
      </HomeLayout>
    </div>
  );
}
