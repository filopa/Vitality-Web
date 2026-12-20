import { CARD, SectionHeading } from "./ui/primitives";

export default function RecentConsultations({ consultations = [] }) {
  return (
    <section
      aria-labelledby="consultations-title"
      className="flex flex-col gap-4"
    >
      <SectionHeading id="consultations-title">
        Recent Consultations
      </SectionHeading>
      {consultations.length ? (
        <ul className="flex flex-col gap-3">
          {consultations.map((consultation) => (
            <li key={consultation.id} className={`${CARD} p-4`}>
              <h3 className="font-bold text-foreground">
                {consultation.title}
              </h3>
              <p className="mt-1 text-sm text-muted">{consultation.date}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`${CARD} p-5 text-sm text-muted`}>
          No consultations have been recorded.
        </p>
      )}
    </section>
  );
}
