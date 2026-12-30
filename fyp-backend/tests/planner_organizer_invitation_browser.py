"""Authenticated app preview + public guest RSVP, using synthetic data only."""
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
    invite, event_id = 'I' * 32, 'a' * 24
    url = origin + '/p/i#' + invite
    plan = fixture(event_id, 'Sample wedding', day(5))
    row = dict(id='guest-one', name='Sample Guest', phone='03005551234', group='Family',
               status='Pending', notes='', invite=invite)
    plan['guests'] = [row]
    errors, writes = [], []
    def api(route):
        req = route.request
        path = req.url.split('/event-planner', 1)[1]
        if path == '':
            assert req.headers.get('authorization') == 'Bearer sample-session'
            return route.fulfill(json={'plans':[plan], 'orders':[]})
        if path == '/owned/' + event_id:
            assert req.headers.get('authorization') == 'Bearer sample-session'
            return route.fulfill(json=plan)
        if path == '/owned/' + event_id + '/invitations':
            assert req.headers.get('authorization') == 'Bearer sample-session'
            assert req.post_data_json['revision'] == plan['revision']
            plan['revision'] += 1
            return route.fulfill(json=plan)
        if path == '/owned/' + event_id + '/invitations/sent':
            assert req.headers.get('authorization') == 'Bearer sample-session'
            assert req.post_data_json == {'guestId':row['id'], 'revision':plan['revision']}
            row['invitationSentAt'] = '2026-12-30T10:00:00.000Z'
            plan['revision'] += 1
            writes.append('sent')
            return route.fulfill(json=plan)
        if path == '/invitation':
            assert req.headers.get('x-planner-link') == invite
            assert not req.headers.get('authorization')
            if req.method == 'POST' and row['status'] == 'Pending':
                row['status'] = req.post_data_json['status']
                plan['revision'] += 1
                writes.append(row['status'])
            return route.fulfill(json={'event':plan['event'], 'card':plan['card'], 'guest':row['name'], 'status':row['status']})
        return route.fulfill(status=404,json={'message':'Unexpected route'})
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
            sender=browser.new_context(viewport={'width':390,'height':844})
            receiver=browser.new_context(viewport={'width':390,'height':844})
            for context in (sender, receiver):
                context.route('**/event-planner**',api)
            owner, guest = sender.new_page(), receiver.new_page()
            for page in (owner,guest):
                page.on('pageerror',lambda error: errors.append(str(error)))
            owner.goto(origin+'/public/planner-ui/index.html')
            owner.evaluate("window.startWenciaPlanner('sample-session')")
            owner.locator('.tile').filter(has_text='Invitation Cards').click()
            owner.locator('.studio-tabs').get_by_role('button',name='Send',exact=True).click()
            expect(owner.locator('.planner-send-person')).to_contain_text('Pending')
            owner.get_by_role('button',name='Organizer preview for Sample Guest').click()
            expect(owner.locator('#title')).to_have_text('Organizer Preview')
            expect(owner.get_by_role('button',name='Accept invitation')).to_have_count(0)
            expect(owner.get_by_role('button',name='Mark as sent')).to_be_visible()
            owner.get_by_role('button',name='Mark as sent').click()
            owner.get_by_role('button',name='Not yet').click()
            assert writes == []
            owner.get_by_role('button',name='Mark as sent').click()
            owner.get_by_role('dialog',name='Invitation sent?').get_by_role('button',name='Mark as sent').click()
            expect(owner.get_by_role('button',name='Resend invitation')).to_be_visible()
            expect(owner.locator('.planner-preview-heading')).to_contain_text('Sent')
            assert writes == ['sent']
            guest.goto(url)
            expect(guest.get_by_role('button',name='Accept invitation')).to_be_visible()
            expect(guest.get_by_role('button',name='Decline invitation')).to_be_visible()
            expect(guest.get_by_text('Event organizer? Sign in')).to_have_count(0)
            expect(guest.get_by_text('Organizer preview',exact=True)).to_have_count(0)
            guest.get_by_role('button',name='Accept invitation').click()
            expect(guest.get_by_text('Invitation accepted!')).to_be_visible()
            owner.get_by_role('button',name='Refresh RSVP').click()
            expect(owner.locator('.planner-preview-heading')).to_contain_text('Confirmed')
            owner.get_by_role('button',name='Back to invitations').click()
            expect(owner.locator('.planner-send-person')).to_contain_text('Confirmed')
            owner.evaluate('window.plannerBack()')
            owner.evaluate('window.plannerBack()')
            owner.locator('.tile').filter(has_text='Guest List').click()
            expect(owner.locator('.guest-table-row')).to_contain_text('Confirmed')
            guest.reload()
            expect(guest.get_by_text('Invitation accepted!')).to_be_visible()
            expect(guest.get_by_role('button',name='Decline invitation')).to_have_count(0)
            guest.goto(origin+'/public/planner-ui/index.html#invite='+invite)
            expect(guest.get_by_text('Invitation accepted!')).to_be_visible()
            assert writes == ['sent','Confirmed'] and row['invite']==invite
            assert not errors, errors
            print('PASS: private organizer, explicit Sent, public receiver, synchronized one-time RSVP, legacy link')
            browser.close()
    finally:
        server.shutdown()
if __name__ == '__main__':
    main()
