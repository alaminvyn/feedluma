import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";

const chrome = process.env.FEEDLUMA_CHROME;
const browser = await chromium.launch({ ...(chrome ? { executablePath: chrome } : {}) });
try {
  const artwork = await readFile(new URL("../public/brand/logo.svg", import.meta.url), "utf8");
  const brand = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  await brand.setContent(`<html><body style="margin:0;background:transparent"><div style="width:1024px;height:1024px">${artwork.replace('viewBox="0 0 64 64"', 'width="1024" height="1024" viewBox="0 0 64 64"')}</div></body></html>`);
  await brand.screenshot({ path: "public/brand/logo.png", omitBackground: true });
  const emblem = artwork.replace('viewBox="0 0 64 64"', 'viewBox="0 0 64 64" width="278" height="278"');
  await brand.setContent(`<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;width:1024px;height:1024px;background:#101925;color:#f4f1e8;text-align:center;font-family:"Avenir Next",sans-serif}
    main{position:relative;display:grid;place-content:center;height:100%;background:radial-gradient(ellipse at 50% 42%,#26534a,transparent 61%),radial-gradient(#769b9260 1px,transparent 1.3px) 0 0/26px 26px;}
    main::before{content:"";position:absolute;inset:45px;border:1px solid #65857b55;border-radius:38px}
    .badge{margin:auto;height:278px;width:278px;box-shadow:0 0 0 1px #67898155,0 0 0 19px #58dcc115,0 28px 65px #08110e6b;border-radius:66px}
    h1{font-size:110px;letter-spacing:-5px;font-weight:740;margin:43px 0 8px}
    h1 span{color:#58dcc1}p{margin:0;font-size:23px;letter-spacing:5px;color:#e7b678;text-transform:uppercase;font-weight:630}
  </style><main><div class="badge">${emblem}</div><h1>Feed<span>luma</span></h1><p>Governed data routing</p></main>`);
  await brand.screenshot({ path: "submission-assets/project-logo.png" });

  for (const [name, viewport] of Object.entries({
    desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 },
  })) {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce", deviceScaleFactor: 1 });
    await page.goto(process.env.FEEDLUMA_URL ?? "http://127.0.0.1:5178/");
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.waitForFunction(() => !document.querySelector(".evidence-status")?.textContent?.includes("Checking"), { timeout: 12_000 });
    await page.screenshot({ path: `submission-assets/feedluma-${name}.png`, fullPage: true });
    await page.close();
  }
} finally {
  await browser.close();
}
