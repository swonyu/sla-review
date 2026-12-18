import arabic from '@fontsource/alexandria/files/alexandria-arabic-400-normal.woff2?inline';
import arabicBold from '@fontsource/alexandria/files/alexandria-arabic-700-normal.woff2?inline';
import latin from '@fontsource/space-grotesk/files/space-grotesk-latin-400-normal.woff2?inline';
import latinBold from '@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff2?inline';

// Chromium can split variable fonts across PDF glyph runs. Static faces keep
// words and ticket IDs intact in PDFKit. Bundle their bytes for offline printing.
function addFace(family: string, weight: string, url: string) {
  const bytes = Uint8Array.from(atob(url.split(',')[1]), (char) => char.charCodeAt(0));
  document.fonts.add(new FontFace(family, bytes, { weight }));
}

window.addEventListener(
  'beforeprint',
  () => {
    addFace('Alexandria Print', '400', arabic);
    addFace('Alexandria Print', '700', arabicBold);
    addFace('Space Grotesk Print', '400', latin);
    addFace('Space Grotesk Print', '700', latinBold);
  },
  { once: true },
);
