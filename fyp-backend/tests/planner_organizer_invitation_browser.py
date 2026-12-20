"""Same invitation URL, two browser sessions, no real account or production data."""
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
from planner_share_preview_browser import StaticHandler, ROOT, fixture, day

def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(StaticHandler, directory=ROOT))
    Thread(target=server.serve_forever, daemon=True).start()
    origin = f'http://127.0.0.1:{server.server_port}'
    invite = 'I' * 32
    url = origin + '/p/i#' + invite
    plan = fixture('a'*24, 'Sample wedding', day(5))
    state = {'status': 'Pending'}
    errors = []
    writes = []
    def api(route):
        req = route.request
        if '/auth/planner-organizer-session' in req.url:
            email = req.post_data_json['email']
            if email not in ('owner@example.com', 'other@example.com'):
                return route.fulfill(status=401, json={'message':'Invalid credentials'})
            cookie = 'owner' if email.startswith('owner') else 'other'
            return route.fulfill(json={'signedIn':True}, headers={
                'set-cookie': f'wencia_planner_organizer={cookie}; Path=/event-planner/invitation; HttpOnly; Secure; SameSite=Strict'})
        if '/auth/planner-organizer-signout' in req.url:
            return route.fulfill(json={'signedIn':False},headers={
                'set-cookie':'wencia_planner_organizer=; Path=/event-planner/invitation; Max-Age=0; HttpOnly; Secure; SameSite=Strict'})
        assert req.headers.get('x-planner-link') == invite
        owner = 'wencia_planner_organizer=owner' in req.all_headers().get('cookie','')
        if req.method == 'POST':
            writes.append(owner)
            if owner:
                return route.fulfill(status=403, json={'message':'Organizers cannot respond'})
            if state['status'] == 'Pending':
                state['status'] = req.post_data_json['status']
        result = {'event':plan['event'],'card':plan['card'],'guest':'Sample Guest','status':state['status']}
        if owner: result['organizer'] = True
        return route.fulfill(json=result)
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
            sender=browser.new_context(viewport={'width':390,'height':844})
            receiver=browser.new_context(viewport={'width':390,'height':844})
            for context in (sender, receiver):
                context.route('**/auth/planner-organizer-*',api)
                context.route('**/event-planner/invitation',api)
            owner=sender.new_page()
            guest=receiver.new_page()
            for page in (owner,guest):
                page.on('pageerror',lambda error: errors.append(str(error)))
                page.goto(url)
                expect(page.get_by_role('button',name='Accept invitation')).to_be_visible()
            def login(email):
                owner.get_by_role('button',name='Event organizer? Sign in').click()
                owner.get_by_label('WEncia email').fill(email)
                owner.get_by_label('Password').fill('fixture-password')
                owner.get_by_role('button',name='Sign in',exact=True).click()
            login('other@example.com')
            expect(owner.locator('#status')).to_contain_text('not the organizer')
            owner.reload()
            login('owner@example.com')
            expect(owner.get_by_text('Organizer preview',exact=True)).to_be_visible()
            expect(owner.get_by_role('button',name='Accept invitation')).to_have_count(0)
            expect(owner.get_by_role('button',name='Decline invitation')).to_have_count(0)
            expect(owner.get_by_text('Awaiting response')).to_be_visible()
            # A new tab in the same browser also recognizes the sender.
            reopened=sender.new_page()
            reopened.goto(url)
            expect(reopened.get_by_text('Organizer preview',exact=True)).to_be_visible()
            expect(guest.get_by_role('button',name='Accept invitation')).to_be_visible()
            guest.get_by_role('button',name='Accept invitation').click()
            expect(guest.get_by_text('Invitation accepted!')).to_be_visible()
            owner.get_by_role('button',name='Refresh RSVP').click()
            expect(owner.get_by_text('Attending',exact=True)).to_be_visible()
            guest.reload()
            expect(guest.get_by_text('Invitation accepted!')).to_be_visible()
            expect(guest.get_by_role('button',name='Decline invitation')).to_have_count(0)
            guest.goto(origin+'/public/planner-ui/index.html#invite='+invite)
            expect(guest.get_by_text('Invitation accepted!')).to_be_visible()
            owner.get_by_role('button',name='Sign out of organizer view').click()
            expect(owner.get_by_text('Invitation accepted!')).to_be_visible()
            assert writes == [False], writes
            assert not errors, errors
            print('PASS: same link, ownership check, separate browser sessions, new tab, refresh, one-time RSVP, legacy link, signout')
            browser.close()
    finally:
        server.shutdown()
if __name__ == '__main__':
    main()
