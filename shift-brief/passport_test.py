"""Playwright functional checks of the change passport in narrow Chromium."""
import os
from pathlib import Path
import unittest
from playwright.sync_api import sync_playwright

def fill_passport(card, *, transition="Ранее оплаченные заказы: старый срок.", zone="UTC+08:00", scope="Оплаченные заказы", source="Регламент, редакция 2"):
    card.locator(".passport summary").click()
    card.get_by_role("textbox",name="Часовой пояс").fill(zone)
    card.locator("[name=effective]").fill("2026-12-14T09:00")
    card.locator("[name=scope]").fill(scope)
    card.locator("[name=transition]").fill(transition)
    card.locator("[name=source]").fill(source)
    card.get_by_role("button",name="Сохранить условия").click()

class PassportBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p=sync_playwright().start()
        cls.browser=cls.p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox"])
    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.p.stop()
    def setUp(self):
        self.errors=[]
        self.page=self.browser.new_page(viewport={"width":390,"height":844})
        self.addCleanup(self.page.close)
        self.page.set_default_timeout(2000)
        self.page.on("pageerror",lambda error: self.errors.append(str(error)))
        self.page.goto(Path(os.environ.get("RULESHIFT_HTML","index.html")).resolve().as_uri())
    def analyze(self):
        self.page.locator("#analyze").click()
        return self.page.locator(".change-card")
    def open_draft(self, card):
        card.get_by_role("button",name="Подготовить сообщение для смены").click()
        return self.page.locator("#shift-text").input_value()
    def test_unknown_does_not_offer_operational_text_or_copy(self):
        card=self.analyze().first
        text=self.open_draft(card)
        self.assertIn("Требуется уточнение",text)
        self.assertIn("переходный порядок",text)
        self.assertNotIn("30 минут",text)
        self.assertTrue(self.page.locator("#shift-copy").is_disabled())
        self.assertTrue(self.page.locator("#shift-text").evaluate("el => el.readOnly"))
        self.assertEqual(self.errors,[])
    def test_confirmed_demo_persists_and_names_transition(self):
        card=self.analyze().first
        card.locator(".passport summary").click()
        card.get_by_role("button",name="Подставить учебные условия").click()
        self.page.reload()
        self.assertIn("Условия указаны",card.locator(".passport summary").inner_text())
        text=self.open_draft(card)
        for value in ("14.12.2026 09:00 UTC+08:00","действует прежний срок 60 минут","30 минут","редакция 2"):
            self.assertIn(value,text)
        self.assertTrue(self.page.locator("#shift-copy").is_enabled())
        self.assertEqual(self.errors,[])
    def test_partial_and_invalid_offset_are_not_ready(self):
        card=self.analyze().first
        fill_passport(card,transition="Уточнить",zone="UTC+99:00")
        self.assertIn("Нужно уточнить",card.locator(".passport summary").inner_text())
        text=self.open_draft(card)
        self.assertIn("часовой пояс",text)
        self.assertIn("переходный порядок",text)
        self.assertTrue(self.page.locator("#shift-copy").is_disabled())
        self.assertEqual(self.errors,[])
    def test_narrow_and_independent_passports(self):
        p=self.page
        old=p.locator("#old-policy").input_value()
        a,b=old.splitlines()
        p.locator("#new-policy").fill(a.replace("60","30")+"\n"+b.replace("Мои заказы","Доставка"))
        cards=self.analyze()
        self.assertEqual(cards.count(),2)
        fill_passport(cards.nth(0),scope="Первая политика")
        for width in (320,390):
            p.set_viewport_size({"width":width,"height":844})
            self.assertTrue(p.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        self.assertIn("Условия указаны",cards.nth(0).locator(".passport summary").inner_text())
        self.assertIn("Нужно уточнить",cards.nth(1).locator(".passport summary").inner_text())
        self.assertNotIn("Первая политика",self.open_draft(cards.nth(1)))
        self.assertEqual(self.errors,[])
