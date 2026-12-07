import { useTranslation } from "react-i18next";

import { TimingPhase, TimingRow } from "../enums/index.js";
import { timingReportText, timingResultTexts, timingRowTexts } from "./measure.js";
import { runRecordLines } from "./record.js";
import { TimingReport } from "./TimingReport.js";
import { useTimingCheck } from "./useTimingCheck.js";

/** A control the run offers in a phase: the key of its name, and what it does. */
type Action = {
  key:
    "timingCheck.start" | "timingCheck.continue" | "timingCheck.measureStall" | "timingCheck.skip" | "timingCheck.end";
  onClick: () => void;
};

const PHASE_KEYS = {
  [TimingPhase.Ready]: "timingCheck.phases.ready",
  [TimingPhase.Loading]: "timingCheck.phases.loading",
  [TimingPhase.Running]: "timingCheck.phases.running",
  [TimingPhase.Refused]: "timingCheck.phases.refused",
  [TimingPhase.StallOffered]: "timingCheck.phases.stallOffered",
  [TimingPhase.Stalling]: "timingCheck.phases.stalling",
  [TimingPhase.Done]: "timingCheck.phases.done",
  [TimingPhase.Failed]: "timingCheck.phases.failed",
  [TimingPhase.RunFailed]: "timingCheck.phases.runFailed",
} as const satisfies Record<TimingPhase, string>;

const ROWS = Object.values(TimingRow);

// Spec 005 FR-023 to FR-026: the timing check's page. It shows the instructions, the control the run needs next, a
// table of the measurements with their limits and verdicts, the browser's description, and once the main run has
// ended, everything as one text to copy, which ends with the run's record (FR-031).
export const TimingCheck = () => {
  const { t } = useTranslation();
  const { phase, results, record, start, continueAfterRefusal, measureStall, skipStall, endStall } = useTimingCheck();
  const browser = navigator.userAgent;
  const actions: Record<TimingPhase, Action[]> = {
    [TimingPhase.Ready]: [{ key: "timingCheck.start", onClick: start }],
    [TimingPhase.Loading]: [],
    [TimingPhase.Running]: [],
    [TimingPhase.Refused]: [{ key: "timingCheck.continue", onClick: continueAfterRefusal }],
    [TimingPhase.StallOffered]: [
      { key: "timingCheck.measureStall", onClick: measureStall },
      { key: "timingCheck.skip", onClick: skipStall },
    ],
    [TimingPhase.Stalling]: [{ key: "timingCheck.end", onClick: endStall }],
    [TimingPhase.Done]: [],
    [TimingPhase.Failed]: [],
    [TimingPhase.RunFailed]: [],
  };
  const measured = ROWS.flatMap((row) => results[row] ?? []);

  return (
    <main className="timing-check">
      <h1>{t("timingCheck.title")}</h1>
      <p>{t("timingCheck.instructions")}</p>
      <p>{t("timingCheck.stallInstructions")}</p>
      <dl>
        <dt>{t("timingCheck.browser")}</dt>
        <dd>{browser}</dd>
      </dl>
      <p role="status">{t(PHASE_KEYS[phase])}</p>
      <div className="timing-actions">
        {actions[phase].map(({ key, onClick }) => (
          <button key={key} type="button" onClick={onClick}>
            {t(key)}
          </button>
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("timingCheck.table.measurement")}</th>
            <th scope="col">{t("timingCheck.table.value")}</th>
            <th scope="col">{t("timingCheck.table.limit")}</th>
            <th scope="col">{t("timingCheck.table.verdict")}</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => {
            const result = results[row];
            const texts = result ? timingResultTexts(result) : { ...timingRowTexts(row), value: "", verdict: "" };
            return (
              <tr key={row}>
                <th scope="row">{texts.row}</th>
                <td>{texts.value}</td>
                <td>{texts.limit}</td>
                <td>{texts.verdict}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {record !== undefined && (
        <TimingReport text={[timingReportText({ browser, results: measured }), ...runRecordLines(record)].join("\n")} />
      )}
    </main>
  );
};
