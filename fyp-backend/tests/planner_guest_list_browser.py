"""Guest List browser regressions with synthetic API fixtures, no production data.
Run: python -m pip install playwright; python -m playwright install chromium
     python fyp-backend/tests/planner_guest_list_browser.py
Optional: CHROMIUM_PATH and PLANNER_GUEST_SCREENSHOT.
"""
import io
import os
import zipfile
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright, expect
from planner_dashboard_browser import ROOT, Handler, fixture, day

def guest(key, name, phone, **values):
    return dict(id=key,name=name,phone=phone,group="Family",status="Pending",notes="",**values)

def main():
    server = ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT))
    Thread(target=server.serve_forever,daemon=True).start()
    url=f"http://127.0.0.1:{server.server_port}/planner-ui/index.html"
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None,args=["--no-sandbox"])
            context=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,accept_downloads=True)
            # Capture external sharing and print locally; never send a real message.
            context.add_init_script("""window.open=(url)=>{window.capturedShare=url;return {};};
              window.print=()=>{window.capturedPrint=document.querySelector('#planner-print')?.textContent;};""")
            page=context.new_page()
            errors=[]
            page.on("pageerror",lambda err: (errors.append(str(err)),print("PAGE ERROR:",err,flush=True)))
            plans={"a":fixture("a","Wedding",day(1),150),"b":fixture("b","Birthday",day(3),20)}
            plans["a"]["guests"]=[
                guest("legacy","Ayesha Khan","03001234567",email="legacy@example.invalid"),
                guest("second","Sara Ahmed","03005551234",attendees=2,checkedIn=1),
            ]
            requests=[]
            def api(route):
                req=route.request
                path=req.url.split("/event-planner",1)[1]
                requests.append((req.method,path,req.post_data_json if req.method in ("POST","PATCH") else None))
                if path=="" and req.method=="GET":
                    return route.fulfill(json={"plans":list(plans.values()),"orders":[]})
                if path=="/owned/a/invitations":
                    body=req.post_data_json
                    assert body["revision"]==plans["a"]["revision"]
                    for row in plans["a"]["guests"]:
                        if row["id"] in body["guestIds"]:
                            row.setdefault("invite", __import__('hashlib').sha256(row["id"].encode()).hexdigest()[:32])
                    plans["a"]["revision"]+=1
                    return route.fulfill(json=plans["a"])
                if path.startswith("/owned/") and path.endswith("/share"):
                    body=req.post_data_json
                    row=plans["a"]
                    assert body["revision"]==row["revision"]
                    if body.get("revoke"):
                        row["share"].pop(body["role"],None)
                    else:
                        row["share"][body["role"]]="viewer-token"
                    row["revision"]+=1
                    return route.fulfill(json=row)
                if path.startswith("/owned/") or path.startswith("/shared/"):
                    shared=path.startswith("/shared/")
                    key="a" if shared else path.split("/")[-1]
                    row=plans[key]
                    if req.method=="PATCH":
                        body=req.post_data_json
                        assert body.pop("revision")==row["revision"]
                        assert set(body)=={"guests"} and all("email" not in g and "invite" not in g for g in body["guests"])
                        old={g["id"]:g for g in row["guests"]}
                        for g in body["guests"]:
                            if "invite" in old.get(g["id"],{}):
                                g["invite"]=old[g["id"]]["invite"]
                        row.update(body)
                        row["revision"]+=1
                    if shared:
                        role="editor" if req.headers.get("x-planner-link")=="editor-token" else "viewer"
                        result={"name":row["event"]["name"],"role":role,"revision":row["revision"],
                                "guests":[{k:v for k,v in g.items() if k not in ("email","invite")} for g in row["guests"]]}
                        return route.fulfill(json=result)
                    return route.fulfill(json=row)
                return route.fulfill(status=404,json={"message":"Unexpected endpoint"})
            page.route("**/event-planner**",api)
            def ready():
                expect(page.locator("#content")).not_to_have_attribute("inert","")
            def guest_count(n):
                expect(page.locator(".guest-table-row")).to_have_count(n)
                ready()
            def add(name,phone,group=None,attendees=None):
                page.get_by_role("button",name="+ Add guest",exact=True).click()
                editor=page.locator(".guest-editor")
                editor.locator("[name=name]").fill(name)
                editor.locator("[name=phone]").fill(phone)
                if group:
                    editor.locator("[name=group]").select_option("")
                    editor.locator("[name=newGroup]").fill(group)
                if attendees:
                    editor.locator("[name=attendees]").fill(str(attendees))
                editor.get_by_role("button",name="Save guest").click()
            def more():
                page.locator(".guest-more summary").click()
            page.goto(url)
            page.evaluate("window.startWenciaPlanner('test-only')")
            expect(page.locator(".dashboard-hero h2")).to_have_text("Wedding")
            ready()
            page.locator(".tile").filter(has_text="Guest List").click()
            guest_count(2)
            expect(page.locator(".guest-metric strong")).to_have_text(["2","0","2","0"])
            expect(page.locator(".guest-list-page")).not_to_contain_text("legacy@example.invalid")
            expect(page.locator(".guest-current-event")).to_contain_text("Wedding")
            expect(page.locator(".guest-current-event")).not_to_contain_text("Total guests")
            expect(page.locator("select[name=activeEvent]")).to_have_count(0)
            expect(page.locator(".guest-summary-foot")).to_contain_text("Total attendees: 3")
            assert page.locator("[name=search]").evaluate("(f)=>parseFloat(getComputedStyle(f).fontSize)")>=16
            assert page.locator("[name=filterGroup]").evaluate("(f)=>parseFloat(getComputedStyle(f).fontSize)")>=16

            add("Ali Hassan","03009998888","Neighbours",3)
            guest_count(3)
            expect(page.locator(".guest-metric strong")).to_have_text(["3","0","3","0"])
            assert plans["a"]["guests"][-1]["group"]=="Neighbours"
            expect(page.locator(".guest-summary-foot")).to_contain_text("Total attendees: 6")
            row=page.locator(".guest-table-row").filter(has_text="Ayesha Khan")
            expect(row.locator(".guest-table-phone")).to_have_text("03001234567")
            expect(row.locator(".guest-note")).to_have_text("—")
            scroll=page.locator(".guest-table-scroll")
            assert scroll.evaluate("(e)=>e.scrollWidth>e.clientWidth")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            scroll.evaluate("(e)=>e.scrollLeft=e.scrollWidth")
            assert scroll.evaluate("(e)=>e.scrollLeft>0")
            assert row.locator(".guest-call").evaluate("(a)=>Math.abs(a.getBoundingClientRect().top-a.parentElement.querySelector('.planner-more-button').getBoundingClientRect().top)<2")

            # Semantic table and per-guest international dialer links.
            expect(page.get_by_role("table",name="Guest List")).to_be_visible()
            expect(page.get_by_role("columnheader")).to_have_text(["Name","Phone number","Group","Attendees","RSVP","Notes","Actions"])
            call=page.get_by_role("link",name="Call Ayesha Khan")
            expect(call).to_have_attribute("href","tel:+923001234567")
            page.evaluate("window.callMessages=[];window.ReactNativeWebView={postMessage:m=>window.callMessages.push(JSON.parse(m))}")
            call.click()
            assert page.evaluate("window.callMessages")==[{"type":"call-guest","phone":"+923001234567"}]
            page.evaluate("delete window.ReactNativeWebView")
            count=len(requests)
            page.get_by_role("button",name="+ Add guest",exact=True).click()
            editor=page.locator(".guest-editor")
            expect(editor.locator("[name=phone]")).to_be_enabled()
            expect(editor.locator("[name=phone]")).to_have_attribute("placeholder","Enter phone number")
            expect(editor.locator(".guest-country-options, .guest-phone-prefix, [name=phoneCountry], #guest-phone-hint")).to_have_count(0)
            expect(editor).not_to_contain_text("Pakistan")
            expect(editor).not_to_contain_text("United States")
            assert editor.locator("input:not([type=hidden]),select,textarea").evaluate_all("(fields)=>fields.every(f=>parseFloat(getComputedStyle(f).fontSize)>=16)")

            editor.locator("[name=name]").fill("Invalid number")
            for invalid in ("", "0300", "+44 7700 900123", "1235550123"):
                editor.locator("[name=phone]").fill(invalid)
                editor.get_by_role("button",name="Save guest").click()
                assert not editor.locator("[name=phone]").evaluate("(field)=>field.validity.valid")
                assert len(requests)==count
            # Switch countries by typing only; the complete number stays visible.
            for valid in ("4155550123", "03001234567", "+923001234567",
                          "2125550123", "(214) 555-0123", "+1 (415) 555-0123"):
                editor.locator("[name=phone]").fill(valid)
                assert editor.locator("[name=phone]").evaluate("(field)=>field.validity.valid")
                expect(editor.locator("[name=phone]")).to_have_value(valid)
            editor.locator("[name=name]").fill("US guest")
            editor.locator("[name=phone]").fill("+1 (415) 555-0123")
            editor.get_by_role("button",name="Save guest").click()
            guest_count(4)
            assert plans["a"]["guests"][-1]["phone"]=="+14155550123"
            expect(page.get_by_role("link",name="Call US guest")).to_have_attribute("href","tel:+14155550123")
            page.get_by_role("button",name="Edit US guest").click()
            expect(page.locator(".guest-editor [name=phone]")).to_have_value("+14155550123")
            page.locator(".guest-editor").get_by_role("button",name="Cancel").click()
            page.locator(".guest-table-row").filter(has_text="US guest").locator(".planner-more-button").click()
            page.once("dialog",lambda dialog:dialog.accept())
            page.get_by_role("button",name="Remove guest").click()
            guest_count(3)
            # Duplicate across number spellings rejected without fetching/saving.
            count=len(requests)
            add("Duplicate","+92 300 9998888")
            expect(page.locator("#status")).to_contain_text("Duplicate contact number")
            assert len(requests)==count
            page.locator(".guest-editor").get_by_role("button",name="Cancel").click()
            # Search, group filters, RSVP and check-in.
            page.locator("[name=search]").fill("Ali")
            guest_count(1)
            page.get_by_role("button",name="Edit Ali Hassan").click()
            editor=page.locator(".guest-editor")
            editor.locator("[name=status]").select_option("Confirmed")
            editor.locator("[name=checkedIn]").fill("2")
            editor.get_by_role("button",name="Save guest").click()
            expect(page.locator(".guest-table-row")).to_contain_text("2 checked in")
            expect(page.locator(".guest-metric strong")).to_have_text(["3","1","2","0"])
            ready()
            page.locator(".guest-table-row .planner-more-button").click()
            page.get_by_role("button",name="Check in all").click()
            expect(page.locator(".guest-table-row")).to_contain_text("3 checked in")
            page.locator("[name=search]").fill("")
            page.locator("[name=filterGroup]").select_option("Neighbours")
            guest_count(1)
            page.locator("[name=filterGroup]").select_option("")
            page.get_by_role("button",name="Confirmed",exact=True).click()
            guest_count(1)
            page.get_by_role("button",name="All",exact=True).click()
            guest_count(3)
            # Bulk paste and existing CSV importer: email column ignored.
            more()
            page.get_by_role("button",name="Add multiple guests").click()
            page.locator("[name=guestLines]").fill("Fatima,03001112222,Friends,2\nUsman,03001113333,Friends,1")
            page.get_by_role("button",name="Add guests",exact=True).click()
            guest_count(5)
            more()
            page.locator(".guest-import input").set_input_files({"name":"guests.csv","mimeType":"text/csv","buffer":b"Name,Phone,Email,Group,Attendees,RSVP,Checked in\nImported,03002223333,ignore@example.invalid,Work,2,Confirmed,1"})
            guest_count(6)
            assert plans["a"]["guests"][-1]["attendees"]==2 and plans["a"]["guests"][-1]["checkedIn"]==1
            # Export actual XLSX, inspect XML and import it to other event.
            more()
            with page.expect_download() as download:
                page.get_by_role("button",name="Export Excel").click()
            file=download.value.path()
            data=Path(file).read_bytes()
            with zipfile.ZipFile(io.BytesIO(data)) as excel:
                sheet=excel.read("xl/worksheets/sheet1.xml").decode()
                assert "Email" not in sheet and "example.invalid" not in sheet and "Checked in" in sheet
            more()
            page.get_by_role("button",name="Export PDF").click()
            expect(page.locator("#content")).not_to_have_attribute("inert","")
            printed=page.evaluate("window.capturedPrint")
            assert "Checked in" in printed and "Email" not in printed and "example.invalid" not in printed
            # Select guests, generate links, share a single personalized link and keep others private.
            more()
            page.get_by_role("button",name="Select guests",exact=True).click()
            page.get_by_role("checkbox",name="Select Ayesha Khan").check()
            page.get_by_role("checkbox",name="Select Ali Hassan").check()
            page.get_by_role("button",name="Prepare invitations").click()
            expect(page.locator(".guest-invite-row")).to_have_count(2)
            ready()
            page.get_by_role("button",name="Share invitation for Ayesha Khan on WhatsApp").click()
            ready()
            share=page.evaluate("window.capturedShare")
            assert plans["a"]["guests"][0]["invite"] in share and plans["a"]["guests"][2]["invite"] not in share
            # Share UI creation and revocation use existing endpoints.
            page.get_by_role("button",name="Share list").click()
            page.get_by_role("button",name="Create view-only link").click()
            expect(page.locator("#share-viewer")).to_contain_text("Active")
            ready()
            page.locator("#share-viewer summary").click()
            page.get_by_role("button",name="Turn off link").click()
            expect(page.locator("#share-viewer")).to_contain_text("Off")
            ready()
            # Changing events clears the selected guest IDs and list data.
            for _ in range(4):
                if page.locator("#title").inner_text()=="My Planner":break
                assert page.evaluate("window.plannerBack()")
            expect(page.locator("#title")).to_have_text("My Planner")
            page.locator("select[name=activeEvent]").select_option("b")
            expect(page.locator(".dashboard-hero h2")).to_have_text("Birthday")
            ready()
            page.locator(".tile").filter(has_text="Guest List").click()
            guest_count(0)
            expect(page.locator(".guest-current-event")).to_contain_text("Birthday")
            expect(page.locator(".guest-metric strong")).to_have_text(["0","0","0","0"])
            expect(page.locator(".guest-summary-foot")).to_contain_text("Total attendees: 0")
            expect(page.locator(".guest-selection")).to_be_empty()
            more()
            page.locator(".guest-import input").set_input_files({"name":"guest-list.xlsx","mimeType":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","buffer":data})
            guest_count(6)
            assert len(plans["a"]["guests"])==6 and len(plans["b"]["guests"])==6
            expect(page.locator(".guest-metric strong")).to_have_text(["6","2","4","0"])
            expect(page.locator(".guest-summary-foot")).to_contain_text("Total attendees: 11")
            for width in [320,390,768,1280]:
                page.set_viewport_size({"width":width,"height":844})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),width
                if width<=390:
                    assert page.locator(".guest-table-scroll").evaluate("(e)=>e.scrollWidth>e.clientWidth"),width
                    assert page.evaluate("Math.abs(window.visualViewport.scale-1)<0.01"),width
                if width==390 and os.environ.get("PLANNER_GUEST_SCREENSHOT"):
                    page.screenshot(path=os.environ["PLANNER_GUEST_SCREENSHOT"],full_page=True)
            # Public view-only/editor access. Fragment changes reload automatically.
            page.goto(url+"#list=shared&key=viewer-token")
            expect(page.locator("#content")).to_contain_text("View-only access")
            guest_count(6)
            expect(page.get_by_role("button",name="+ Add guest")).to_have_count(0)
            expect(page.get_by_role("button",name="Share list")).to_have_count(0)
            expect(page.locator(".guest-table-actions .planner-more-button")).to_have_count(0)
            page.goto(url+"#list=shared&key=editor-token")
            expect(page.locator("#content")).to_contain_text("Editor access")
            guest_count(6)
            expect(page.get_by_role("button",name="+ Add guest")).to_be_visible()
            expect(page.get_by_role("button",name="Share list")).to_have_count(0)
            page.get_by_role("button",name="Edit Ayesha Khan").click()
            page.locator("[name=notes]").fill("Edited by guest-list editor")
            page.get_by_role("button",name="Save guest").click()
            expect(page.locator(".guest-table-row").filter(has_text="Ayesha Khan").locator(".guest-note")).to_have_text("Edited by guest-list editor")
            ready()
            page.locator(".guest-table-row").filter(has_text="Ayesha Khan").locator(".planner-more-button").click()
            page.once("dialog",lambda dialog:dialog.accept())
            page.get_by_role("button",name="Remove guest").click()
            guest_count(5)
            assert len(plans["a"]["guests"])==5 and len(plans["b"]["guests"])==6
            assert not errors,errors
            print("PASS: horizontal table, separate phone/notes, entry stats, current event, focus font size, PK/US validation, native call bridge, legacy defaults, email removal, custom group, duplicate rejection, RSVP/check-in, bulk paste, CSV/XLSX round-trip, PDF markup, personalized sharing, share/revoke, event isolation, responsive widths, viewer/editor, guest removal")
            browser.close()
    finally:
        server.shutdown()

if __name__=="__main__":
    main()
