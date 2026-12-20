import AdminUsersView from "./AdminUsersView";

export const metadata = {
  title: "User Management | Vitality",
  robots: { index: false, follow: false },
};

export default function AdminUsersPage() {
  return <AdminUsersView />;
}
