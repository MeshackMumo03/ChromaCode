/**
 * For short labels sized to fit their own text. With some phone fonts, Android
 * makes the label slightly too narrow and the last word wraps out of sight.
 * Non-breaking spaces leave only the extra one at the end free to wrap.
 */
export const oneLine = (text: string) => `${text.replace(/ /g, '\u00A0')}\u00A0`;
