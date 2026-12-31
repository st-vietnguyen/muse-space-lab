import { useTranslation } from "react-i18next";

/** The storage is shown in MiB (spec 011, "Assumptions"; spec 012, "Assumptions"). */
const BYTES_PER_MB = 1024 * 1024;

type StorageUsedProps = {
  usedBytes: number;
  quotaBytes: number;
};

// Spec 011 FR-018, spec 012 FR-018: the storage used by images and audio together, out of the quota.
export const StorageUsed = ({ usedBytes, quotaBytes }: StorageUsedProps) => {
  const { t } = useTranslation();

  return <p>{t("studio.media.used", { used: usedBytes / BYTES_PER_MB, quota: quotaBytes / BYTES_PER_MB })}</p>;
};
