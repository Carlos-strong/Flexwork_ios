import ClientDashboardPage from "@/components/dashboard/ClientDashboardPage";
import DashboardFooter from "@/components/dashboard/DashboardFooter";

export default function Page() {
  return <ClientDashboardPage initialNav="dashboard" footer={<DashboardFooter />} />;
}
