import {
  ContentLanguage,
  DESCRIPTION_MAX_LENGTH,
  type ExhibitionFields as ExhibitionFieldsContract,
  RoomTemplate,
  TITLE_MAX_LENGTH,
} from "@musespace/contracts";
import { useId } from "react";
import { useTranslation } from "react-i18next";

/** The fields as the creator types them; no language until one is chosen (spec 010 FR-014). */
export type FieldValues = Omit<ExhibitionFieldsContract, "lang"> & { lang: ContentLanguage | undefined };

type ExhibitionFieldsProps = {
  fields: FieldValues;
  shouldNameMissing: boolean;
  /** An exhibition already stored: it always has a language, and its room cannot change (FR-015). */
  isStored?: boolean;
  onFieldsChange: (fields: FieldValues) => void;
};

const LANGUAGE_KEYS = {
  [ContentLanguage.English]: "contentLanguage.english",
  [ContentLanguage.Vietnamese]: "contentLanguage.vietnamese",
} as const satisfies Record<ContentLanguage, string>;

const ROOM_KEYS = {
  [RoomTemplate.Minimal]: "roomTemplate.minimal",
} as const satisfies Record<RoomTemplate, string>;

const LANGUAGES = Object.values(ContentLanguage);
const ROOMS = Object.values(RoomTemplate);

// Spec 010 FR-005, FR-014: an exhibition's title, description, language and room. The title and the description take no
// more than the server stores; with `shouldNameMissing`, a title of spaces only and a language not chosen are named. A
// stored exhibition (the editor) offers only the languages of the list and shows its room without letting it change.
export const ExhibitionFields = ({
  fields,
  shouldNameMissing,
  isStored = false,
  onFieldsChange,
}: ExhibitionFieldsProps) => {
  const { t } = useTranslation();
  const titleId = useId();
  const titleMessageId = useId();
  const descriptionId = useId();
  const languageId = useId();
  const languageMessageId = useId();
  const roomId = useId();
  const isTitleMissing = shouldNameMissing && fields.title.trim() === "";
  const isLanguageMissing = shouldNameMissing && fields.lang === undefined;

  return (
    <>
      <label htmlFor={titleId}>{t("studio.fields.title")}</label>
      <input
        id={titleId}
        type="text"
        required
        maxLength={TITLE_MAX_LENGTH}
        value={fields.title}
        aria-invalid={isTitleMissing}
        aria-describedby={isTitleMissing ? titleMessageId : undefined}
        onChange={(event) => onFieldsChange({ ...fields, title: event.target.value })}
      />
      {isTitleMissing && <p id={titleMessageId}>{t("studio.fields.titleRequired")}</p>}
      <label htmlFor={descriptionId}>{t("studio.fields.description")}</label>
      <textarea
        id={descriptionId}
        maxLength={DESCRIPTION_MAX_LENGTH}
        value={fields.description}
        onChange={(event) => onFieldsChange({ ...fields, description: event.target.value })}
      />
      <label htmlFor={languageId}>{t("studio.fields.language")}</label>
      <select
        id={languageId}
        required
        value={fields.lang ?? ""}
        aria-invalid={isLanguageMissing}
        aria-describedby={isLanguageMissing ? languageMessageId : undefined}
        onChange={(event) =>
          onFieldsChange({ ...fields, lang: LANGUAGES.find((language) => language === event.target.value) })
        }
      >
        {!isStored && <option value="">{t("studio.fields.chooseLanguage")}</option>}
        {LANGUAGES.map((language) => (
          <option key={language} value={language}>
            {t(LANGUAGE_KEYS[language])}
          </option>
        ))}
      </select>
      {isLanguageMissing && <p id={languageMessageId}>{t("studio.fields.languageRequired")}</p>}
      <label htmlFor={roomId}>{t("studio.fields.room")}</label>
      <select id={roomId} disabled={isStored}>
        {ROOMS.map((room) => (
          <option key={room} value={room}>
            {t(ROOM_KEYS[room])}
          </option>
        ))}
      </select>
    </>
  );
};
