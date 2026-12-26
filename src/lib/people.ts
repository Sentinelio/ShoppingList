import { t } from "../data/i18n";

/** "Marta", "Marta y Ana". */
export const nameList = (names: string[], lang: string) => new Intl.ListFormat(lang, { type: "conjunction" }).format(names);

/** "Marta is shopping", "Marta and Ana are shopping"; "" when nobody is. */
export const shoppingText = (names: string[], lang: string) =>
  names.length ? t(lang, names.length > 1 ? "shoppingMany" : "shoppingOne").replace("{names}", nameList(names, lang)) : "";
