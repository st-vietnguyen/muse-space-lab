import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

type ConflictNoticeProps = {
  /** Whether the latest version could not be read for the last choice; choosing again tries again (FR-020). */
  isLatestUnavailable: boolean;
  onLoadLatest: () => void;
  onOverwrite: () => void;
};

// Spec 010 FR-018: the exhibition was changed in another tab; the two choices stay until one is chosen. An alert region,
// not a dialog, so nothing (Escape included) takes it away (plan, "The website"); it gets the focus when it appears.
export const ConflictNotice = ({ isLatestUnavailable, onLoadLatest, onOverwrite }: ConflictNoticeProps) => {
  const { t } = useTranslation();
  const noticeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    noticeRef.current?.focus();
  }, []);

  return (
    <div ref={noticeRef} role="alert" tabIndex={-1}>
      <p>{t("studio.conflict.changedElsewhere")}</p>
      {isLatestUnavailable && <p>{t("studio.conflict.latestUnavailable")}</p>}
      <button type="button" onClick={onLoadLatest}>
        {t("studio.conflict.loadLatest")}
      </button>
      <button type="button" onClick={onOverwrite}>
        {t("studio.conflict.overwrite")}
      </button>
    </div>
  );
};
