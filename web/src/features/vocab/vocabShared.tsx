import { StarIcon } from "../../components/Icons.tsx";
import styles from "./WordsPage.module.css";

export function StarButton({
  starred,
  size = 15,
  small = false,
  ariaLabel = "收藏",
  onClick,
}: {
  starred: boolean;
  size?: number;
  small?: boolean;
  ariaLabel?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={starred ? `${styles.iconBtn} ${styles.iconBtnStar}` : styles.iconBtn}
      style={small ? { width: 26, height: 26 } : undefined}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      <StarIcon size={size} filled={starred} />
    </button>
  );
}
