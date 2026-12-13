import type { Metadata } from "next";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { baseOptions } from "../../lib/docs-tree";
import { BrandLogo } from "../../components/brand-logo";
import { PricingView } from "../../components/pricing-view";
import "../landing.css";

export const metadata: Metadata = {
  title: "Pricing & Request Quotas",
  description:
    "Simple, predictable request limits for Lightweight API — Free, Pro, and Team plans with 1 personal API key per account.",
};

export default function PricingPage() {
  return (
    <div className="fuma-landing min-h-screen">
      <HomeLayout
        {...baseOptions}
        nav={{ ...baseOptions.nav, title: <BrandLogo /> }}
      >
        <PricingView />
      </HomeLayout>
    </div>
  );
}
