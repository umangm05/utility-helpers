// HEIC support check + the (absent) fallback decoder.
//
// Every HEIF/HEVC decoder we could find is LGPL (libheif, libde265, ffmpeg; heic2any and
// libheif-js both wrap libheif), and owner decision D-UH-NO-COPYLEFT-HEIC rules them out, so
// this build ships NO fallback: Safari / iOS decode natively. Elsewhere the page says so up
// front, hides the sample that cannot work there and gives the next step (UH-COMMITTEE-4FIX D1).

/**
 * A 16 × 16 HEIC (497 bytes) built by `python3 scripts/make_heic_sample.py --size 16x16 --b64`:
 * the same container layout as public/samples/sample.heic, small enough to inline, so the
 * check costs no request.
 */
const PROBE_B64 =
  "AAAAGGZ0eXBoZWljAAAAAG1pZjFoZWljAAABJm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAADnBpdG0AAAAAAAEAAAAj"
  + "aWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAKppcHJwAAAAjWlwY28AAABxaHZjQwEECAAAAJ+oAAAAAB7wAPz9+PgAAA8DoAABABdAAQwB"
  + "//8ECAAAAwCfqAAAAwAAHroCQKEAAQAmQgEBBAgAAAMAn6gAAAMAAB6giEWW6q8rwFoCAAADAAIAAAMAAhCiAAEABkQBwXPAiQAAABRpc3BlAAAAAAAA"
  + "ABAAAAAQAAAAFWlwbWEAAAAAAAAAAQABAoECAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAAUYAAACrAAAAs21kYXQAAACnKAGveJ0WS+bHx9Km8i2DGfDP"
  + "PpG2j0X0+3Obbcbr82RafZYrHAwGTd7f5urCeM2zzM19AVbFGjJhI/59DF8SnLEe6qhtmEsbjOhx5Wgf5zlv3juq54AL/dUfeRltL3HnhsWbhDeSMluP"
  + "h9+0I6/9HjB1fnDqQUuyq+YecttIV44GHWHSupHFzGfqwDVHb4eqnufttYwMtjGhZgjFakgF4y8wKRaDo94=";

let probe: Promise<boolean> | null = null;

/** True when this browser decodes HEIC itself (Safari 17+ / iOS 17+). Checked once per page. */
export function canDecodeHeic(): Promise<boolean> {
  probe ??= (async () => {
    try {
      const bytes = Uint8Array.from(atob(PROBE_B64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: "image/heic" }));
      const ok = bmp.width === 16 && bmp.height === 16;
      bmp.close();
      return ok;
    } catch {
      return false;
    }
  })();
  return probe;
}

export const FALLBACK_NOTE = "";

export async function decodeHeicFallback(_file: File): Promise<ImageBitmap> {
  throw new Error("This browser cannot open HEIC photos. See the steps above to get JPG photos instead.");
}
