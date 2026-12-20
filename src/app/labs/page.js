import ComingSoonPage from "@/app/_components/dashboard/ComingSoonPage";

export const metadata = {
  title: { absolute: "Lab Tests | Vitality" },
};

export default function LabsPage() {
  return (
    <ComingSoonPage
      title="Lab Partnerships & Home Sampling"
      badge="Coming Soon"
      description="Direct lab test ordering and home sample collection are currently being integrated with partner laboratories. Today, you can securely upload your lab PDFs and share them with your verified doctor."
      primaryHref="/records"
      primaryLabel="Upload Lab Results"
      secondaryHref="/doctors"
      secondaryLabel="Find a Doctor"
    />
  );
}
