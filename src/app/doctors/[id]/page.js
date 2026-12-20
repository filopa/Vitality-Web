import { notFound, redirect } from "next/navigation";
import { getPublicProfileByIdOrUsername } from "@/lib/server/public-profiles";

export const instant = false;

export default async function DoctorDetailPage({ params }) {
  const { id } = await params;
  const doctor = await getPublicProfileByIdOrUsername(id);
  if (!doctor || doctor.type !== "doctor" || !doctor.verified) notFound();
  redirect(`/profile/${encodeURIComponent(doctor.uid)}`);
}
