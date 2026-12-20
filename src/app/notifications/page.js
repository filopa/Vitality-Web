import NotificationsView from "./NotificationsView";

export const metadata = {
  title: { absolute: "Notifications | Vitality" },
  robots: { index: false, follow: false },
};

export default function NotificationsPage() {
  return <NotificationsView />;
}
