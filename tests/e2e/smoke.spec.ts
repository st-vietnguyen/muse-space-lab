import { expect, test } from "@playwright/test";

// Proves the tooling, not the product: the browser starts, renders a page and runs animation frames.
test.describe("browser test setup", () => {
  test("should render a page and run animation frames", async ({ page }) => {
    await page.setContent("<h1>MuseSpace</h1>");

    await expect(page.getByRole("heading")).toHaveText("MuseSpace");

    const frames = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let count = 0;
          const onFrame = () => {
            count += 1;
            if (count === 5) resolve(count);
            else requestAnimationFrame(onFrame);
          };
          requestAnimationFrame(onFrame);
        }),
    );
    expect(frames).toBe(5);
  });
});
