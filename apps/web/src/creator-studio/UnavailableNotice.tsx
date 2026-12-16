import { useTranslation } from "react-i18next";

type UnavailableNoticeProps = {
  message: string;
  onTryAgain: () => void;
};

// Spec 010 FR-020: what the server could not give, said in `message`, and "Try again", which asks for it again.
export const UnavailableNotice = ({ message, onTryAgain }: UnavailableNoticeProps) => {
  const { t } = useTranslation();

  return (
    <>
      <p role="alert">{message}</p>
      <button type="button" onClick={onTryAgain}>
        {t("studio.tryAgain")}
      </button>
    </>
  );
};
