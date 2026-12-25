"""Guest-list and studio sharing must resolve the same selected recipient."""
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright, expect
from planner_share_preview_browser import StaticHandler, ROOT, fixture, day

def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(StaticHandler, directory=ROOT))
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f'http://127.0.0.1:{server.server_port}'
    event_id = 'a'*24
    plan = fixture(event_id, 'Birthday party', day(5))
    mama_key, ali_key = 'M'*32, 'A'*32
    plan['guests'] = [
        dict(id='guest-ali', name='Ali', phone='03005551234', group='Family', status='Confirmed', notes='', invite=ali_key),
        dict(id='guest-mama', name='Mama', phone='03005551235', group='Family', status='Pending', notes=''),
    ]
    generated = []
    organizer = False
    def auth(route):
        nonlocal organizer
        assert route.request.method == 'POST'
        organizer = route.request.url.endswith('session')
        return route.fulfill(json={'ok':True})
    def api(route):
        req = route.request
        path = req.url.split('/event-planner',1)[1]
        if path == '':
            return route.fulfill(json={'plans':[plan],'orders':[]})
        if path == '/owned/'+event_id:
            return route.fulfill(json=plan)
        if path == '/owned/'+event_id+'/invitations':
            ids = req.post_data_json['guestIds']
            generated.append(ids)
            assert ids == ['guest-mama']
            plan['guests'][1]['invite'] = mama_key
            return route.fulfill(json=plan)
        if path == '/invitation':
            guest = next(g for g in plan['guests'] if g.get('invite') == req.headers.get('x-planner-link'))
            return route.fulfill(json={'guest':guest['name'],'status':guest['status'],'event':plan['event'],'card':plan['card'],'organizer':organizer})
        return route.fulfill(status=404,json={'message':'Unexpected path'})
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
            page = browser.new_page(viewport={'width':390,'height':844})
            errors = []
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.add_init_script("window.open=url=>{window.capturedShare=url;return {};}")
            page.route('**/event-planner**',api)
            page.route('**/auth/planner-organizer-*',auth)
            page.goto(origin+'/public/planner-ui/index.html')
            page.evaluate("window.startWenciaPlanner('fixture-session')")
            page.locator('.tile').filter(has_text='Guest List').click()
            row = page.locator('.guest-table-row').filter(has_text='Mama')
            row.get_by_role('button',name='Actions for Mama').click()
            expect(page.get_by_role('dialog',name='Mama')).to_be_visible()
            page.get_by_role('dialog',name='Mama').get_by_role('button',name='WhatsApp invitation').click()
            page.wait_for_function("window.capturedShare")
            first = parse_qs(urlparse(page.evaluate("window.capturedShare")).query)['text'][0]
            assert urlparse(page.evaluate("window.capturedShare")).path=='/923005551235'
            assert first == 'Birthday party · Mama\n'+origin+'/p/i#'+mama_key, first
            page.wait_for_function("!document.querySelector('#content').hasAttribute('inert')")
            page.evaluate("window.plannerBack(false)")
            page.locator('.tile').filter(has_text='Invitation Cards').click()
            page.locator('.studio-tabs').get_by_role('button',name='Send',exact=True).click()
            page.evaluate("window.capturedShare=''")
            page.get_by_role('button',name='WhatsApp invite for Mama').click()
            page.wait_for_function("window.capturedShare")
            second = parse_qs(urlparse(page.evaluate("window.capturedShare")).query)['text'][0]
            assert first == second
            assert urlparse(page.evaluate("window.capturedShare")).path=='/923005551235'
            page.wait_for_function("!document.querySelector('#content').hasAttribute('inert')")
            page.evaluate("window.capturedShare=''")
            page.get_by_role('button',name='WhatsApp invite for Ali').click()
            page.wait_for_function("window.capturedShare")
            assert urlparse(page.evaluate("window.capturedShare")).path=='/923005551234'
            assert parse_qs(urlparse(page.evaluate("window.capturedShare")).query)['text'][0] == 'Birthday party · Ali\n'+origin+'/p/i#'+ali_key
            page.wait_for_function("!document.querySelector('#content').hasAttribute('inert')")
            page.get_by_role('button',name='Preview Mama',exact=True).click()
            expect(page.locator('.planner-invitation-preview')).to_be_visible()
            expect(page.get_by_role('button',name='Share invitation',exact=True)).to_have_count(1)
            page.get_by_role('button',name='Share invitation',exact=True).click()
            page.evaluate("""window.ReactNativeWebView={postMessage:m=>{
                window.testShare=JSON.parse(m);
                window.plannerInviteShareResult(window.testShare.requestId,'failed');
            }}""")
            page.get_by_role('button',name='Send via WhatsApp').click()
            expect(page.get_by_label('Personalized RSVP link')).to_have_value(origin+'/p/i#'+mama_key)
            assert page.evaluate('window.testShare.phone')=='+923005551235'
            page.evaluate("""window.ReactNativeWebView={postMessage:m=>{
                window.testShare=JSON.parse(m);
                window.plannerInviteShareResult(window.testShare.requestId,'ok');
            }}""")
            page.get_by_role('button',name='More sharing options').click()
            expect(page.locator('.planner-share-feedback')).to_have_text('Sharing options opened.')
            assert page.evaluate('window.testShare.type')=='share'
            assert page.evaluate('window.testShare.text')==first
            page.get_by_role('button',name='Share invitation',exact=True).click()
            page.get_by_role('button',name='Copy RSVP link',exact=True).click()
            expect(page.locator('.planner-share-feedback')).to_have_text('RSVP link copied.')
            assert page.evaluate('window.testShare.text')==origin+'/p/i#'+mama_key
            page.get_by_role('button',name='Back to invitations').click()
            expect(page.locator('.planner-send-list')).to_be_visible()
            page.get_by_role('button',name='Invitation tools').click()
            expect(page.get_by_role('button',name='Generate all links')).to_be_visible()
            page.get_by_role('button',name='Close menu').click()
            page.get_by_label('Search guests',exact=True).fill('Mama')
            expect(page.locator('.planner-send-row')).to_have_count(1)
            page.evaluate('delete window.ReactNativeWebView')
            assert generated == [['guest-mama']]
            assert page.evaluate("""() => {
                const R=window.plannerStudioRenderer, design=R.makeDesign('royal-wedding');
                const layer={binding:'guest',text:'For Ali'};
                return R.layerText(layer,design,{},'Mama')==='For Mama';
            }""")
            page.goto(origin+'/p/i#'+mama_key)
            expect(page.get_by_text('Invitation for: Mama')).to_be_visible()
            expect(page.get_by_role('button',name='Accept invitation')).to_be_visible()
            page.get_by_role('button',name='Event organizer? Sign in').click()
            page.get_by_label('WEncia email').fill('organizer@example.test')
            page.get_by_label('Password',exact=True).fill('fixture-password')
            page.get_by_role('button',name='Sign in',exact=True).click()
            panel = page.get_by_role('region',name='Organizer preview')
            expect(panel).to_be_visible()
            expect(panel.get_by_text('Mama',exact=True)).to_be_visible()
            expect(panel.get_by_text('Awaiting response')).to_be_visible()
            expect(page.get_by_role('button',name='Accept invitation')).to_have_count(0)
            expect(page.get_by_role('button',name='Decline invitation')).to_have_count(0)
            panel.get_by_role('button',name='Refresh RSVP').click()
            expect(page.locator('.planner-share-feedback')).to_have_text('RSVP refreshed.')
            panel.get_by_role('button',name='Sign out of organizer view').click()
            expect(page.get_by_role('button',name='Accept invitation')).to_be_visible()
            page.goto(origin+'/p/i#'+ali_key)
            expect(page.get_by_text('Invitation for: Ali')).to_be_visible()
            expect(page.get_by_text('Invitation accepted!')).to_be_visible()
            expect(page.get_by_role('button',name='Accept invitation')).to_have_count(0)
            assert not errors, errors
            print('PASS: same guest link across both paths, distinct guest links, one generation, dynamic name, separate RSVP states')
            browser.close()
    finally:
        server.shutdown()

if __name__ == '__main__':
    main()
