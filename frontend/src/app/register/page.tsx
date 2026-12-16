import type { Metadata } from "next";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { baseOptions } from "../../lib/docs-tree";
import { BrandLogo } from "../../components/brand-logo";
import AuthPanel from "../../components/auth-panel";
import "../landing.css";

export const metadata: Metadata = {
  title: "Create account · Lightweight API",
  description: "Create a free developer account — 60 requests/min, 1,000 requests/day.",
  icons: { icon: "/logo.png", shortcut: "/logo.png", apple: "/logo.png" },
};

export default function RegisterPage() {
  return (
    <div className="fuma-landing min-h-screen">
      <HomeLayout
        {...baseOptions}
        nav={{ ...baseOptions.nav, title: <BrandLogo /> }}
      >
        <div className="mx-auto flex w-full max-w-[560px] flex-1 items-center px-5 py-10 md:px-10">
          <AuthPanel mode="register" />
        </div>
      </HomeLayout>
    </div>
  );
}
