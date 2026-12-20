import ComingSoonPage from "@/app/_components/dashboard/ComingSoonPage";

export const metadata = {
  title: { absolute: "Care Packages | Vitality" },
};

export default function PackagesPage() {
  return (
    <ComingSoonPage
      title="Preventive Care Packages"
      badge="Coming Soon"
      description="Curated checkup bundles and preventive care plans are launching soon. Creating an account, storing medical records, and connecting with verified doctors are currently free on Vitality."
      primaryHref="/doctors"
      primaryLabel="Browse Verified Doctors"
      secondaryHref="/home"
      secondaryLabel="Back to Home"
    />
  );
}
