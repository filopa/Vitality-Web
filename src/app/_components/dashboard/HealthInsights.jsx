import { CARD, SectionHeading } from "./ui/primitives";

export default function HealthInsights({ insights = [] }) {
  return (
    <section aria-labelledby="insights-title" className="flex flex-col gap-4">
      <SectionHeading id="insights-title">Health Insights</SectionHeading>
      {insights.length ? (
        <ul className="flex flex-col gap-2">
          {insights.map((insight) => (
            <li key={insight.id} className={`${CARD} p-4`}>
              <h3 className="font-bold text-foreground">{insight.title}</h3>
              <p className="mt-1 text-sm text-muted">{insight.text}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`${CARD} p-5 text-sm text-muted`}>
          Personalized health insights are not available yet.
        </p>
      )}
    </section>
  );
}
