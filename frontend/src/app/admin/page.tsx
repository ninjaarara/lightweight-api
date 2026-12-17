import type { Metadata } from "next";
import { AdminWorkspace } from "../../components/admin-workspace";
import "../landing.css";

export const metadata: Metadata = {
  title: "Admin Control Plane",
  description: "Lightweight API administration, telemetry, user quotas, and service kill-switches.",
};

export default function AdminPage() {
  return (
    <div className="fuma-landing min-h-screen">
      <AdminWorkspace />
    </div>
  );
}
