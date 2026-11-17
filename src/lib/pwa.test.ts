import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { INSTALL_LABEL, OFFLINE_MESSAGE, OFFLINE_RETRY } from "./pwa";

it("ships an installable manifest and an offline page with retry", () => {
  const manifest = JSON.parse(readFileSync(new URL("../../public/manifest.webmanifest", import.meta.url), "utf8"));
  expect(manifest).toMatchObject({
    name: "OpenDot",
    short_name: "OpenDot",
    start_url: "/",
    display: "standalone",
    lang: "zh-CN",
  });
  const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
  expect(sizes).toContain("192x192");
  expect(sizes).toContain("512x512");
  const worker = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
  expect(worker).toContain('addEventListener("fetch"');
  expect(worker).toContain('request.mode !== "navigate"');
  expect(worker).toContain(OFFLINE_MESSAGE);
  expect(worker).not.toContain("/api/");
  const offline = readFileSync(new URL("../../public/offline.html", import.meta.url), "utf8");
  expect(offline).toContain(OFFLINE_MESSAGE);
  expect(offline).toContain(OFFLINE_RETRY);
  expect(INSTALL_LABEL).toBe("安装到设备");
});
