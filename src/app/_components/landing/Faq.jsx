import { FAQ_ITEMS } from "@/lib/landing-data";
import { Container, Section, SECTION_Y } from "./ui/primitives";

export default function Faq() {
  return (
    <Section
      id="faq"
      labelledBy="faq-title"
      className={`bg-[#f4fbfd] dark:bg-slate-900 ${SECTION_Y}`}
    >
      <Container>
        <div className="mx-auto max-w-2xl text-center">
          <h2
            id="faq-title"
            className="text-2xl font-bold tracking-tight text-[#0b2a4a] dark:text-slate-100 sm:text-3xl"
          >
            Frequently Asked Questions
          </h2>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            Quick answers about privacy, doctor verification, and how Vitality
            works.
          </p>
        </div>

        <div className="mx-auto mt-8 flex max-w-3xl flex-col gap-3">
          {FAQ_ITEMS.map(({ question, answer }) => (
            <details
              key={question}
              className="group rounded-2xl border border-slate-200/80 bg-white px-5 py-4 transition open:border-[#0b9ab8]/40 dark:border-slate-800 dark:bg-slate-950"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-[#0b2a4a] dark:text-slate-100">
                <span>{question}</span>
                <span
                  aria-hidden="true"
                  className="shrink-0 text-lg font-normal text-[#0b9ab8] transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {answer}
              </p>
            </details>
          ))}
        </div>
      </Container>
    </Section>
  );
}
