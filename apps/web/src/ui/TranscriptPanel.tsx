import { useTranslation } from "react-i18next";

type TranscriptPanelProps = {
  /** The id the "Transcript" button names in `aria-controls`. */
  id: string;
  transcript: string;
  /** Spec 007 FR-029: the language of the transcript's text (the exhibition's); without one nothing is marked. */
  lang?: string;
  isShown: boolean;
};

// Spec 005 FR-016: the story's transcript as plain text, which React renders as text and never as markup, with its
// line breaks kept; a named region reachable with Tab, so a long transcript scrolls with the keyboard. It stays in the
// page while hidden, so the button's `aria-controls` always names an element.
export const TranscriptPanel = ({ id, transcript, lang, isShown }: TranscriptPanelProps) => {
  const { t } = useTranslation();
  // The region's name is the app's own text, so only the transcript's text is marked with the language.
  return (
    <section id={id} className="story-transcript" aria-label={t("player.transcript")} tabIndex={0} hidden={!isShown}>
      <p className="story-transcript-text" lang={lang}>
        {transcript}
      </p>
    </section>
  );
};
