import os, unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

class RuleShiftBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p = sync_playwright().start()
        cls.browser = cls.p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.p.stop()
    def setUp(self):
        self.page = self.browser.new_page()
        self.errors = []
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.on("dialog", lambda dialog: dialog.accept())
        self.page.goto(Path(os.environ.get("RULESHIFT_HTML", "index.html")).resolve().as_uri())
    def tearDown(self):
        self.page.close()
    def test_demo_from_analysis_to_shift_draft_after_reload(self):
        p=self.page
        p.locator("#analyze").click()
        self.assertEqual(p.locator(".finding").count(), 3)
        p.locator(".passport summary").click()
        p.get_by_role("button",name="Подставить учебные условия").click()
        for card in p.locator(".finding").all():
            final = card.get_by_role("button", name="Устарело", exact=True)
            old = card.get_by_role("button", name="Подтвердить находку", exact=True)
            if "Проверьте время оплаты" in card.inner_text():
                final = card.get_by_role("button", name="Связано, но менять не нужно", exact=True)
            (final if final.count() else old).click()
        p.reload()
        p.get_by_role("button",name="Подготовить сообщение для смены").click(timeout=1800)
        t = p.locator("#shift-text").input_value()
        self.assertIn("30 минут",t)
        self.assertIn("FAQ: как отменить заказ",t)
        self.assertIn("Шаблон: отмена заказа",t)
        self.assertNotIn("Инструкция: отмена оплаченного заказа",t)
        self.assertEqual(self.errors,[])
    def test_failed_save_does_not_create_analysis(self):
        p=self.page
        p.locator('[data-view="about"]').click()
        p.locator('#simulate-failure').check()
        p.locator('[data-view="analysis"]').click()
        p.locator('#analyze').click()
        self.assertIn("Изменения не сохранены",p.locator('#notice').inner_text())
        self.assertTrue(p.locator('#results').is_hidden())
        p.reload()
        self.assertTrue(p.locator('#results').is_hidden())
        self.assertEqual(self.errors,[])
