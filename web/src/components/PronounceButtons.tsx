import { speakEnglish } from "../services/speech.ts";
import styles from "./Components.module.css";
import { VolumeIcon } from "./Icons.tsx";

export function PronounceButtons({
  word,
  size = "sm",
}: {
  word: string;
  size?: "sm" | "md";
}) {
  const btnBase = size === "sm" ? `${styles.pronounceBtn} ${styles.pronounceBtnSm}` : styles.pronounceBtn;
  const iconSize = size === "sm" ? 12 : 14;

  return (
    <div className={styles.pronounceGroup} role="group" aria-label={`${word} 发音`}>
      <button
        type="button"
        className={btnBase}
        aria-label={`英音朗读 ${word}`}
        title="英音男声 (UK)"
        onClick={(e) => {
          e.stopPropagation();
          speakEnglish(word, "uk");
        }}
      >
        <VolumeIcon size={iconSize} />
        英
      </button>
      <button
        type="button"
        className={btnBase}
        aria-label={`美音朗读 ${word}`}
        title="美音男声 (US)"
        onClick={(e) => {
          e.stopPropagation();
          speakEnglish(word, "us");
        }}
      >
        <VolumeIcon size={iconSize} />
        美
      </button>
    </div>
  );
}
