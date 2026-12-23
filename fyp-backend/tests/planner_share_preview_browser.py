"""Short sharing URL browser regression. Uses synthetic credentials, never production links."""
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
from planner_dashboard_browser import ROOT, Handler, fixture, day

class StaticHandler(Handler):
    def translate_path(self, path):
        # The Nest app serves both public-root paths and /public/*.
        if path.startswith("/public/"):
            path = path[len("/public"):]
        if path.split("?")[0] in ("/p/v","/p/e","/p/i"):
            path += ".html"
        return super().translate_path(path)

def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticHandler, directory=ROOT))
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    old_url = origin + "/public/planner-ui/index.html"
    event_id, viewer, editor, invite = "a"*24, "V"*32, "E"*32, "I"*32
    plan = fixture(event_id, "Private sample wedding", day(5))
    plan["guests"] = [dict(id="guest-1", name="Private Guest",phone="03001234567",
                           group="Family",status="Pending",notes="Private notes",invite=invite)]
    plan["share"] = {"viewer":viewer, "editor":editor}
    requests = []
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None,args=["--no-sandbox"])
            page=browser.new_page(viewport={"width":390,"height":844})
            page.add_init_script("window.open=url=>{window.capturedShare=url;return {};}")
            errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            def api(route):
                req=route.request
                path=req.url.split("/event-planner",1)[1]
                key=req.headers.get("x-planner-link","")
                requests.append((req.method,path,key))
                if path=="":
                    return route.fulfill(json={"plans":[plan],"orders":[]})
                if path=="/owned/"+event_id:
                    return route.fulfill(json=plan)
                if path=="/shared/"+event_id:
                    if key not in (viewer,editor):
                        return route.fulfill(status=404,json={"message":"Guest list not found"})
                    return route.fulfill(json={"name":plan["event"]["name"],"revision":0,
                         "role":"viewer" if key==viewer else "editor","guests":[{k:v for k,v in plan["guests"][0].items() if k!="invite"}]})
                if path=="/invitation" and key==invite:
                    if req.method=="POST":
                        plan["guests"][0]["status"]=req.post_data_json["status"]
                    return route.fulfill(json={"guest":"Private Guest","event":plan["event"],
                        "card":plan["card"],"status":plan["guests"][0]["status"]})
                return route.fulfill(status=404,json={"message":"Invalid link"})
            page.route("**/event-planner**",api)
            page.goto(old_url)
            page.evaluate("window.startWenciaPlanner('sample-session')")
            expect(page.locator(".dashboard-hero h2")).to_have_text("Private sample wedding")
            page.locator(".tile").filter(has_text="Guest List").click()
            page.get_by_role("button",name="Share list").click()
            for role,code,key in [("viewer","v",viewer),("editor","e",editor)]:
                section=page.locator("#share-"+role)
                section.get_by_role("button",name="Show link").click()
                address=section.locator("input").input_value()
                assert address==f"{origin}/p/{code}#{event_id}.{key}"
                assert len(address)<len(old_url+"#list="+event_id+"&key="+key)
                section.get_by_role("button",name="Share on WhatsApp").click()
                page.wait_for_function("(code)=>decodeURIComponent(window.capturedShare||'').includes('/p/'+code)",arg=code)
                from urllib.parse import unquote
                assert address in unquote(page.evaluate("window.capturedShare"))
                # Preview HTML is public and contains no actual event name, credentials, or private information.
                response=page.request.get(address.split("#")[0])
                html=response.text()
                for secret in [event_id,key,"Private sample wedding","Private Guest","Private notes","03001234567"]:
                    assert secret not in html
            # Invitation sharing uses the same shorter URL on its usual WhatsApp path.
            page.locator(".guest-table-row .planner-more-button").click()
            page.get_by_role("button",name="WhatsApp invitation").click()
            page.wait_for_function("decodeURIComponent(window.capturedShare||'').includes('/p/i')")
            assert origin+"/p/i#"+invite in unquote(page.evaluate("window.capturedShare"))
            for code,key,expected in [("v",viewer,"View-only access"),("e",editor,"Editor access"),("e",viewer,"View-only access")]:
                page.goto(f"{origin}/p/{code}#{event_id}.{key}")
                expect(page.locator("#content")).to_contain_text(expected)
                assert requests[-1]==("GET","/shared/"+event_id,key)
            # Old fragment links remain functional.
            page.goto(old_url+"#list="+event_id+"&key="+viewer)
            expect(page.locator("#content")).to_contain_text("View-only access")
            page.goto(origin+"/p/i#"+invite)
            expect(page.locator("#title")).to_have_text("Invitation")
            page.get_by_role("button",name="I’m coming").click()
            expect(page.locator("#content")).to_contain_text("Your RSVP: Confirmed")
            page.goto(old_url+"#invite="+invite)
            expect(page.locator("#content")).to_contain_text("Your RSVP: Confirmed")
            before=len(requests)
            page.goto(origin+"/p/e#broken")
            expect(page.locator("#content")).to_contain_text("This sharing link is incomplete")
            page.evaluate("window.startWenciaPlanner('unexpected-session')")
            assert len(requests)==before
            assert not errors,errors
            print("PASS: generated short viewer/editor/invitation URLs, crawler privacy, WhatsApp payloads, legacy links, role enforcement, RSVP, invalid link handling")
            browser.close()
    finally:
        server.shutdown()

if __name__=="__main__":
    main()
