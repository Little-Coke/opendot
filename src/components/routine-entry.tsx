import Link from "next/link";
import { ROUTINE_INTRO, ROUTINE_LINKS } from "@/lib/routine";

export function RoutineEntry() {
  return (
    <section className="creation-form" aria-labelledby="routine-entry">
      <h2 id="routine-entry" className="text-base font-medium">
        定时任务、用量与能力
      </h2>
      <p className="page-description mt-2">{ROUTINE_INTRO}</p>
      <ul className="mt-4 space-y-3">
        {ROUTINE_LINKS.map((item) => (
          <li key={item.href}>
            <Link className="text-sm text-accent" href={item.href}>
              {item.label}
            </Link>
            <p className="mt-1 text-sm leading-6 text-muted">{item.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
