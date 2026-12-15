"""Browser regression for the existing Planner UI, using synthetic API fixtures.
Run: python -m pip install playwright; python -m playwright install chromium
     python fyp-backend/tests/planner_dashboard_browser.py
Set CHROMIUM_PATH to use an installed Chromium binary instead.
No production data, credentials, or external API requests are used.
"""
import os
from datetime import date, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1] / "public"
TODAY = date.today()
def day(offset):
    return (TODAY + timedelta(days=offset)).isoformat()

def fixture(key, name, event_date, total=None):
    event = dict(name=name, date=event_date, time="19:00", venue="Islamabad", currency="PKR")
    if total is not None:
        event["totalGuests"] = total
    return dict(_id=key, event=event, revision=0, guests=[], tasks=[], budget=0,
                expenses=[], limits={}, share={}, card=dict(host="", template="Shaadi",
                    language="en", color="#780c60", font="serif", photo="", message=""))

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=ROOT))
    Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/planner-ui/index.html"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None,
                                        args=["--no-sandbox"])
            context = browser.new_context(viewport={"width":390,"height":844}, timezone_id="UTC")
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            plans = { "a":fixture("a","Ayesha's Wedding",day(11),150),
                      "b":fixture("b","Birthday",day(-2),0),
                      "c":fixture("c","Today",day(0)) }
            plans["a"]["tasks"] = [
                dict(id="task-done",title="Completed task",date=day(-3),done=True),
                dict(id="task-late",title="Pay deposit",date=day(-1),done=False),
                dict(id="task-future",title="Send invitations",date=day(3),done=False),
                dict(id="task-undated",title="Choose flowers",date="",done=False)]
            plans["c"]["guests"] = [dict(id="guest-one", name="Guest", phone="03005551234",email="",
                                        group="Family",status="Pending",notes="")]
            orders = [{"_id":"order-1","eventName":"Booked event"}]
            requests = []
            fail_list = False
            fail_switch = False
            def api(route):
                nonlocal fail_list
                req = route.request
                path = req.url.split("/event-planner",1)[1]
                requests.append((req.method,path))
                if path == "" and req.method == "GET":
                    if fail_list:
                        fail_list = False
                        return route.fulfill(status=503,json={"message":"Service unavailable"})
                    return route.fulfill(json={"plans":list(plans.values()),"orders":orders})
                if path == "" and req.method == "POST":
                    data = req.post_data_json
                    if "orderId" in data:
                        row=fixture("linked","Booked event",day(5),25)
                        row["orderId"]=data["orderId"]
                    else:
                        row=fixture("new",data["name"],data["date"],data["totalGuests"])
                        row["event"].update(time=data["time"],venue=data["venue"])
                    plans[row["_id"]]=row
                    return route.fulfill(json=row)
                if path.startswith("/owned/"):
                    key=path.split("/")[-1]
                    if fail_switch and key=="b":
                        return route.fulfill(status=503,json={"message":"Could not load event"})
                    if req.method == "PATCH":
                        data=req.post_data_json
                        assert data.pop("revision")==plans[key]["revision"]
                        plans[key].update(data)
                        plans[key]["revision"]+=1
                    return route.fulfill(json=plans[key])
                if path.startswith("/shared/"):
                    return route.fulfill(json={"name":"Shared guest list","role":"viewer","guests":[],
                                              "revision":0})
                return route.fulfill(status=404,json={"message":"Unexpected endpoint"})
            page.route("**/event-planner**",api)
            def start():
                page.goto(url)
                page.evaluate("window.startWenciaPlanner('synthetic-test-session')")
            def ready():
                expect(page.locator("#content")).not_to_have_attribute("inert","")
            start()
            expect(page.locator(".dashboard-hero h2")).to_have_text("Ayesha's Wedding")
            ready()
            expect(page.locator(".dashboard-metric strong")).to_have_text(["11","150","25%"])
            expect(page.locator(".dashboard-task-title")).to_have_text(["Pay deposit","Send invitations","Choose flowers"])
            expect(page.locator(".overdue")).to_contain_text("Overdue")
            expect(page.locator(".tile")).to_have_count(6)
            # Verify all six navigation targets use internal back without visible arrows.
            for name in ["Guest List","Invitation Cards","Budget","Checklist","Vendors","Event Details"]:
                page.get_by_role("button",name=name,exact=False).filter(has=page.locator(".glyph")).click()
                expect(page.locator("#title")).to_have_text(name)
                ready()
                expect(page.get_by_role("button",name="Back to Planner")).to_have_count(0)
                assert page.evaluate("window.plannerBack()")
                expect(page.locator("#title")).to_have_text("My Planner")
            page.get_by_role("button",name="View checklist").click()
            page.locator(".list-row").filter(has_text="Send invitations").get_by_role("checkbox").check()
            expect(page.locator("#status")).to_contain_text("Saved")
            ready()
            assert page.evaluate("window.plannerBack()")
            expect(page.locator(".dashboard-metric strong")).to_have_text(["11","150","50%"])
            assert len([r for r in requests if r==("PATCH","/owned/a")])==1
            # Failed switching must keep the original event, then retry can switch.
            fail_switch=True
            page.locator("select[name=activeEvent]").select_option("b")
            expect(page.locator("#status")).to_contain_text("Could not load event")
            expect(page.locator(".dashboard-hero h2")).to_have_text("Ayesha's Wedding")
            ready()
            fail_switch=False
            page.locator("select[name=activeEvent]").select_option("b")
            expect(page.locator(".dashboard-hero h2")).to_have_text("Birthday")
            expect(page.locator(".dashboard-metric strong")).to_have_text(["Past","0","—"])
            expect(page.locator(".dashboard-task-title")).to_have_count(0)
            page.locator("select[name=activeEvent]").select_option("c")
            expect(page.locator(".dashboard-hero h2")).to_have_text("Today")
            expect(page.locator(".dashboard-metric strong")).to_have_text(["0","1","—"])
            expect(page.locator(".dashboard-metric").nth(1)).to_contain_text("Guests listed")
            # Booking-backed selection calls existing POST once and uses its response.
            page.locator("select[name=activeEvent]").select_option("order-1")
            expect(page.locator(".dashboard-hero h2")).to_have_text("Booked event")
            expect(page.locator("select[name=activeEvent]")).to_have_value("linked")
            expect(page.locator("select[name=activeEvent] option[value=order-1]")).to_have_count(0)
            assert len([r for r in requests if r==("POST","")])==1
            # Check mobile widths and a desktop viewport, no horizontal page overflow.
            page.locator("select[name=activeEvent]").select_option("a")
            expect(page.locator(".dashboard-hero h2")).to_have_text("Ayesha's Wedding")
            for width in [320,390,768,1280]:
                page.set_viewport_size({"width":width,"height":900})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
                if width==390 and os.environ.get("PLANNER_SCREENSHOT"):
                    page.screenshot(path=os.environ["PLANNER_SCREENSHOT"],full_page=True)
            # Empty and initial load error/retry.
            plans.clear()
            orders.clear()
            fail_list=True
            start()
            expect(page.get_by_role("button",name="Try again")).to_be_visible()
            page.get_by_role("button",name="Try again").click()
            expect(page.locator(".dashboard-empty")).to_contain_text("Plan your next event")
            page.get_by_role("button",name="+ New event").click()
            form=page.locator(".create-event-panel form")
            expect(form.get_by_role("button",name="Create plan")).to_be_disabled()
            form.locator("[name=name]").fill("New test event")
            form.locator("[name=date]").fill(day(20))
            form.get_by_role("button",name="Time",exact=True).click()
            page.get_by_role("button",name="Set time").click()
            form.locator("[name=venue]").fill("Test venue")
            form.locator("[name=totalGuests]").fill("40")
            form.get_by_role("button",name="Create plan").click()
            expect(page.locator(".dashboard-hero h2")).to_have_text("New test event")
            expect(page.locator(".dashboard-metric strong")).to_have_text(["20","40","—"])
            assert len([r for r in requests if r==("POST","")])==2
            # Public shared page must not show the owner's dashboard or private metrics.
            page.goto(url+"#list=shared-test&key=viewer-test")
            expect(page.locator("#title")).to_have_text("Shared guest list")
            expect(page.locator(".planner-home")).to_have_count(0)
            assert not errors, errors
            print("PASS: dashboard data, 6 routes, task progress, failure/recovery, event switching, booking plan, 4 viewport sizes, empty state, new event, shared view")
            browser.close()
    finally:
        server.shutdown()

if __name__ == "__main__":
    main()
