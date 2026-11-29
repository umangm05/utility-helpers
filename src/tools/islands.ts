// Tool UIs that are real components (src/tools/*.astro) rather than body_html.
// site.config.json names one with `"island": "<key>"`. Each component's script
// (and any library it lazy-imports) is emitted only on the page that renders it.
import ResizeImage from "./ResizeImage.astro";
import PdfTools from "./PdfTools.astro";
import HeicToJpg from "./HeicToJpg.astro";
import QrCode from "./QrCode.astro";
import PassportPhoto from "./PassportPhoto.astro";
import TypingTest from "./TypingTest.astro";
import MoneyCalc from "./MoneyCalc.astro";
import DateTools from "./DateTools.astro";
import RandomPicker from "./RandomPicker.astro";
import BgRemover from "./BgRemover.astro";
import JsonToTs from "./JsonToTs.astro";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const islands: Record<string, any> = {
  "resize-image": ResizeImage,
  "pdf-tools": PdfTools,
  "heic-to-jpg": HeicToJpg,
  "qr-code": QrCode,
  "passport-photo": PassportPhoto,
  "typing-test": TypingTest,
  "money-calc": MoneyCalc,
  "date-tools": DateTools,
  "random-picker": RandomPicker,
  "bg-remover": BgRemover,
  "json-to-ts": JsonToTs,
};
