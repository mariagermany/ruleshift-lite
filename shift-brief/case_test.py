"""End-to-end checks of the local, synthetic support-case walkthrough.

CHROMIUM_PATH=/path/to/chromium python -m unittest -v case_test.py
Set RULESHIFT_HTML to run the same checks on another revision.
"""
import os
from pathlib import Path
import unittest
from playwright.sync_api import sync_playwright

SOURCE = "Учебный регламент отмены интернет-заказов, редакция 2."
BEFORE, SWITCH, AFTER = ("2026-12-14T08:59", "2026-12-14T09:00", "2026-12-14T09:01")


class CaseBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p = sync_playwright().start()
        cls.browser = cls.p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
                                           args=["--no-sandbox"])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.p.stop()

    def setUp(self):
        # Deliberately unlike the passport timezone.
        self.p = self.browser.new_page(timezone_id="America/Los_Angeles",
                                       viewport={"width":390, "height":824})
        self.addCleanup(self.p.close)
        self.p.set_default_timeout(1800)
        self.errors, self.http = [], []
        self.p.on("pageerror", lambda e: self.errors.append(str(e)))
        self.p.on("request", lambda r: self.http.append(r.url) if r.url.startswith(("http:", "https:")) else None)
        self.p.goto(Path(os.environ.get("RULESHIFT_HTML", Path(__file__).with_name("index.html"))).resolve().as_uri())

    def tearDown(self):
        self.assertEqual(self.errors, [])
        self.assertEqual(self.http, [])

    def analyze(self):
        self.p.locator("#analyze").click()
        self.card = self.p.locator(".change-card").first
        self.panel = self.card.locator(".case-panel")
        self.assertEqual(self.panel.count(), 1, "Нет действия «Разобрать случай» в карточке изменения")

    def confirm(self):
        self.card.locator(".passport summary").click()
        self.card.get_by_role("button", name="Подставить учебные условия", exact=True).click()

    def open_case(self):
        self.panel.locator("summary").click()

    def prepare(self):
        self.analyze()
        self.confirm()
        self.open_case()

    def check(self, paid, minutes):
        self.panel.get_by_label("Когда оплачен заказ").fill(paid)
        self.panel.get_by_label("Сколько минут прошло после оплаты").fill(str(minutes))
        self.panel.get_by_role("button",name="Проверить случай", exact=True).click()
        return self.panel.locator("[data-case-result]").inner_text()

    def test_two_one_click_examples_same_elapsed_different_answer_and_sources(self):
        self.prepare()
        for name, expected, minutes, stamp, edition in (
            ("До перехода", "Можно предложить самостоятельную отмену", "60 минут", BEFORE, "Было"),
            ("После перехода", "Нельзя обещать самостоятельную отмену", "30 минут", AFTER, "Стало")
        ):
            self.panel.get_by_role("button", name=name, exact=True).click()
            answer = self.panel.locator("[data-case-result]").inner_text()
            self.assertEqual(self.panel.get_by_label("Когда оплачен заказ").input_value(), stamp)
            self.assertEqual(self.panel.get_by_label("Сколько минут").input_value(), "45")
            for part in (expected, "45 мин", minutes, SOURCE, "«"+edition+"»", "UTC+08:00"):
                self.assertIn(part, answer)

    def test_exact_activation_and_payment_not_current_time(self):
        self.prepare()
        self.assertIn("Можно предложить", self.check(BEFORE, 45))  # request is after the switch
        self.assertIn("Нельзя обещать", self.check(SWITCH, 45))
        self.assertIn("Нельзя обещать", self.check(AFTER, 45))
        self.assertIn("Можно предложить", self.check(AFTER, 0))
        self.assertIn("Нельзя обещать", self.check(BEFORE, 61))

    def test_last_minute_not_guessed(self):
        self.prepare()
        for when, limit in ((BEFORE, 60), (AFTER, 30)):
            self.assertIn("Можно предложить", self.check(when, limit - 1))
            text = self.check(when, limit)
            self.assertIn("Уточните", text)
            self.assertIn("включ", text)
            self.assertNotIn("Можно предложить", text)
            self.assertNotIn("Нельзя обещать", text)
            self.assertIn("Нельзя обещать", self.check(when, limit + 1))

    def test_incomplete_invalid_or_changed_input_clears_answer(self):
        self.prepare()
        for date, elapsed in ((AFTER, ""), ("", 1), (AFTER, "-1"), (AFTER, "0.5"), (AFTER, "9007199254740993")):
            self.assertIn("Можно предложить", self.check(BEFORE, 45))
            result = self.check(date, elapsed)
            self.assertNotIn("Можно предложить", result)
            self.assertNotIn("Нельзя обещать", result)
            self.assertRegex(result, "Укажите|Введите")
            self.assertEqual(self.panel.locator("[aria-invalid=true]").count(), 1)

    def test_missing_passport_names_missing_condition_and_links_back(self):
        self.analyze()
        self.open_case()
        self.assertIn("часовой пояс", self.panel.inner_text())
        self.assertEqual(self.panel.locator("form").count(), 0)
        self.panel.get_by_role("button",name="Открыть паспорт").click()
        self.assertTrue(self.card.locator(".passport").evaluate("d => d.open"))
        self.assertTrue(self.card.locator(".passport summary").evaluate("s => document.activeElement === s"))
        self.card.get_by_role("button", name="Подставить учебные условия", exact=True).click()
        self.open_case()
        self.assertEqual(self.panel.get_by_label("Когда оплачен заказ").count(), 1)

    def test_manual_change_invalidates_even_before_save(self):
        self.prepare()
        self.assertIn("Можно предложить", self.check(BEFORE, 45))
        self.card.locator(".passport [name=transition]").fill("С момента перехода старый порядок не действует.")
        self.assertIn("Сохраните", self.panel.inner_text())
        self.assertNotIn("Можно предложить", self.panel.inner_text())
        self.assertEqual(self.panel.locator("form").count(), 0)
        self.card.get_by_role("button",name="Сохранить условия").click()
        self.open_case()
        self.assertIn("переход", self.panel.inner_text().lower())
        self.assertEqual(self.panel.locator("form").count(), 0)

    def test_preserving_numbers_is_not_verification(self):
        self.p.locator("#data-type").select_option("deidentified")
        self.analyze()
        self.open_case()
        self.assertEqual(self.panel.locator("form").count(), 0)
        self.assertIn("учебн", self.panel.inner_text().lower())
        self.p.locator("#data-type").select_option("demo")
        # Unchanged cancellation line does not override an additional exception elsewhere.
        new = self.p.locator("#new-policy")
        new.fill(new.input_value()+"\nОтмена для части ранних оплат недоступна.")
        self.analyze()
        self.open_case()
        self.assertEqual(self.panel.locator("form").count(), 0)
        self.assertIn("источник", self.panel.inner_text().lower())

    def test_case_is_ephemeral_in_viewer_and_does_not_write_to_storage(self):
        self.prepare()
        snapshot = self.p.evaluate("JSON.stringify(localStorage)")
        answer = self.check("2031-06-03T18:12", 437)
        self.assertIn("Нельзя обещать", answer)
        self.assertEqual(self.p.evaluate("JSON.stringify(localStorage)"), snapshot)
        self.p.reload()
        self.p.locator("#role").select_option("viewer")
        self.open_case()
        self.assertEqual(self.panel.get_by_label("Когда оплачен заказ").input_value(), "")
        self.assertEqual(self.panel.locator("[data-case-result]").inner_text(), "")
        self.assertIn("Можно предложить", self.check(BEFORE, 45))
        self.assertEqual(self.p.evaluate("JSON.stringify(localStorage)"), snapshot)

    def test_collapsed_mobile_keyboard_and_touch_targets(self):
        self.analyze()
        self.confirm()
        for width in (320,390):
            self.p.set_viewport_size({"width":width,"height":820})
            summary = self.panel.locator("summary")
            self.assertFalse(self.panel.evaluate("d => d.open"))
            summary.focus()
            self.p.keyboard.press("Enter")
            self.assertTrue(self.panel.evaluate("d => d.open"))
            self.p.keyboard.press("Tab")
            before = self.panel.get_by_role("button",name="До перехода",exact=True)
            self.assertTrue(before.evaluate("b => document.activeElement === b"))
            self.p.keyboard.press("Enter")
            self.assertIn("Можно предложить", self.panel.locator("[role=status]").inner_text())
            self.assertTrue(self.p.evaluate("document.documentElement.scrollWidth <= innerWidth"))
            for target in (summary, before, self.panel.get_by_role("button", name="Проверить случай")):
                self.assertGreaterEqual(target.bounding_box()["height"],44)
            summary.focus()
            self.p.keyboard.press("Space")
