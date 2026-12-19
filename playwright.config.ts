import { defineConfig, devices } from "@playwright/test";

const SYN = 5310;
const SD = 5311;
const CH = 5312;
const KIT = 5313;
const VW = 5314;
const HOST = 5315;
const stilldrawn = !!process.env.BP_STILLDRAWN; // needs the network (media on R2)

const sizes = [
  { name: "1440", viewport: { width: 1440, height: 900 } },
  { name: "390", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
] as const;
const schemes = ["light", "dark"] as const;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  use: { trace: "retain-on-failure" },
  projects: [
    ...sizes.flatMap((s) =>
      schemes.map((colorScheme) => ({
        name: `${s.name}-${colorScheme}`,
        testMatch: stilldrawn ? /.*\.spec\.ts/ : /(synthetic|choice|kit|marks|host|viewers|viewers-seek)\.spec\.ts/,
        use: { ...devices["Desktop Chrome"], viewport: s.viewport, isMobile: "isMobile" in s, hasTouch: "hasTouch" in s, colorScheme },
      })),
    ),
    // frame-accurate seeking differs by engine: WebKit runs only the seek spec
    { name: "webkit-seek", testMatch: /viewers-seek\.spec\.ts/, use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: `node scripts/serve.mjs . ${VW}`,
      url: `http://127.0.0.1:${VW}/examples/viewers/index.html`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `node bin/blindpanel.mjs dev examples/synthetic/study.yaml --port ${SYN} --out .blindpanel/e2e/synthetic`,
      url: `http://localhost:${SYN}/`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `node bin/blindpanel.mjs dev examples/choice/study.yaml --port ${CH} --out .blindpanel/e2e/choice`,
      url: `http://localhost:${CH}/`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `node bin/blindpanel.mjs dev examples/rating-kit/study.yaml --port ${KIT} --out .blindpanel/e2e/rating-kit`,
      url: `http://localhost:${KIT}/`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `node bin/blindpanel.mjs build examples/synthetic/study.yaml --out .blindpanel/e2e/host && node examples/synthetic/host/server.mjs .blindpanel/e2e/host ${HOST}`,
      url: `http://localhost:${HOST}/`,
      reuseExistingServer: !process.env.CI,
    },
    ...(stilldrawn
      ? [{
          command: `node bin/blindpanel.mjs dev examples/stilldrawn/study.yaml --port ${SD} --out .blindpanel/e2e/stilldrawn`,
          url: `http://localhost:${SD}/`,
          reuseExistingServer: !process.env.CI,
        }]
      : []),
  ],
});
