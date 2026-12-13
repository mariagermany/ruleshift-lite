"""Run with Python 3.12 + Playwright: python -m unittest -v ux_test.py."""
import os
from pathlib import Path
import unittest
from playwright.sync_api import sync_playwright
from passport_test import fill_passport

class RuleShiftUX(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = sync_playwright().start()
        cls.browser = cls.engine.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.engine.stop()

    def setUp(self):
        self.page = self.browser.new_page(viewport={"width": 390, "height": 844})
        self.addCleanup(self.page.close)
        path = Path(os.environ.get("RULESHIFT_HTML", Path(__file__).with_name("index.html")))
        self.page.goto(path.resolve().as_uri())
        self.page.set_default_timeout(2500)

    def analyze(self):
        self.page.locator("#analyze").click()
        self.page.locator("#results").wait_for(state="visible")
        return self.page.locator(".change-card")

    def test_mobile_sees_evidence_decision_then_draft_in_same_card(self):
        p=self.page
        cards=self.analyze()
        self.assertEqual(cards.count(),1)
        card=cards.first
        self.assertEqual(card.locator(".finding").count(),3)
        self.assertIn("0 из 3",card.locator(".review-progress").inner_text())
        action=card.get_by_role("button",name="Подготовить сообщение для смены")
        self.assertTrue(action.evaluate("(el) => !!(el.compareDocumentPosition(el.closest('.change-card').querySelector('.finding')) & Node.DOCUMENT_POSITION_PRECEDING)"))
        for width in (320,390):
            p.set_viewport_size({"width":width,"height":844})
            self.assertTrue(p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))
            self.assertGreaterEqual(action.bounding_box()["height"],44)
            self.assertGreaterEqual(card.get_by_role("button",name="Устарело",exact=True).first.bounding_box()["height"],44)

    def test_decision_retains_focus_and_escape_returns_to_draft_opener(self):
        p=self.page
        self.analyze()
        decision=p.locator(".finding").first.get_by_role("button",name="Устарело",exact=True)
        decision.focus()
        p.keyboard.press("Enter")
        self.assertTrue(decision.evaluate("el => document.activeElement===el"))
        self.assertEqual(decision.get_attribute("aria-pressed"),"true")
        self.assertIn("1 из 3",p.locator(".review-progress").inner_text())
        opener=p.get_by_role("button",name="Подготовить сообщение для смены")
        opener.focus()
        p.keyboard.press("Enter")
        self.assertTrue(p.locator("#shift-draft").evaluate("el => el.matches(':modal')"))
        self.assertTrue(p.locator("#shift-title").evaluate("el => document.activeElement===el"))
        p.keyboard.press("Escape")
        self.assertTrue(p.locator("#shift-draft").is_hidden())
        self.assertTrue(opener.evaluate("el => document.activeElement===el"))

    def test_draft_opens_for_the_selected_change_with_its_confirmed_docs_only(self):
        p=self.page
        old=p.locator("#old-policy").input_value()
        first,second=old.splitlines()
        updated_first=first.replace("60","30")
        updated_second=second.replace("Мои заказы","Доставка")
        p.locator("#new-policy").fill(updated_first+"\n"+updated_second)
        cards=self.analyze()
        self.assertEqual(cards.count(),2)
        cards.nth(0).get_by_role("button",name="Устарело",exact=True).first.click()
        first_name=cards.nth(0).locator(".finding h4").first.inner_text()
        self.assertIn("FAQ: где мой заказ",cards.nth(1).inner_text())
        fill_passport(cards.nth(1),scope="Проверка доставки")
        opener=cards.nth(1).get_by_role("button",name="Подготовить сообщение для смены")
        opener.click()
        self.assertIn(updated_second,p.locator("#shift-text").input_value())
        self.assertNotIn(updated_first,p.locator("#shift-text").input_value())
        self.assertNotIn(first_name,p.locator("#shift-text").input_value())
        p.get_by_role("button",name="Закрыть черновик").click()
        self.assertTrue(opener.evaluate("el => document.activeElement===el"))

    def test_mobile_status_banner_does_not_obscure_the_old_rule(self):
        self.analyze()
        label=self.page.locator(".shift-diff strong").first
        self.assertTrue(label.evaluate("""el => {
            el.closest(".shift-diff").scrollIntoView({behavior:"instant",block:"start"});
            const r=el.getBoundingClientRect();
            const top=document.elementFromPoint(r.left+2,r.top+r.height/2);
            return !!top && (top===el || el.contains(top));
        }"""))

