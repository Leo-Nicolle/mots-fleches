// Generates SEO images (og-image.png + apple-touch-icon.png) and the favicon
// (icon.ico, plus the desktop copies in scripts/assets) from icon.svg
// using a headless Chromium (system install) via Playwright.
// Run once:  node scripts/generate-seo-images.mjs
import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "client", "public");
const ASSETS_DIR = path.join(ROOT, "scripts", "assets");
const FAVICON_SIZES = [16, 32, 48, 64];
// The whole bird is unreadable at 16 px: the favicon is a close-up on the beak
// (icon.svg's viewBox is 0 0 800 800).
const FAVICON_VIEWBOX = "230 0 450 330";

// Must be set before importing Playwright so its browser registry resolves
// the workspace-local browser install.
process.env.PLAYWRIGHT_BROWSERS_PATH =
  process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(ROOT, ".pw-browsers");

const { chromium } = await import("playwright");

const ICON_SVG = fs.readFileSync(path.join(PUBLIC_DIR, "icon.svg"), "utf8");

const CHROMIUM_PATHS = [
  process.env.CHROMIUM_PATH,
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
].filter(Boolean);

async function launch() {
  // Prefer the bundled Playwright Chromium.
  try {
    return await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  } catch (e) {
    console.warn(`Bundled Chromium unavailable: ${e.message}`);
  }
  // Fall back to a system Chromium.
  for (const executablePath of CHROMIUM_PATHS) {
    try {
      const browser = await chromium.launch({
        executablePath,
        headless: true,
        args: ["--no-sandbox", "--disable-gpu"],
      });
      return browser;
    } catch (e) {
      console.warn(`Failed to launch ${executablePath}: ${e.message}`);
    }
  }
  throw new Error(
    "No Chromium available. Run `PLAYWRIGHT_BROWSERS_PATH=<workspace>/.pw-browsers npx playwright install chromium` or set CHROMIUM_PATH."
  );
}

const ogHtml = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8" /></head>
<body style="margin:0;width:1200px;height:630px;display:flex;align-items:center;justify-content:center;background:#104547;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="display:flex;align-items:center;gap:48px;padding:0 64px;">
    <div style="width:260px;height:260px;background:#ffffff;border-radius:56px;display:flex;align-items:center;justify-content:center;box-shadow:0 20px 60px rgba(0,0,0,0.35);">
      ${ICON_SVG.replace(/width="[^"]*"/, 'width="200px"').replace(/height="[^"]*"/, 'height="200px"')}
    </div>
    <div style="color:#ffffff;">
      <div style="font-size:96px;font-weight:800;line-height:1;letter-spacing:-1px;">MotsFlex</div>
      <div style="font-size:34px;font-weight:500;margin-top:20px;opacity:0.95;">Générateur de mots fléchés<br/>et de mots croisés en ligne</div>
    </div>
  </div>
</body>
</html>`;

const appleHtml = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8" /></head>
<body style="margin:0;width:180px;height:180px;display:flex;align-items:center;justify-content:center;background:#ffffff;">
  ${ICON_SVG.replace(/width="[^"]*"/, 'width="150px"').replace(/height="[^"]*"/, 'height="150px"')}
</body>
</html>`;

/** The bare icon at `size` px on a transparent background, optionally cropped to `viewBox`. */
async function renderIcon(browser, size, viewBox) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  let svg = ICON_SVG.replace(/width="[^"]*"/, `width="${size}"`).replace(/height="[^"]*"/, `height="${size}"`);
  if (viewBox) svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${viewBox}"`);
  await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
  const png = await page.screenshot({ type: "png", omitBackground: true });
  await page.close();
  return png;
}

/** Packs PNG images into an .ico (PNG-compressed entries). */
function toIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, png }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4); // colour planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

async function main() {
  const browser = await launch();
  try {
    // OG image 1200x630
    {
      const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
      await page.setContent(ogHtml, { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(PUBLIC_DIR, "og-image.png"), type: "png" });
      await page.close();
      console.log("Wrote og-image.png");
    }
    // Apple touch icon 180x180
    {
      const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
      await page.setContent(appleHtml, { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(PUBLIC_DIR, "apple-touch-icon.png"), type: "png" });
      await page.close();
      console.log("Wrote apple-touch-icon.png");
    }
    // Favicon (beak close-up) + desktop icons (whole bird)
    {
      const icoOf = async (viewBox) => {
        const images = [];
        for (const size of FAVICON_SIZES) images.push({ size, png: await renderIcon(browser, size, viewBox) });
        return toIco(images);
      };
      fs.writeFileSync(path.join(PUBLIC_DIR, "icon.ico"), await icoOf(FAVICON_VIEWBOX));
      fs.writeFileSync(path.join(PUBLIC_DIR, "favicon.svg"),
        ICON_SVG.replace(/viewBox="[^"]*"/, `viewBox="${FAVICON_VIEWBOX}"`));
      fs.writeFileSync(path.join(ASSETS_DIR, "icon.ico"), await icoOf());
      fs.writeFileSync(path.join(ASSETS_DIR, "icon.png"), await renderIcon(browser, 512));
      console.log("Wrote icon.ico, favicon.svg and scripts/assets/icon.{ico,png}");
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
