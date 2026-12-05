"""Rebuild the checked-in headshots with Python Playwright, Chromium and the repo's Vite install.

Run from any directory with: python scripts/player-portraits/bake.py
"""

import base64
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[2]
SERVER = """
import { createServer } from 'vite';
const server = await createServer({
  configFile: false, logLevel: 'silent',
  cacheDir: '.sites-runtime/portrait-bake',
  server: { host: '127.0.0.1', port: 0, watch: null }
});
await server.listen();
console.log(server.resolvedUrls.local[0]);
"""


def bake():
    server = subprocess.Popen(
        ["node", "--input-type=module", "-e", SERVER],
        cwd=ROOT, stdout=subprocess.PIPE, text=True,
    )
    try:
        url = server.stdout.readline().strip()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(
                executable_path=shutil.which("chromium"),
                args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            )
            for sport in ["football", "basketball"]:
                page = browser.new_page()
                page.goto(url + "scripts/player-portraits/studio.js")
                keys = page.evaluate("""async sport => {
                  const { createStudio, portraitKeys } = await import('/scripts/player-portraits/studio.js');
                  window.renderPortrait = await createStudio(sport);
                  return portraitKeys(sport);
                }""", sport)
                directory = ROOT / "public/assets/players/portraits" / sport
                directory.mkdir(parents=True, exist_ok=True)
                # Nearby faces can share the same loaded haircut. Pipeline the tiny face
                # requests in a batch and publish only once the sport's images are ready.
                if sport == "football":
                    keys.sort(key=lambda face: (face % 12, face))
                with TemporaryDirectory(prefix="player-portraits-") as tmp:
                    for start in range(0, len(keys), 12):
                        batch = keys[start:start + 12]
                        images = page.evaluate("keys => Promise.all(keys.map(window.renderPortrait))", batch)
                        for key, image in zip(batch, images, strict=True):
                            slug = "-".join(map(str, key)) if isinstance(key, list) else str(key)
                            (Path(tmp) / (slug + ".webp")).write_bytes(base64.b64decode(image))
                    shutil.copytree(tmp, directory, dirs_exist_ok=True)
                page.close()
                print(f"{sport}: {len(keys)} portraits")
            browser.close()
    finally:
        server.terminate()
        server.wait()


if __name__ == "__main__":
    bake()
