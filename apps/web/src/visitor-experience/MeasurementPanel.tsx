import { type GalleryStatus, RoomLook } from "@musespace/gallery-engine";
import { useTranslation } from "react-i18next";

import { useMeasurement } from "./useMeasurement.js";

type MeasurementPanelProps = {
  status: GalleryStatus;
  look: RoomLook | null;
  roomFramesPerSecond: number | null;
};

const LOOK_KEYS = {
  [RoomLook.Full]: "measurement.lookFull",
  [RoomLook.Lighter]: "measurement.lookLighter",
} as const satisfies Record<RoomLook, string>;

const BYTES_PER_KILOBYTE = 1000;

// Spec 007b FR-021: under the 3D view, for the owner measuring on the reference laptop: the time to the first view,
// the download before it, the room's look, the room's frame rate while it draws and the page's frame rate. Mounted
// only while the measurement switch is on.
export const MeasurementPanel = ({ status, look, roomFramesPerSecond }: MeasurementPanelProps) => {
  const { t } = useTranslation();
  const { timeToFirstViewMs, downloadBytes, pageFramesPerSecond } = useMeasurement(status);
  // A reading not known yet shows a dash.
  const textOf = (value: number | null, toText: (known: number) => string) =>
    value === null ? t("measurement.notYet") : toText(value);
  const framesPerSecondText = (framesPerSecond: number) =>
    t("measurement.framesPerSecond", { framesPerSecond: Math.round(framesPerSecond) });
  const readings = [
    {
      label: t("measurement.timeToFirstView"),
      value: textOf(timeToFirstViewMs, (milliseconds) =>
        t("measurement.milliseconds", { milliseconds: Math.round(milliseconds) }),
      ),
    },
    {
      label: t("measurement.download"),
      value: textOf(downloadBytes, (bytes) =>
        t("measurement.kilobytes", { kilobytes: Math.round(bytes / BYTES_PER_KILOBYTE) }),
      ),
    },
    { label: t("measurement.look"), value: look === null ? t("measurement.notYet") : t(LOOK_KEYS[look]) },
    { label: t("measurement.roomFrameRate"), value: textOf(roomFramesPerSecond, framesPerSecondText) },
    { label: t("measurement.pageFrameRate"), value: textOf(pageFramesPerSecond, framesPerSecondText) },
  ];

  return (
    <section aria-label={t("measurement.regionLabel")}>
      <dl>
        {readings.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};
