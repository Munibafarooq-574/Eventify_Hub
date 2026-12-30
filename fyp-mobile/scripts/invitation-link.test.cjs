const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');
const filename = require('node:path').join(__dirname, '../utils/invitationDeepLink.ts');
const m = new Module(filename, module);
m._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText, filename);
const {rewriteInvitationLink, guestInvitationUrl, resolveInvitationOwner, invitationOrigin} = m.exports;
const key = 'a'.repeat(32);
test('cold and warm links preserve fragment without sending it in an HTTP path', () => {
    assert.equal(rewriteInvitationLink(invitationOrigin + '/p/i#' + key), '/invitation-link?invitationKey=' + key);
    assert.equal(rewriteInvitationLink(invitationOrigin + '/p/i#bad'), '/invitation-link');
    assert.equal(guestInvitationUrl(key), invitationOrigin + '/public/planner-ui/index.html#invite=' + key);
});
test('unrelated URLs and lookalike domains are unchanged', () => {
    for (const url of ['/dashboard', invitationOrigin + '/p/v#' + key, 'https://example.com/p/i#' + key, invitationOrigin + '.example.com/p/i#' + key]) {
        assert.equal(rewriteInvitationLink(url), url);
    }
    assert.throws(() => guestInvitationUrl('bad'));
});
test('only a verified owner receives the private preview target', async () => {
    const plannerId = 'a'.repeat(24);
    const target = await resolveInvitationOwner(key, 'jwt', async (url,options) => {
        assert.equal(url, invitationOrigin + '/event-planner/invitation');
        assert.deepEqual(options.headers,{Authorization:'Bearer jwt','X-Planner-Link':key});
        return {ok:true,json:async()=>({organizer:true,plannerId,guestId:'guest-1'})};
    });
    assert.deepEqual(target,{plannerId,guestId:'guest-1',key});
    assert.equal(await resolveInvitationOwner(key,'jwt',async()=>({ok:true,json:async()=>({organizer:false,plannerId,guestId:'guest-1'})})),null);
});
test('expired sessions and malformed owner responses fail closed', async () => {
    await assert.rejects(resolveInvitationOwner(key,'jwt',async()=>({ok:false,status:401})),/expired/);
    await assert.rejects(resolveInvitationOwner(key,'jwt',async()=>({ok:true,json:async()=>({organizer:true,plannerId:'bad',guestId:'guest'})})),/verify/);
});
