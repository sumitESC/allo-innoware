const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DIST_GAS = path.join(ROOT, "dist", "gas");
const DIST_PREVIEW = path.join(ROOT, "dist", "preview");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function cleanDir(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  ensureDir(dir);
}

function walkFiles(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, ext));
    } else if (!ext || entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
}

function normalizeTokenName(name) {
  return name.replace(/-/g, "_");
}

function inlineGuideImagesForGas(htmlContent) {
  return htmlContent.replace(/src=["'](assets\/guide\/[^"']+)["']/g, (fullMatch, relAsset) => {
    const assetPath = path.join(ROOT, "frontend", relAsset);
    if (!fs.existsSync(assetPath)) return fullMatch;
    const b64 = fs.readFileSync(assetPath).toString("base64");
    return `src="data:image/jpeg;base64,${b64}"`;
  });
}

function copyStaticAssetsToPreview() {
  const assetsSrc = path.join(ROOT, "frontend", "assets");
  if (!fs.existsSync(assetsSrc)) return;
  const assetsDest = path.join(DIST_PREVIEW, "assets");
  for (const file of walkFiles(assetsSrc)) {
    const rel = path.relative(assetsSrc, file);
    const outPath = path.join(assetsDest, rel);
    ensureDir(path.dirname(outPath));
    fs.copyFileSync(file, outPath);
  }
}

function buildGasBundle() {
  cleanDir(DIST_GAS);

  const manifestSrc = path.join(ROOT, "appsscript.json");
  fs.copyFileSync(manifestSrc, path.join(DIST_GAS, "appsscript.json"));

  const backendDir = path.join(ROOT, "backend");
  const gsFiles = walkFiles(backendDir, ".gs");
  for (const file of gsFiles) {
    const rel = path.relative(backendDir, file);
    const flatName = rel === "Main.gs" ? "Main.gs" : rel.replace(/[\\/]/g, "_");
    fs.copyFileSync(file, path.join(DIST_GAS, flatName));
  }

  const stylesDir = path.join(ROOT, "frontend", "styles");
  for (const file of walkFiles(stylesDir, ".css")) {
    const base = normalizeTokenName(path.basename(file, ".css"));
    const css = fs.readFileSync(file, "utf8");
    fs.writeFileSync(path.join(DIST_GAS, `style_${base}.html`), `<style>\n${css}\n</style>\n`, "utf8");
  }

  const scriptsDir = path.join(ROOT, "frontend", "scripts");
  for (const file of walkFiles(scriptsDir, ".js")) {
    const base = normalizeTokenName(path.basename(file, ".js"));
    const js = fs.readFileSync(file, "utf8");
    fs.writeFileSync(path.join(DIST_GAS, `script_${base}.html`), `<script>\n${js}\n</script>\n`, "utf8");
  }

  const compDir = path.join(ROOT, "frontend", "components");
  for (const file of walkFiles(compDir, ".html")) {
    const base = normalizeTokenName(path.basename(file, ".html"));
    fs.copyFileSync(file, path.join(DIST_GAS, `comp_${base}.html`));
  }

  const pagesDir = path.join(ROOT, "frontend", "pages");
  for (const file of walkFiles(pagesDir, ".html")) {
    const base = normalizeTokenName(path.basename(file, ".html"));
    const rawHtml = fs.readFileSync(file, "utf8");
    fs.writeFileSync(path.join(DIST_GAS, `page_${base}.html`), inlineGuideImagesForGas(rawHtml), "utf8");
  }

  return fs.readdirSync(DIST_GAS).length;
}

function resolveIncludesForPreview(htmlContent, activePage) {
  let out = htmlContent
    .replace(/<\?!=\s*BOOT_CONFIG_JSON\s*\?>/g, JSON.stringify({
      activePage: activePage,
      webAppUrl: "",
      renderContext: "PREVIEW",
      demoAllowed: true,
      defaultDemoEmail: ""
    }))
    .replace(/<\?!=\s*ACTIVE_PAGE\s*\?>/g, activePage)
    .replace(/<\?!=\s*APP_TITLE\s*\?>/g, "Allo Innoware Operations Platform")
    .replace(/<\?!=\s*WEB_APP_URL\s*\?>/g, "")
    .replace(/<\?!=\s*RENDER_CONTEXT\s*\?>/g, "PREVIEW")
    .replace(/<\?!=\s*DEMO_ALLOWED\s*\?>/g, "true")
    .replace(/<\?!=\s*DEFAULT_DEMO_EMAIL\s*\?>/g, "");

  out = out.replace(/<\?!=\s*include\(['"]([^'"]+)['"]\)\s*\?>/g, (_match, incName) => {
    const target = path.join(DIST_GAS, `${incName}.html`);
    if (!fs.existsSync(target)) {
      throw new Error(`Missing include target in dist/gas: ${incName}.html`);
    }
    return resolveIncludesForPreview(fs.readFileSync(target, "utf8"), activePage);
  });

  out = out.replace(/<\?[\s\S]*?\?>/g, "");
  return out;
}

function buildPreviewBundle() {
  cleanDir(DIST_PREVIEW);
  copyStaticAssetsToPreview();
  const pagesDir = path.join(ROOT, "frontend", "pages");
  for (const file of walkFiles(pagesDir, ".html")) {
    const base = path.basename(file, ".html");
    const raw = fs.readFileSync(file, "utf8");
    const resolved = resolveIncludesForPreview(raw, base);
    fs.writeFileSync(path.join(DIST_PREVIEW, `${base}.html`), resolved, "utf8");
  }
}

function main() {
  const gasCount = buildGasBundle();
  buildPreviewBundle();
  console.log(`Build complete: ${gasCount} Apps Script files -> dist/gas, preview HTML -> dist/preview`);
}

main();
