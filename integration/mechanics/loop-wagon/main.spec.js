/*
 * main.spec.js — Integration tests of the wagon loop-the-loop page on every
 * device project (PC, tablet, phone), through the shared exercise suite, plus
 * the specific behaviour: h capped at the top of the ramp 3R, the h_min = 5R/2
 * card and the circle / clothoid toggle.
 */
import { test, expect } from "@playwright/test";
import { describeExercisePage, fileUrl, press, trackPageErrors } from "../../exercise_suite.js";

const PAGE_PATH = "src/mechanics/loop-wagon/index.html";

describeExercisePage({
    page_path: PAGE_PATH,
    parameter_key: "start_height",
    parameter_value: 4,
    formula_id: "normal_top",
});

test.describe(`${PAGE_PATH} — specific`, () => {
    let page_errors;

    test.beforeEach(async ({ page }) => {
        page_errors = trackPageErrors(page);
        await page.goto(fileUrl(PAGE_PATH));
        await expect(page.locator("#number_start_height")).toBeAttached();
    });

    test.afterEach(() => {
        expect(page_errors).toEqual([]);
    });

    test("h is capped at 3R and follows R; h_min = 5R/2", async ({ page }) => {
        await expect(page.locator("#res_h_min")).toHaveText("5,00 m");
        await page.locator("#number_loop_radius").fill("1");
        await expect(page.locator("#number_start_height")).toHaveAttribute("max", "3");
        await expect(page.locator("#number_start_height")).toHaveValue("3");
        await expect(page.locator("#res_h_min")).toHaveText("2,50 m");
    });

    test("clothoid toggle: h_min and the shape formulas switch, back to the circle restores them", async ({ page, hasTouch }) => {
        await press(page.locator("#shape_clothoid"), hasTouch);
        await expect(page.locator("#shape_clothoid")).toHaveClass(/active/);
        await expect(page.locator("#math_h_min")).toHaveText("h_min = max(y − r cos(φ)/2)");
        await expect(page.locator("#res_h_min")).toHaveText("4,63 m");
        await expect(page.locator("#math_top_minimum")).toHaveText("v_s,min = √(g r_s)");
        await press(page.locator("#shape_circle"), hasTouch);
        await expect(page.locator("#math_h_min")).toHaveText("h_min = 5 R / 2");
        await expect(page.locator("#res_h_min")).toHaveText("5,00 m");
    });
});
