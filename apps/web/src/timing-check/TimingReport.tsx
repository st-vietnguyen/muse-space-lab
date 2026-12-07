import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

type TimingReportProps = { text: string };

// Spec 005 FR-026, FR-031: the text to copy. Its box grows with the text, so the whole text shows without scrolling
// inside it: the box's height is set to the text's height, borders included, whenever the text changes.
export const TimingReport = ({ text }: TimingReportProps) => {
  const { t } = useTranslation();
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
  }, [text]);

  return (
    <label className="timing-report">
      {t("timingCheck.report")}
      <textarea ref={areaRef} readOnly value={text} />
    </label>
  );
};
