import { useTranslation } from "react-i18next";

type DesktopNoticeProps = {
  onContinue: () => void;
};

// Spec 007 FR-025: what a phone or tablet sees first on an exhibition's address: the notice and "Continue anyway", which
// has the keyboard focus; `onContinue` follows its use.
export const DesktopNotice = ({ onContinue }: DesktopNoticeProps) => {
  const { t } = useTranslation();
  return (
    <>
      <p>{t("notice.text")}</p>
      <button type="button" autoFocus onClick={onContinue}>
        {t("notice.continue")}
      </button>
    </>
  );
};
