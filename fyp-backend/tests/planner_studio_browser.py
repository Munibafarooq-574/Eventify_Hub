"""Invitation Studio workflow against synthetic Planner API; no production credentials."""
import os
import base64
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
from planner_dashboard_browser import ROOT, Handler, fixture, day

def main():
    server=ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT))
    Thread(target=server.serve_forever,daemon=True).start()
    origin=f"http://127.0.0.1:{server.server_port}"
    key="I"*32
    row=fixture("a","Ayesha & Ahmed",day(10),30)
    other=fixture("b","Birthday",day(12),20)
    row["guests"]=[dict(id="guest-one",name="Sara",phone="03005551234",group="Family",status="Pending",notes="")]
    def api(route):
        request=route.request
        path=request.url.split("/event-planner",1)[1]
        if path=="":
            return route.fulfill(json={"plans":[row,other],"orders":[]})
        if path=="/owned/b":
            if request.method=="PATCH":
                body=request.post_data_json
                assert body["revision"]==other["revision"]
                other.update({k:v for k,v in body.items() if k!="revision"})
                other["revision"]+=1
            return route.fulfill(json=other)
        if path=="/owned/a":
            if request.method=="PATCH":
                body=request.post_data_json
                assert body["revision"]==row["revision"]
                row.update({k:v for k,v in body.items() if k!="revision"})
                row["revision"]+=1
            return route.fulfill(json=row)
        if path=="/owned/a/invitations":
            assert request.post_data_json["guestIds"]==["guest-one"]
            row["guests"][0]["invite"]=key
            row["revision"]+=1
            return route.fulfill(json=row)
        if path=="/invitation":
            assert request.headers["x-planner-link"]==key
            card=dict(row["card"])
            if card.get("studio",{}).get("published"):
                card["studio"]={"version":1,"designs":[],"published":card["studio"]["published"]}
            if request.method=="POST":row["guests"][0]["status"]=request.post_data_json["status"]
            return route.fulfill(json={"event":row["event"],"card":card,"guest":"Sara","status":row["guests"][0]["status"]})
        return route.fulfill(status=404,json={"message":"unexpected "+path})
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None,args=["--no-sandbox"])
            ctx=browser.new_context(viewport={"width":390,"height":844},accept_downloads=True)
            ctx.route("**/event-planner**",api)
            # Map the existing /p/i and /public paths like the backend.
            ctx.route("**/p/i",lambda r:r.fulfill(path=ROOT/"p/i.html",content_type="text/html"))
            ctx.route("**/public/planner-ui/**",lambda r:r.fulfill(path=ROOT/"planner-ui"/r.request.url.split("/public/planner-ui/")[1]))
            page=ctx.new_page()
            page.set_default_timeout(10000)
            errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            page.goto(origin+"/planner-ui/index.html")
            page.evaluate("window.startWenciaPlanner('synthetic-session')")
            assert "maximum-scale=1" in page.locator('meta[name="viewport"]').get_attribute("content")
            assert "user-scalable=no" in page.locator('meta[name="viewport"]').get_attribute("content")
            assert page.evaluate("document.dispatchEvent(new Event('gesturestart',{cancelable:true}))===false")
            page.get_by_role("button",name="Invitation Cards",exact=False).filter(has=page.locator(".glyph")).click()
            expect(page.locator(".studio-template")).to_have_count(48)
            assert "nullnull" not in page.locator(".studio").inner_text()
            expect(page.get_by_role("button",name="Back to Planner")).to_have_count(0)
            expect(page.get_by_text("48 editable designs",exact=True)).to_be_visible()
            expect(page.get_by_role("button",name="Create design",exact=True)).to_have_count(0)
            expect(page.get_by_label("Upload invitation image")).to_have_count(0)
            expect(page.get_by_role("button",name="Edit existing invitation",exact=True)).to_have_count(0)
            # Every new template has a unique design/pattern and real full-resolution render.
            templates=page.evaluate("""async()=>{const R=window.plannerStudioRenderer,out=[];for(const t of R.templates){const d=R.makeDesign(t.id),c=document.createElement('canvas');await R.render(c,d,{name:t.sample,date:'2027-02-14',time:'18:00',venue:'Islamabad'});const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(c.toDataURL()));out.push({id:t.id,pattern:d.background.pattern,layers:d.layers.length,width:c.width,height:c.height,hash:Array.from(new Uint8Array(b)).join(',')});}return out;}""")
            assert len(templates)==48 and len({t["hash"] for t in templates})==48
            layout=page.evaluate("""async()=>{const R=window.plannerStudioRenderer,d=R.makeDesign('custom'),event={name:'Birthday',date:'2027-02-14'},g=R.textLayer('guest','',.1,.7,.8,.1,30,'#780c60');d.layers=[g];const before=JSON.stringify(d),safe=await R.guestLayoutCheck(d,event,'Mama');const blank=R.displayText(g,d,event,'',true),publicText=R.displayText(g,d,event,'',false);d.layers.push(R.textLayer('custom','Hosted by Ahmed',.1,.7,.8,.1,30,'#780c60'));const overlap=await R.guestLayoutCheck(d,event,'Mama');const original=JSON.parse(before);const long=await R.guestLayoutCheck({...original,layers:[{...g,w:.03,h:.03}]},event,'A very long guest name repeated several times');return {safe,blank,publicText,overlap,long,missing:await R.guestLayoutCheck(R.makeDesign('custom'),event,'Mama')};}""")
            assert layout["safe"]=={"hasSlot":True,"overlap":False,"clipped":False}
            assert layout["blank"]=="For [Guest Name]" and layout["publicText"]==""
            assert layout["overlap"]["overlap"] and layout["long"]["clipped"] and not layout["missing"]["hasSlot"]
            assert len({t["id"] for t in templates})==48 and all(t["layers"]>=6 and t["width"]==720 and t["height"]==960 for t in templates)
            # Throw Deck: one interactive card, three stacked previews, indexed navigation.
            deck=page.locator(".studio-deck")
            top=deck.locator(".studio-deck-card[aria-hidden=false]")
            counter=deck.locator(".studio-deck-counter")
            expect(top).to_have_attribute("aria-label","Use Royal Wedding")
            expect(top.locator("canvas")).to_have_attribute("aria-label","Royal Wedding — Ayesha & Ahmed")
            expect(counter).to_have_text("01 / 48")
            expect(deck.locator(".studio-deck-card:visible")).to_have_count(4)
            expect(top).to_have_css("background-color","rgb(253, 242, 248)")
            # The next card must start moving immediately, not after the outgoing flight.
            assert deck.evaluate("""d=>{d.querySelector('[aria-label="Next card"]').click();return d.dataset.busy==='true'&&d.querySelector('.studio-deck-counter').textContent==='02 / 48'}""")
            expect(counter).to_have_text("02 / 48")
            deck.get_by_role("button",name="Previous card").click()
            expect(counter).to_have_text("01 / 48")
            expect(deck).to_have_attribute("data-busy","false")
            # Rapid consecutive throws and reverse navigation never wait in a queue.
            assert deck.evaluate("""d=>{const next=d.querySelector('[aria-label="Next card"]'),prev=d.querySelector('[aria-label="Previous card"]'),counter=d.querySelector('.studio-deck-counter');for(let i=0;i<5;i++)next.click();const advanced=counter.textContent==='06 / 48';for(let i=0;i<5;i++)prev.click();return advanced&&counter.textContent==='01 / 48'&&d.dataset.busy==='true'}""")
            expect(deck).to_have_attribute("data-busy","false")
            expect(deck.locator(".studio-deck-card:visible")).to_have_count(4)
            # A short, deliberately slow drag springs home without selecting the template.
            top.scroll_into_view_if_needed()
            box=top.bounding_box()
            page.mouse.move(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
            page.mouse.down()
            page.mouse.move(box["x"]+box["width"]/2-12,box["y"]+box["height"]/2,steps=3)
            page.wait_for_timeout(110)  # not a flick: release velocity is negligible
            page.mouse.up()
            expect(counter).to_have_text("01 / 48")
            expect(deck).to_be_visible()
            # A deliberate throw cycles the deck without opening the editor.
            top.scroll_into_view_if_needed()
            box=top.bounding_box()
            page.mouse.move(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
            page.mouse.down()
            page.mouse.move(box["x"]+box["width"]*.07,box["y"]+box["height"]/2,steps=5)
            page.mouse.up()
            expect(counter).to_have_text("02 / 48")
            expect(deck).to_have_attribute("data-busy","false")
            expect(deck).to_be_visible()
            top.press("ArrowRight")
            expect(counter).to_have_text("03 / 48")
            expect(deck).to_have_attribute("data-busy","false")
            # Exercise the mobile touch gesture, not only desktop mouse dragging.
            top.scroll_into_view_if_needed()
            box=top.bounding_box()
            cdp=ctx.new_cdp_session(page)
            cdp.send("Emulation.setTouchEmulationEnabled",{"enabled":True,"maxTouchPoints":1})
            x,y=box["x"]+box["width"]*.75,box["y"]+box["height"]*.5
            cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x,"y":y}]})
            for step in range(1,6):
                cdp.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":x-box["width"]*.5*step/5,"y":y}]})
            cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
            expect(counter).to_have_text("04 / 48")
            cdp.send("Emulation.setTouchEmulationEnabled",{"enabled":False})
            cdp.detach()
            expect(deck).to_be_visible()
            page.get_by_role("button",name="Celebrations",exact=True).click()
            expect(deck.locator(".studio-deck-card[aria-hidden=false]")).to_have_count(1)
            assert deck.locator(".studio-deck-card").count()<48
            page.get_by_role("button",name="All",exact=True).click()
            expect(counter).to_have_text("01 / 48")
            for width in [320,360,390,768]:
                page.set_viewport_size({"width":width,"height":844})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.set_viewport_size({"width":390,"height":844})
            if os.environ.get("STUDIO_SCREENSHOT_DIR"):
                page.screenshot(path=str(Path(os.environ["STUDIO_SCREENSHOT_DIR"])/"gallery.png"),full_page=True)
            # The legacy card is accessible as a tile only in My designs.
            page.get_by_role("button",name="My designs",exact=True).click()
            expect(page.get_by_role("button",name="Create design",exact=True)).to_have_count(1)
            expect(page.get_by_label("Upload invitation image")).to_have_count(1)
            page.get_by_role("button",name="Edit existing invitation").click()
            expect(page.get_by_label("Design name")).to_have_value("Existing invitation")
            # Back uses the themed in-page confirmation, never a native JS dialog.
            native_dialogs=[]
            def unexpected_dialog(dialog):
                native_dialogs.append(dialog.message)
                dialog.dismiss()
            page.on("dialog",unexpected_dialog)
            popup=page.get_by_role("dialog",name="Unsaved changes")
            page.get_by_role("button",name="Back to templates").click()
            expect(popup).to_be_visible()
            expect(popup.get_by_role("button",name="Keep editing")).to_be_focused()
            expect(popup).not_to_contain_text(origin)
            popup.get_by_role("button",name="Keep editing").click()
            expect(popup).to_have_count(0)
            expect(page.get_by_label("Design name")).to_have_value("Existing invitation")
            assert page.evaluate("window.plannerBack()")
            expect(popup).to_be_visible()
            # A second Android-style back dismisses the popup, not the editor.
            assert page.evaluate("window.plannerBack()")
            expect(popup).to_have_count(0)
            expect(page.get_by_label("Design name")).to_have_value("Existing invitation")
            assert page.evaluate("window.plannerBack()")
            expect(popup).to_be_visible()
            popup.get_by_role("button",name="Discard changes").click()
            page.get_by_role("button",name="Templates",exact=True).click()
            expect(deck).to_be_visible()
            assert not native_dialogs
            page.remove_listener("dialog",unexpected_dialog)
            page.get_by_role("button",name="Next card").click()
            expect(counter).to_have_text("02 / 48")
            page.get_by_role("button",name="Next card").click()
            expect(counter).to_have_text("03 / 48")
            expect(deck).to_have_attribute("data-busy","false")
            page.get_by_role("button",name="Use Elegant Nikah").click()
            expect(page.locator(".studio-canvas")).to_be_visible()
            # Editor controls use SVGs instead of platform-colored emoji glyphs.
            for label in ["Download","Share Link"]:
                control=page.get_by_role("button",name=label,exact=True)
                expect(control).to_have_text(label)
                expect(control.locator("svg.studio-outline-icon[aria-hidden=true]")).to_have_count(1)
            for label in ["Text","Photo","Background","Elements","Layers","Back to templates","Undo","Redo","Save draft"]:
                expect(page.get_by_role("button",name=label,exact=True).locator("svg.studio-outline-icon")).to_have_count(1)
            expect(page.get_by_label("Design name")).to_have_css("font-size","16px")
            zoom=page.locator(".studio-zoom-value")
            viewport=page.locator(".studio-canvas-viewport")
            canvas=page.locator(".studio-canvas")
            expect(canvas).to_have_attribute("aria-label","Elegant Nikah — Ayesha & Ahmed")
            original=canvas.evaluate("c=>[c.width,c.height]")
            fit=viewport.bounding_box()["width"]
            page.get_by_role("button",name="Zoom in canvas").click()
            expect(zoom).to_have_text("125%")
            assert abs(canvas.bounding_box()["width"]-fit*1.25)<2
            assert viewport.bounding_box()["width"]==fit
            assert canvas.evaluate("c=>[c.width,c.height]")==original
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth&&visualViewport.scale===1")
            page.get_by_role("button",name="Fit canvas").click()
            expect(zoom).to_have_text("100%")
            # Two real touch points zoom only the editor artwork.
            viewport.scroll_into_view_if_needed()
            box=viewport.bounding_box()
            cdp=ctx.new_cdp_session(page)
            cdp.send("Emulation.setTouchEmulationEnabled",{"enabled":True,"maxTouchPoints":2})
            x,y=box["x"]+box["width"]/2,box["y"]+box["height"]/2
            def fingers(gap):
                return [{"x":x-gap,"y":y,"id":1},{"x":x+gap,"y":y,"id":2}]
            cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":fingers(25)})
            for gap in [30,35,40,45,50]:
                cdp.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":fingers(gap)})
            cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
            expect(zoom).not_to_have_text("100%")
            assert viewport.bounding_box()["width"]==fit
            assert page.evaluate("visualViewport.scale===1&&document.documentElement.scrollWidth<=innerWidth")
            cdp.send("Emulation.setTouchEmulationEnabled",{"enabled":False})
            cdp.detach()
            page.get_by_role("button",name="Fit canvas").click()
            expect(zoom).to_have_text("100%")
            assert canvas.evaluate("c=>[c.width,c.height]")==original
            assert "null" not in page.locator(".studio").inner_text()
            if os.environ.get("STUDIO_SCREENSHOT_DIR"):
                page.screenshot(path=str(Path(os.environ["STUDIO_SCREENSHOT_DIR"])/"editor.png"),full_page=True)
            page.get_by_label("Language",exact=True).select_option("both")
            page.get_by_role("button",name="Background",exact=True).click()
            expect(page.locator(".studio-swatches button")).to_have_count(16)
            page.get_by_role("button",name="Rose",exact=True).click()
            # Upload a synthetic PNG generated within the browser (no external files).
            png=base64.b64decode(page.evaluate("""() => {const c=document.createElement('canvas');c.width=64;c.height=64;const x=c.getContext('2d');x.fillStyle='#eccccc';x.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1];}"""))
            page.get_by_label("Upload background").set_input_files({"name":"background.png","mimeType":"image/png","buffer":png})
            expect(page.get_by_label("Background type")).to_have_value("image")
            page.get_by_role("button",name="Rose",exact=True).click()
            page.get_by_role("button",name="Photos",exact=True).click()
            page.get_by_label("Add photo").set_input_files({"name":"photo.png","mimeType":"image/png","buffer":png})
            expect(page.get_by_role("button",name="Remove layer")).to_be_visible()
            page.get_by_role("button",name="Remove layer").click()
            page.get_by_role("button",name="Elements",exact=True).click()
            page.get_by_role("button",name="+ RSVP QR").click()
            page.get_by_label("Y (%)",exact=True).fill("81")
            page.get_by_label("Y (%)",exact=True).press("Tab")
            page.get_by_role("button",name="Undo",exact=True).click()
            page.get_by_role("button",name="Redo",exact=True).click()
            page.get_by_role("button",name="Save draft",exact=True).click()
            expect(page.locator("#status")).to_contain_text("Draft saved")
            assert row["card"]["studio"]["designs"][0]["language"]=="both"
            assert "published" not in row["card"]["studio"]
            page.get_by_role("button",name="Save & publish",exact=True).click()
            expect(page.locator("#status")).to_contain_text("Invitation published")
            assert row["card"]["studio"]["published"]["id"]==row["card"]["studio"]["designs"][0]["id"]
            page.get_by_label("Preview for",exact=True).select_option("guest-one")
            for fmt,magic in [("PNG",b"\x89PNG"),("JPG",b"\xff\xd8"),("PDF",b"%PDF")]:
                with page.expect_download() as download:page.get_by_role("button",name=fmt,exact=True).click()
                assert Path(download.value.path()).read_bytes().startswith(magic)
            assert row["guests"][0]["invite"]==key
            page.get_by_role("button",name="Templates",exact=True).click()
            page.locator(".studio-tabs").get_by_role("button",name="Send",exact=True).click()
            if os.environ.get("STUDIO_SCREENSHOT_DIR"):
                page.screenshot(path=str(Path(os.environ["STUDIO_SCREENSHOT_DIR"])/"send.png"),full_page=True)
            page.get_by_role("button",name="Invitation tools").click()
            with page.expect_download() as bundle:page.get_by_role("button",name="Download all personalized cards").click()
            import zipfile
            with zipfile.ZipFile(bundle.value.path()) as archive:
                assert archive.namelist()==["invitation-1.png"]
                assert archive.read("invitation-1.png").startswith(b"\x89PNG")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.set_viewport_size({"width":920,"height":900})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.get_by_role("button",name="My designs",exact=True).click()
            page.get_by_role("button",name="Duplicate",exact=True).click()
            page.get_by_label("Design name").fill("Private copy")
            page.get_by_label("Design name").press("Tab")
            page.get_by_role("button",name="Save draft",exact=True).click()
            expect(page.locator("#status")).to_contain_text("Draft saved")
            assert len(row["card"]["studio"]["designs"])==2
            assert row["card"]["studio"]["published"]["name"]=="Elegant Nikah"
            # The Send tab uses the selected design, not the guest's previously assigned card.
            page.locator(".studio-tabs").get_by_role("button",name="Send",exact=True).click()
            summary=page.locator(".planner-send-design-summary")
            expect(summary).to_contain_text("Elegant Nikah")
            expect(page.locator(".planner-send-row")).not_to_contain_text("Elegant Nikah")
            send=page.get_by_role("button",name="WhatsApp invite for Sara")
            expect(send.locator("svg")).to_have_count(1)
            assert send.inner_text().strip()==""
            assert send.bounding_box()["width"]>=44 and send.bounding_box()["height"]>=44
            revision=row["revision"]
            page.get_by_role("button",name="Change design").click()
            page.get_by_role("button",name="Select Private copy",exact=True).click()
            expect(summary).to_contain_text("Private copy")
            send.click()
            preview=page.get_by_role("dialog",name="Send invitation")
            expect(preview.locator(".planner-confirm-design")).to_have_text("Private copy")
            expect(preview.locator(".studio-public-canvas")).to_have_attribute("aria-label","Private copy — Ayesha & Ahmed for Sara")
            preview.get_by_role("button",name="Close menu").click()
            assert row["revision"]==revision and row["guests"][0]["invite"]==key
            assert row["card"]["studio"]["published"]["name"]=="Elegant Nikah"
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.reload()
            page.evaluate("window.startWenciaPlanner('synthetic-session')")
            page.get_by_role("button",name="Invitation Cards",exact=False).filter(has=page.locator(".glyph")).click()
            page.get_by_role("button",name="My designs",exact=True).first.click()
            expect(page.get_by_text("Private copy",exact=True)).to_be_visible()
            # Full invitation upload keeps arbitrary aspect ratio and exports.
            wide=base64.b64decode(page.evaluate("""() => {const c=document.createElement('canvas');c.width=350;c.height=200;const x=c.getContext('2d');x.fillStyle='#eb9988';x.fillRect(0,0,350,200);x.fillStyle='#294567';x.fillRect(0,0,30,200);return c.toDataURL('image/png').split(',')[1];}"""))
            page.get_by_label("Upload invitation image").set_input_files({"name":"full-card.png","mimeType":"image/png","buffer":wide})
            expect(page.get_by_label("Design name")).to_have_value("Uploaded invitation")
            expect(page.locator(".studio-canvas")).to_be_visible()
            page.get_by_role("button",name="Background",exact=True).click()
            page.get_by_label("Zoom (%)",exact=True).fill("150")
            page.get_by_label("Zoom (%)",exact=True).press("Tab")
            expect(page.get_by_label("Zoom (%)",exact=True)).to_have_value("150")
            page.get_by_role("button",name="Reset crop",exact=True).click()
            expect(page.get_by_label("Zoom (%)",exact=True)).to_have_value("100")
            page.get_by_role("button",name="Save draft",exact=True).click()
            expect(page.locator("#status")).to_contain_text("Draft saved")
            uploaded=row["card"]["studio"]["designs"][-1]
            assert uploaded["aspect"]==1.75 and uploaded["background"]["fit"]=="contain" and not uploaded["layers"]
            with page.expect_download() as image:page.get_by_role("button",name="Share image",exact=True).click()
            assert Path(image.value.path()).read_bytes().startswith(b"\x89PNG")
            # Publish the uploaded card and send it via the existing native share bridge.
            page.get_by_role("button",name="Save & publish",exact=True).click()
            expect(page.locator("#status")).to_contain_text("Invitation published")
            assert row["card"]["studio"]["published"]["id"]==uploaded["id"]
            page.get_by_role("button",name="Templates",exact=True).click()
            page.locator(".studio-tabs").get_by_role("button",name="Send",exact=True).click()
            page.evaluate("window.ReactNativeWebView={postMessage:m=>{window.testShare=JSON.parse(m);window.plannerInviteShareResult(window.testShare.requestId,'ok');}}")
            page.get_by_role("button",name="More invitation actions for Sara").click()
            page.get_by_role("button",name="Share image",exact=True).click()
            preview=page.get_by_role("dialog",name="Send invitation")
            expect(preview.locator(".planner-confirm-design")).to_have_text("Uploaded invitation")
            preview.get_by_role("button",name="Share image",exact=True).click()
            page.wait_for_function("window.testShare?.type==='file'")
            payload=page.evaluate("window.testShare")
            assert payload["mime"]=="image/png" and base64.b64decode(payload["data"]).startswith(b"\x89PNG")
            # Owner can reopen the newly published design; guest sees it without losing the RSVP link.
            page.get_by_role("button",name="My designs",exact=True).click()
            page.get_by_role("button",name="Edit Uploaded invitation",exact=True).first.click()
            expect(page.get_by_label("Design name")).to_have_value("Uploaded invitation")
            public=ctx.new_page()
            public.goto(origin+"/p/i#"+key)
            expect(public.locator(".studio-public-canvas")).to_have_attribute("aria-label","Uploaded invitation — Ayesha & Ahmed for Sara")
            assert public.locator(".studio-public-canvas").evaluate("c=>Math.abs(c.width/c.height-1.75)<.01")
            public.close()
            assert row["guests"][0]["invite"]==key
            page.evaluate("delete window.ReactNativeWebView")
            page.get_by_role("button",name="Templates",exact=True).click()
            page.get_by_role("button",name="My designs",exact=True).first.click()
            page.get_by_role("button",name="Edit Elegant Nikah",exact=True).click()
            page.get_by_role("button",name="Save & publish",exact=True).click()
            expect(page.locator("#status")).to_contain_text("Invitation published")
            page.get_by_role("button",name="My designs",exact=True).click()
            page.get_by_role("button",name="Create design").click()
            page.get_by_role("button",name="Text",exact=True).click()
            composer=page.get_by_label("New text",exact=True)
            expect(composer).to_be_visible()
            expect(page.get_by_role("button",name="Add guest name",exact=True)).to_have_count(0)
            expect(page.get_by_label("Event field").locator('option[value="guest"]')).to_have_count(1)
            expect(page.get_by_role("button",name="Add text",exact=True)).to_be_disabled()
            composer.fill("مرحبا")
            page.get_by_role("button",name="Add text",exact=True).click()
            expect(page.get_by_label("Edit selected text",exact=True)).to_have_value("مرحبا")
            page.get_by_role("button",name="Save draft").click()
            expect(page.locator("#status")).to_contain_text("Draft saved")
            saved=row["card"]["studio"]["designs"][-1]
            c=page.locator(".studio-canvas")
            c.scroll_into_view_if_needed()
            box=c.bounding_box()
            x=box["x"]+box["width"]*.5
            y=box["y"]+box["height"]*.47
            page.mouse.move(x,y)
            page.mouse.down()
            page.mouse.move(x+box["width"]*.05,y+box["height"]*.08,steps=4)
            page.mouse.up()
            page.get_by_label("Rotation (°)",exact=True).fill("15")
            page.get_by_label("Rotation (°)",exact=True).press("Tab")
            page.get_by_role("button",name="Save draft").click()
            expect(page.locator("#status")).to_contain_text("Draft saved")
            changed=row["card"]["studio"]["designs"][-1]["layers"][0]
            assert changed["rotation"]==15 and changed["y"]>saved["layers"][0]["y"]
            page.locator("select[name=activeEvent]").select_option("b")
            expect(page.locator(".studio-template")).to_have_count(48)
            assert not other["card"].get("studio")
            page.locator("select[name=activeEvent]").select_option("a")
            expect(page.get_by_label("Design name")).to_have_value("Untitled design")
            # Older public URL continues to work for the published design.
            page.goto(origin+"/p/i#"+key)
            expect(page.locator(".studio-public-canvas")).to_be_visible()
            expect(page.locator(".studio-public-canvas")).to_have_attribute("aria-label","Elegant Nikah — Ayesha & Ahmed for Sara")
            page.goto(origin+"/planner-ui/index.html#invite="+key)
            expect(page.locator(".studio-public-canvas")).to_be_visible()
            expect(page.locator(".studio-public-canvas")).to_have_attribute("aria-label","Elegant Nikah — Ayesha & Ahmed for Sara")
            expect(page.get_by_role("link",name="View venue on map")).to_have_attribute("href","https://www.google.com/maps/search/?api=1&query=Islamabad")
            page.get_by_role("button",name="I’m coming").click()
            expect(page.locator("#content")).to_contain_text("Your RSVP: Confirmed")
            assert not errors,errors
            # Real mobile viewport emulation: pinch the Planner page itself, outside the editor.
            mobile=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
            mobile.route("**/event-planner**",api)
            mobile_page=mobile.new_page()
            mobile_page.goto(origin+"/planner-ui/index.html")
            mobile_page.evaluate("window.startWenciaPlanner('synthetic-session')")
            expect(mobile_page.locator(".planner-home")).to_be_visible()
            assert mobile_page.evaluate("visualViewport.scale===1&&innerWidth===390")
            cdp=mobile.new_cdp_session(mobile_page)
            cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":165,"y":240,"id":1},{"x":225,"y":240,"id":2}]})
            for gap in [40,50,60,80,100]:
                cdp.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":195-gap,"y":240,"id":1},{"x":195+gap,"y":240,"id":2}]})
            cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
            # Allow the gesture to settle before measuring the actual viewport scale.
            mobile_page.wait_for_timeout(300)
            assert mobile_page.evaluate("visualViewport.scale===1&&innerWidth===390&&document.documentElement.scrollWidth<=innerWidth")
            # In-app iOS edge swipe, using actual emulated touch input from the left margin.
            mobile_page.evaluate("window.plannerPlatform='ios'")
            mobile_page.get_by_role("button",name="Invitation Cards",exact=False).filter(has=mobile_page.locator(".glyph")).tap()
            expect(mobile_page.locator("#title")).to_have_text("Invitation Cards")
            cdp.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":6,"y":170}]})
            for x in [20,36,55,80,110]:
                cdp.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":x,"y":170}]})
            cdp.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
            expect(mobile_page.locator("#title")).to_have_text("My Planner")
            assert not mobile_page.evaluate("window.plannerBack()")
            mobile_page.evaluate("window.capturedExit=[];window.ReactNativeWebView={postMessage:s=>window.capturedExit.push(JSON.parse(s))}")
            assert mobile_page.evaluate("window.plannerBack(true)")
            assert mobile_page.evaluate("window.capturedExit")==[{"type":"planner-exit"}]
            # A new template can actually be saved and published, not just previewed.
            mobile_page.locator("select[name=activeEvent]").select_option("b")
            expect(mobile_page.locator(".dashboard-hero h2")).to_have_text("Birthday")
            mobile_page.get_by_role("button",name="Invitation Cards",exact=False).filter(has=mobile_page.locator(".glyph")).tap()
            mobile_page.get_by_role("button",name="Wedding",exact=True).tap()
            for _ in range(5):
                mobile_page.get_by_role("button",name="Next card").tap()
                expect(mobile_page.locator(".studio-deck")).to_have_attribute("data-busy","false")
            mobile_page.get_by_role("button",name="Use Royal Emerald").tap()
            expect(mobile_page.get_by_label("Design name")).to_have_value("Royal Emerald")
            mobile_page.get_by_role("button",name="Save & publish").tap()
            expect(mobile_page.locator("#status")).to_contain_text("Invitation published")
            assert other["card"]["studio"]["published"]["template"]=="royal-emerald"
            assert other["card"]["studio"]["published"]["background"]["pattern"]=="art-royal-emerald"
            mobile.close()
            browser.close()
            print("Invitation Studio browser regression passed")
    finally:server.shutdown()

if __name__=="__main__":main()
