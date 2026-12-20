import ComingSoonPage from "@/app/_components/dashboard/ComingSoonPage";

export const metadata = {
  title: { absolute: "Prescriptions | Vitality" },
};

export default function PrescriptionsPage() {
  return (
    <ComingSoonPage
      title="Digital Prescriptions"
      badge="Coming Soon"
      description="Doctor-issued digital prescriptions and medication reminders are on our roadmap. You can store photos or PDFs of your current prescriptions privately inside Medical Records today."
      primaryHref="/records"
      primaryLabel="Open Medical Records"
      secondaryHref="/chat"
      secondaryLabel="Message Your Doctor"
    />
  );
}
