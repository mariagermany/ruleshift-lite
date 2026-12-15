"""Three checks of the local RuleShift guide and the underlying workflow."""
import os
from pathlib import Path
import unittest
from playwright.sync_api import sync_playwright


class GuidedDemo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"]
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.page = self.browser.new_page(viewport={"width": 390, "height": 820})
        self.addCleanup(self.page.close)
        self.page.set_default_timeout(3500)
        self.requests = []
        self.errors = []
        self.page.on("request", lambda req: self.requests.append(req.url)
                     if req.url.startswith(("http://", "https://")) else None)
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        html = Path(os.environ.get("RULESHIFT_HTML", Path(__file__).with_name("index.html")))
        self.page.goto(html.resolve().as_uri())

    def tearDown(self):
        self.assertEqual(self.requests, [])
        self.assertEqual(self.errors, [])

    def snapshot(self):
        return self.page.evaluate("JSON.parse(localStorage.getItem('ruleshift_shift_preview_v1'))")

    def analyze(self):
        self.page.get_by_role("button", name="Найти затронутые инструкции", exact=True).click()
        return self.page.locator(".change-card").first

    def test_guided_known_policy_change(self):
        guide = self.page.locator("#guided-demo")
        self.assertFalse(guide.locator("ol").is_visible())
        guide.locator("summary").click()
        self.assertTrue(guide.locator("ol").is_visible())
        self.assertEqual(guide.locator("li").count(), 3)
        self.assertEqual(self.snapshot()["runs"], [])  # Opening the guide is read-only.
        card = self.analyze()
        card.locator(".passport summary").click()
        card.get_by_role("button", name="Подставить учебные условия", exact=True).click()
        panel = card.locator(".case-panel")
        panel.locator("summary").click()
        before_snapshot = self.snapshot()
        for action, verdict, limit, edition in (
            ("До перехода", "Можно предложить самостоятельную отмену", "60 минут", "«Было»"),
            ("После перехода", "Нельзя обещать самостоятельную отмену", "30 минут", "«Стало»"),
        ):
            panel.get_by_role("button", name=action, exact=True).click()
            result = panel.locator("[data-case-result]").inner_text()
            for term in (verdict, limit, edition, "45 мин", "редакция 2"):
                self.assertIn(term, result)
        self.assertEqual(self.snapshot(), before_snapshot)  # Example decisions aren't stored.

    def test_incomplete_transition_prompts_and_disables_copy(self):
        card = self.analyze()
        card.locator(".passport summary").click()
        card.get_by_role("button", name="Подставить учебные условия", exact=True).click()
        card.locator("textarea[name=transition]").fill("")
        card.get_by_role("button", name="Сохранить условия", exact=True).click()
        panel = card.locator(".case-panel")
        panel.locator("summary").click()
        self.assertIn("не указан переходный порядок", panel.inner_text())
        self.assertEqual(panel.locator("[data-case-form]").count(), 0)
        card.get_by_role("button", name="Подготовить сообщение для смены", exact=True).click()
        self.assertIn("Требуется уточнение.", self.page.locator("#shift-text").input_value())
        self.assertTrue(self.page.locator("#shift-copy").is_disabled())

    def test_repeat_keeps_one_run_and_preserves_review(self):
        card = self.analyze()
        self.assertEqual(len(self.snapshot()["runs"]), 1)
        card.get_by_role("button", name="Устарело", exact=True).first.click()
        previous = self.snapshot()
        self.analyze()
        self.assertEqual(self.snapshot(), previous)
        self.assertIn("Новый запуск не создан", self.page.locator("#notice").inner_text())
        self.page.reload()
        self.analyze()
        self.assertEqual(self.snapshot(), previous)
        self.assertEqual(sum(e["type"] == "analysis_completed" for e in previous["events"]), 1)

        self.page.locator("#new-policy").fill(
            self.page.locator("#new-policy").input_value().replace("30 минут", "25 минут")
        )
        self.analyze()
        self.assertEqual(len(self.snapshot()["runs"]), 2)
        self.assertEqual(self.snapshot()["runs"][1], previous["runs"][0])

        # Same text against a genuinely changed document set is not a duplicate.
        self.page.locator("[data-view=documents]").click()
        self.page.locator("#doc-title").fill("Учебный FAQ о сроке отмены")
        self.page.locator("#doc-body").fill("Вымышленный шаблон: отмена заказа в течение 60 минут.")
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.page.locator("#add-document").click()
        self.page.locator("[data-view=analysis]").click()
        self.analyze()
        self.assertEqual(len(self.snapshot()["runs"]), 3)
        self.assertEqual(sum(e["type"] == "analysis_completed" for e in self.snapshot()["events"]), 3)
