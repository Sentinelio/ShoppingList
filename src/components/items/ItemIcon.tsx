import { useState } from "react";
import { matchProductEmoji, NO_EMOJI } from "../../lib/emojiMatcher";
import { getCategoryColor } from "../../data/categories";
import EmojiImage from "../ui/EmojiImage";
import { photoThumb } from "../../lib/photoUpload";

interface ItemIconProps {
  /** Text used to pick the product emoji (usually item.original). */
  name: string;
  /** Its English name, tried when nothing is known for `name` ("jabłka"). */
  en?: string;
  category: string;
  photo?: string | null;
  size?: number;
}

// Product icon (Fluent Emoji 3D) on a rounded tile tinted with its category
// colour. The item's own photo wins over the emoji, unless it can't be shown
// (still being reviewed, or its link died).
export default function ItemIcon({ name, en, category, photo, size = 40 }: ItemIconProps) {
  const color = getCategoryColor(category || "other");
  const radius = Math.round(size * 0.28);
  const [failed, setFailed] = useState<string | null>(null);
  if (photo && photo !== failed) {
    return (
      <img
        src={photoThumb(photo)}
        onError={() => setFailed(photo)}
        alt=""
        loading="lazy"
        className="shrink-0 object-cover"
        style={{ width: size, height: size, borderRadius: radius }}
      />
    );
  }
  const own = matchProductEmoji(name).emoji;
  const emoji = own === NO_EMOJI && en ? matchProductEmoji(en).emoji : own;
  return (
    <span
      className="shrink-0 flex items-center justify-center select-none"
      style={{ width: size, height: size, borderRadius: radius, background: `${color}26` }}
      aria-hidden="true"
    >
      <EmojiImage emoji={emoji} size={Math.round(size * 0.68)} />
    </span>
  );
}
