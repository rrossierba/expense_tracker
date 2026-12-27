/** Blue of the app, for new items and for missing colors. */
export const DEFAULT_COLOR = "#23479a";

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Relative luminance (WCAG) of a `#rrggbb` color, from 0 (black) to 1 (white). */
function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/**
 * Background and text colors for a color chosen by the user. The text is white
 * or black, whichever reaches the 4.5:1 contrast. A missing or unknown color
 * becomes the blue of the app.
 */
export function readablePair(color: string | null | undefined) {
  const backgroundColor = color && HEX_COLOR.test(color) ? color : DEFAULT_COLOR;
  const whiteContrast = 1.05 / (luminance(backgroundColor) + 0.05);
  return { backgroundColor, color: whiteContrast >= 4.5 ? "#ffffff" : "#000000" };
}
