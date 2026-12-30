import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { PlannerService } from './planner.service';
jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined }));

const plannerId = new Types.ObjectId();
const owner = { id: new Types.ObjectId().toString(), role: 'organizer' };
const viewer = 'v'.repeat(32), editor = 'e'.repeat(32), invite = 'i'.repeat(32);
const guest = { id: 'guest-1234', name: 'Sara', email: 'sara@example.com', phone: '03001234567', group: 'Family', status: 'Pending', notes: 'Private note', invite };
const plan = {
  _id: plannerId, owner: owner.id, revision: 3, share: { viewer, editor }, guests: [guest], expenses: [],
  event: { name: 'Birthday', date: '2027-02-20', time: '', venue: '', currency: 'PKR' }, card: { template: 'Birthday' },
};

function fixture(result: unknown = plan) {
  const model = {
    create: jest.fn(async data => ({ toObject: () => data })),
    findOne: jest.fn(() => ({ lean: async () => result })),
    findOneAndUpdate: jest.fn(() => ({ lean: async () => result })),
  };
  return { model, service: new PlannerService(model as never, {} as never, {} as never) };
}

describe('Event Planner permissions and RSVP', () => {
  it('scopes owner lookups to the authenticated client', async () => {
    const { model, service } = fixture(null);
    await expect(service.get(owner, plannerId.toString())).rejects.toBeInstanceOf(NotFoundException);
    expect(model.findOne).toHaveBeenCalledWith({ _id: plannerId.toString(), owner: owner.id });
    await expect(service.get({ ...owner, role: 'vendor' }, plannerId.toString())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('exposes only guest-list data to viewers and rejects viewer writes', async () => {
    const { model, service } = fixture();
    const result = await service.shared(plannerId.toString(), viewer);
    expect(result.role).toBe('viewer');
    expect(result).not.toHaveProperty('card');
    expect(result.guests[0]).not.toHaveProperty('invite');
    await expect(service.shared(plannerId.toString(), viewer, { revision: 3, guests: [] })).rejects.toBeInstanceOf(ForbiddenException);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('requires the current revision and limits editor updates to guests', async () => {
    const { model, service } = fixture();
    await expect(service.shared(plannerId.toString(), editor, { revision: 2, guests: [] })).rejects.toBeInstanceOf(ConflictException);
    await service.shared(plannerId.toString(), editor, { revision: 3, budget: 500, guests: [{ ...guest, name: 'Sara Khan', invite: 'spoof' }] });
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: plannerId, owner: owner.id, revision: 3, 'share.editor': editor },
      { $set: { guests: [{ id: guest.id, name: 'Sara Khan', phone: guest.phone, group: guest.group, status: guest.status, notes: guest.notes, invite, attendees: 1, checkedIn: 0 }] }, $inc: { revision: 1 } },
      { new: true },
    );
  });

  it('updates the matching guest and returns no contacts or notes', async () => {
    const { model, service } = fixture({ ...plan, guests: [{ ...guest, status: 'Confirmed' }] });
    const result = await service.rsvp(invite, { status: 'Confirmed' });
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      { guests: { $elemMatch: { invite, status: 'Pending' } } }, { $set: { 'guests.$.status': 'Confirmed' }, $inc: { revision: 1 } }, { new: true },
    );
    expect(result).toEqual({ guest: 'Sara', event: plan.event, card: plan.card, status: 'Confirmed' });
  });
  it.each(['Confirmed', 'Declined'])('keeps the first %s response on repeated submissions', async status => {
    const { model, service } = fixture({ ...plan, guests: [{ ...guest, status }] });
    model.findOneAndUpdate.mockReturnValueOnce({ lean: async () => null });
    const result = await service.rsvp(invite, { status: status === 'Confirmed' ? 'Declined' : 'Confirmed' });
    expect(result.status).toBe(status);
    expect(model.findOne).toHaveBeenCalledWith({ 'guests.invite': invite });
  });
  it('identifies only the authenticated owner on the same public link', async () => {
    const { service } = fixture();
    const sender = await service.rsvp(invite, undefined, owner);
    const recipient = await service.rsvp(invite);
    const other = await service.rsvp(invite, undefined, { id: 'another-user', role: 'organizer' });
    expect(sender).toEqual({ ...recipient, organizer: true, plannerId: String(plannerId), guestId: guest.id });
    expect(other).toEqual(recipient);
    expect(sender).not.toHaveProperty('owner');
  });

  it('rejects authenticated owner RSVP writes without changing the guest', async () => {
    const { model, service } = fixture();
    await expect(service.rsvp(invite, { status: 'Confirmed' }, owner)).rejects.toBeInstanceOf(ForbiddenException);
    expect(model.findOne).toHaveBeenCalledWith({ 'guests.invite': invite, owner: owner.id });
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('still allows a signed-in non-owner to respond as the guest', async () => {
    const { model, service } = fixture({ ...plan, guests: [{ ...guest, status: 'Confirmed' }] });
    model.findOne.mockReturnValueOnce({ lean: async () => null });
    const result = await service.rsvp(invite, { status: 'Confirmed' }, { id: 'another-user', role: 'client' });
    expect(result.status).toBe('Confirmed');
    expect(result).not.toHaveProperty('organizer');
    expect(model.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('rejects a missing invitation on submission', async () => {
    const { service } = fixture(null);
    await expect(service.rsvp(invite, { status: 'Confirmed' })).rejects.toBeInstanceOf(NotFoundException);
  });

});

describe('Planner event details', () => {
  const event = { ...plan.event, date: '2099-02-20', venue: 'Garden Pavilion', time: '2:30 PM', totalGuests: 45 };

  it.each([['2:30 PM', '14:30'], ['12:00 am', '00:00'], ['12:00 PM', '12:00'], ['14:30', '14:30']])(
    'stores %s as %s and saves the planned guest total',
    async (time, expected) => {
      const { model, service } = fixture();
      await service.create(owner, { ...event, time });
      expect(model.create).toHaveBeenCalledWith(expect.objectContaining({
        event: { ...event, time: expected },
      }));
    },
  );

  it.each([-1, 2.5, '45'])('rejects invalid guest total %s', async totalGuests => {
    const { service } = fixture();
    await expect(service.create(owner, { ...event, totalGuests })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(['25:00', '13:00 PM', '2:99 PM'])('rejects invalid time %s', async time => {
    const { service } = fixture();
    await expect(service.create(owner, { ...event, time })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps the total when an older client omits it from an update', async () => {
    const { model, service } = fixture({ ...plan, event });
    await service.save(owner, plannerId.toString(), { revision: 3, event: { ...plan.event, date: event.date, venue: event.venue, time: '2:30 PM' } });
    expect(model.findOneAndUpdate.mock.calls[0]).toEqual([
      { _id: plannerId, owner: owner.id, revision: 3 },
      { $set: { event: { ...event, time: '14:30' } }, $inc: { revision: 1 } },
      { new: true },
    ]);
  });

  it('prefills the guest total when creating a plan from a booking', async () => {
    const orderId = new Types.ObjectId();
    const { model } = fixture();
    const orders = {
      findOne: jest.fn(() => ({ lean: async () => ({
        eventName: 'Reception', eventDate: new Date('2027-02-20'), eventTime: '14:30',
        eventAddress: 'Venue', currency: 'PKR', guests: 80,
      }) })),
    };
    const service = new PlannerService(model as never, orders as never, {} as never);
    await service.create(owner, { orderId: String(orderId) });
    expect(orders.findOne).toHaveBeenCalledWith({ _id: String(orderId), organizerId: owner.id });
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      { owner: owner.id, orderId: String(orderId) },
      { $setOnInsert: expect.objectContaining({ event: expect.objectContaining({ totalGuests: 80 }) }) },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  });

  it.each([{ date: '2000-01-01' }, { date: '2099-02-30' }, { date: '' },
    { time: '' }, { venue: '  ' }, { totalGuests: null }])('rejects incomplete or invalid new plans (%j)', async update => {
    const { model, service } = fixture();
    await expect(service.create(owner, { ...event, ...update })).rejects.toBeInstanceOf(BadRequestException);
    expect(model.create).not.toHaveBeenCalled();
  });

  it('rejects changing an existing event to a past date', async () => {
    const { model, service } = fixture({ ...plan, event });
    await expect(service.save(owner, plannerId.toString(), {
      revision: 3, event: { ...event, date: '2000-01-01' },
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('keeps the planned total private on an invitation link', async () => {
    const { service } = fixture({ ...plan, event });
    const result = await service.rsvp(invite);
    expect(result.event).not.toHaveProperty('totalGuests');
  });
});

describe('Planner guest contacts', () => {
  const updatedGuests = (phone: string) => [{ ...guest, id: 'guest-5678', phone }];

  it.each([
    ['+92 300 555 1234', '03005551234'],
    ['0300 555 1234', '03005551234'],
    ['+1 (202) 555-0123', '+12025550123'],
    ['2025550123', '+12025550123'],
    ['923005551234', '03005551234'],
    ['+1 (415) 555-0123', '+14155550123'],
    ['2125550123', '+12125550123'],
    ['(214) 555-0123', '+12145550123'],
    ['12025550123', '+12025550123'],
  ])('normalizes %s using signup rules', async (input, expected) => {
    const { model, service } = fixture();
    await service.save(owner, plannerId.toString(), { revision: 3, guests: updatedGuests(input) });
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: plannerId, owner: owner.id }),
      { $set: { guests: [expect.objectContaining({ phone: expected })] }, $inc: { revision: 1 } },
      { new: true },
    );
  });

  it.each(['', '+44 7700 900123', '0300', '1235550123'])('rejects invalid new phone %s for owners and editors', async phone => {
    const { model, service } = fixture();
    const body = { revision: 3, guests: updatedGuests(phone) };
    await expect(service.save(owner, plannerId.toString(), body)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.shared(plannerId.toString(), editor, body)).rejects.toBeInstanceOf(BadRequestException);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('allows adding a valid contact alongside a previously saved guest without a phone', async () => {
    const old = { ...guest, phone: '' };
    const { service } = fixture({ ...plan, guests: [old] });
    await expect(service.save(owner, plannerId.toString(), {
      revision: 3, guests: [old, ...updatedGuests('03005551234')],
    })).resolves.toBeDefined();
  });

  it('turns off only the chosen link on the selected event', async () => {
    const { model, service } = fixture();
    await service.share(owner, plannerId.toString(), { revision: 3, role: 'editor', revoke: true });
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: plannerId, owner: owner.id, revision: 3 },
      { $set: { share: { viewer } }, $inc: { revision: 1 } },
      { new: true },
    );
  });
});


describe('Phase 2 Guest List', () => {
  const revised = { ...guest, attendees: 3, checkedIn: 2, group: 'Neighbours' };

  it('returns legacy entries without email and defaults counts without a database write', async () => {
    const { model, service } = fixture();
    const owned = await service.get(owner, plannerId.toString());
    expect(owned.guests[0]).toMatchObject({ attendees: 1, checkedIn: 0, invite });
    expect(owned.guests[0]).not.toHaveProperty('email');
    for (const key of [viewer, editor]) {
      const shared = await service.shared(plannerId.toString(), key);
      expect(shared.guests[0]).toMatchObject({ attendees: 1, checkedIn: 0 });
      expect(shared.guests[0]).not.toHaveProperty('email');
      expect(shared.guests[0]).not.toHaveProperty('invite');
    }
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('saves custom groups, attendee counts, attendance and ignores submitted email and spoofed invitation', async () => {
    const { model, service } = fixture();
    await service.save(owner, plannerId.toString(), { revision: 3, guests: [
      { ...revised, invite: 'spoof', email: 'ignored@example.invalid' },
      { ...guest, id: 'guest-5678', phone: '+1 202 555 0123', group: ' neighbours ', attendees: 1 },
    ] });
    const rows = (model.findOneAndUpdate.mock.calls as unknown as any[][])[0][1].$set.guests;
    expect(rows[0]).toEqual({ id: guest.id, name: guest.name, phone: guest.phone, group: 'Neighbours',
      status: guest.status, notes: guest.notes, attendees: 3, checkedIn: 2, invite });
    expect(rows[1]).toMatchObject({ group: 'Neighbours', phone: '+12025550123', attendees: 1, checkedIn: 0 });
    expect(rows[1]).not.toHaveProperty('email');
    expect(rows[1]).not.toHaveProperty('invite');
  });

  it.each([{attendees:0},{attendees:2.5},{attendees:'3'},{attendees:1001},
    {checkedIn:-1},{checkedIn:4},{checkedIn:'2'},{checkedIn:1.5},{group:''},{group:'x'.repeat(61)}])(
    'rejects invalid owner and editor input (%j)', async patch => {
      const { model, service } = fixture();
      const body = { revision: 3, guests: [{ ...revised, ...patch }] };
      await expect(service.save(owner, plannerId.toString(), body)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.shared(plannerId.toString(), editor, body)).rejects.toBeInstanceOf(BadRequestException);
      expect(model.findOneAndUpdate).not.toHaveBeenCalled();
    });

  it('rejects duplicate normalized contacts across formats for owner and editor', async () => {
    const { model, service } = fixture();
    const body = { revision: 3, guests: [guest, { ...guest, id: 'guest-5678', phone: '+92 300 1234567' }] };
    await expect(service.save(owner, plannerId.toString(), body)).rejects.toThrow('Duplicate contact number');
    await expect(service.shared(plannerId.toString(), editor, body)).rejects.toThrow('Duplicate contact number');
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('allows unchanged legacy duplicate contacts, but no additional duplicate', async () => {
    const duplicate = { ...guest, id: 'guest-5678', phone: '+92 300 1234567' };
    const { service } = fixture({ ...plan, guests: [guest, duplicate] });
    await expect(service.save(owner, plannerId.toString(), { revision: 3, guests: [guest, duplicate] })).resolves.toBeDefined();
    await expect(service.save(owner, plannerId.toString(), { revision: 3, guests: [
      guest, duplicate, { ...guest, id: 'guest-9012' },
    ] })).rejects.toThrow('Duplicate contact number');
  });

  it('preserves attendance and attendee counts when older clients omit the new fields', async () => {
    const { model, service } = fixture({ ...plan, guests: [revised] });
    await service.shared(plannerId.toString(), editor, { revision: 3, guests: [{ ...guest, name: 'Updated' }] });
    expect((model.findOneAndUpdate.mock.calls as unknown as any[][])[0][1].$set.guests[0]).toMatchObject({
      name: 'Updated', attendees: 3, checkedIn: 2, invite,
    });
  });

  it('reuses existing guest invitations without rotating the links or exposing email', async () => {
    const second = { ...guest, id: 'guest-5678', phone: '03005551234', invite: undefined };
    const { model, service } = fixture({ ...plan, guests: [revised, second] });
    await service.invite(owner, plannerId.toString(), { revision: 3, guestIds: [guest.id, second.id] });
    const rows = (model.findOneAndUpdate.mock.calls as unknown as any[][])[0][1].$set.guests;
    expect(rows[0]).toMatchObject({ invite, attendees: 3, checkedIn: 2 });
    expect(rows[1].invite).toMatch(/^[\w-]{32}$/);
    expect(rows[0]).not.toHaveProperty('email');
    expect(rows[1]).not.toHaveProperty('email');
  });
});

describe('Invitation Studio public privacy', () => {
  const design = {
    id:'design-123', name:'Published', template:'custom', ratio:'portrait', language:'en',
    background:{kind:'solid',color:'#ffffff',color2:'#ffffff',pattern:'none',image:''},layers:[],
  };
  const legacy = {host:'',template:'Birthday',language:'en',font:'serif',color:'#780c60',photo:'',message:''};
  const studio = {version:1,designs:[{...design,name:'Private draft'}],published:design};
  it('exposes only the published snapshot to the guest and never drafts to viewer/editor',async()=>{
    const { service } = fixture({...plan,card:{...legacy,studio}});
    const result = await service.rsvp(invite);
    expect(result.card).toMatchObject({studio:{designs:[],published:design}});
    expect(JSON.stringify(result)).not.toContain('Private draft');
    expect(await service.shared(plannerId.toString(),editor)).not.toHaveProperty('card');
  });
  it('repairs a fixed guest label in the returned card without changing stored designs or RSVPs', async () => {
    const textLayer = { kind:'text', x:.12,y:.75,w:.76,h:.08,rotation:0,size:25,color:'#780c60',font:'serif',align:'center',bold:false };
    const published = { ...design, layers:[
      {...textLayer,id:'default-guest',binding:'guest',text:''},
      {...textLayer,id:'styled-guest',binding:'custom',text:'For Sara',color:'#123456',y:.82},
      {...textLayer,id:'custom-message',binding:'custom',text:'For our family'},
    ] };
    const mamaKey = 'm'.repeat(32);
    const saved = { ...plan, guests:[
      {...guest,status:'Confirmed'},
      {...guest,id:'guest-mama',name:'Mama',phone:'03009998888',invite:mamaKey,status:'Pending'}
    ], card:{...legacy,studio:{version:1,designs:[published],published}} };
    const { model, service } = fixture(saved);
    const sender = await service.rsvp(mamaKey, undefined, owner);
    const receiver = await service.rsvp(mamaKey);
    const other = await service.rsvp(invite);
    expect(sender).toMatchObject({guest:'Mama',status:'Pending',organizer:true});
    expect(receiver).toMatchObject({guest:'Mama',status:'Pending'});
    expect(receiver).not.toHaveProperty('organizer');
    expect(other).toMatchObject({guest:'Sara',status:'Confirmed'});
    expect(receiver.card).toMatchObject({studio:{published:{layers:[
      {...published.layers[1],binding:'guest',text:''},published.layers[2],
    ]}}});
    expect(receiver.card).toMatchObject({studio:{designs:[]}});
    const ownerPlan = await service.get(owner,plannerId.toString());
    expect(ownerPlan.card.studio?.published?.layers).toEqual([ {...published.layers[1],binding:'guest',text:''},published.layers[2] ]);
    expect(saved.card.studio.published.layers[1].text).toBe('For Sara');
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('preserves the recipient layer geometry while clearing stale bound text', async () => {
    const published = {...design,layers:[{id:'guest-layer',kind:'text',binding:'guest',text:'For Ali',x:.12,y:.75,w:.76,h:.08,rotation:0,size:25,color:'#780c60',font:'serif',align:'center',bold:false}]};
    const { service } = fixture({...plan,card:{...legacy,studio:{version:1,designs:[published],published}}});
    const result = await service.rsvp(invite);
    expect(result.card).toMatchObject({studio:{published:{layers:[{...published.layers[0],text:''}]}}});
  });
  it('preserves studio when an older owner updates legacy card fields',async()=>{
    const { service,model } = fixture({...plan,card:{...legacy,studio}});
    await service.save(owner,plannerId.toString(),{revision:3,card:{...legacy,host:'Changed'}});
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({$set:expect.objectContaining({card:expect.objectContaining({studio,host:'Changed'})})}),expect.anything());
  });
});

describe('Guest-specific invitation designs',()=>{
  const a={id:'design-aaa',name:'Ivory',template:'custom',ratio:'portrait',language:'en',background:{kind:'solid',color:'#ffffff',color2:'#ffffff',pattern:'none',image:''},layers:[]};
  const b={...a,id:'design-bbb',name:'Emerald',background:{...a.background,color:'#114433'}};
  const baseCard={host:'Ahmed',template:'Birthday',language:'en',font:'serif',color:'#780c60',photo:'',message:''};
  const card={...baseCard,studio:{version:1,designs:[a,b],published:a}};
  const second={...guest,id:'guest-2222',name:'Mama',phone:'03009998888',invite:undefined};
  function stateful(initial:any){
    let state=initial;
    const model={
      findOne:jest.fn(()=>({lean:async()=>state})),
      findOneAndUpdate:jest.fn((filter:any,update:any)=>({lean:async()=>{
        if(filter.revision!==state.revision)return null;
        state={...state,...update.$set,revision:state.revision+1};
        return state;
      }})),
    };
    return {service:new PlannerService(model as never,{} as never,{} as never),state:()=>state};
  }
  it('assigns distinct designs and retains the card after changing or deleting the default',async()=>{
    const {service,state}=stateful({...plan,card,guests:[{...guest,status:'Confirmed'},second]});
    await service.invite(owner,plannerId.toString(),{revision:3,guestIds:[guest.id],designId:a.id});
    await service.invite(owner,plannerId.toString(),{revision:4,guestIds:[second.id],designId:b.id});
    const secondKey=state().guests[1].invite;
    await service.save(owner,plannerId.toString(),{revision:5,card:{...baseCard,studio:{version:1,designs:[b],published:b}}});
    expect((await service.rsvp(invite)).card.studio?.published?.id).toBe(a.id);
    expect((await service.rsvp(secondKey)).card.studio?.published?.id).toBe(b.id);
    expect((await service.rsvp(invite)).card.studio?.designs).toEqual([]);
    expect((await service.rsvp(invite)).status).toBe('Confirmed');
    expect(await service.shared(plannerId.toString(),viewer)).not.toHaveProperty('invitationDesigns');
    expect((await service.shared(plannerId.toString(),viewer)).guests[0]).not.toHaveProperty('invitationDesign');
    await service.invite(owner,plannerId.toString(),{revision:6,guestIds:[guest.id]});
    expect((await service.rsvp(invite)).card.studio?.published?.id).toBe(a.id);
    await service.invite(owner,plannerId.toString(),{revision:7,guestIds:[guest.id],designId:b.id});
    expect(state().guests[0].invite).toBe(invite);
    expect((await service.rsvp(invite)).status).toBe('Confirmed');
    expect((await service.rsvp(invite)).card.studio?.published?.id).toBe(b.id);
    expect(Object.keys(state().invitationDesigns)).toHaveLength(1);
  });
  it('freezes existing legacy links on a default change and rejects a non-event design',async()=>{
    const {service,state}=stateful({...plan,card});
    await service.save(owner,plannerId.toString(),{revision:3,card:{...card,studio:{...card.studio,published:b}}});
    expect((await service.rsvp(invite)).card.studio?.published?.id).toBe(a.id);
    await expect(service.invite(owner,plannerId.toString(),{revision:4,guestIds:[guest.id],designId:'foreign-design'})).rejects.toBeInstanceOf(BadRequestException);
    expect(state().revision).toBe(4);
  });
});

describe('Organizer-confirmed invitation sending', () => {
  const at = '2026-12-30T10:00:00.000Z';
  it('records Sent only through an owner action and keeps RSVP and token intact', async () => {
    const { model, service } = fixture();
    await service.markInvitationSent(owner, plannerId.toString(), { guestId: guest.id, revision: 3 });
    expect(model.findOne).toHaveBeenCalledWith({ _id: plannerId.toString(), owner: owner.id });
    const [filter, update] = model.findOneAndUpdate.mock.calls[0] as unknown as [any, any];
    expect(filter).toMatchObject({ owner: owner.id, revision: 3 });
    expect(update.$set.guests[0]).toMatchObject({ id: guest.id, status: 'Pending', invite, invitationSentAt: expect.any(String) });
    expect(Number.isNaN(Date.parse(update.$set.guests[0].invitationSentAt))).toBe(false);
  });
  it('rejects unauthorized, stale, missing guest and unprepared invitations', async () => {
    const { service, model } = fixture();
    await expect(service.markInvitationSent(owner, plannerId.toString(), { guestId: guest.id, revision: 2 })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.markInvitationSent(owner, plannerId.toString(), { guestId: 'guest-other', revision: 3 })).rejects.toBeInstanceOf(NotFoundException);
    const unprepared = fixture({ ...plan, guests: [{ ...guest, invite: undefined }] });
    await expect(unprepared.service.markInvitationSent(owner, plannerId.toString(), { guestId: guest.id, revision: 3 })).rejects.toBeInstanceOf(BadRequestException);
    const other = fixture(null);
    await expect(other.service.markInvitationSent({ ...owner, id: 'another-user' }, plannerId.toString(), { guestId: guest.id, revision: 3 })).rejects.toBeInstanceOf(NotFoundException);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
    expect(other.model.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it.each(['Pending', 'Confirmed', 'Declined'])('is idempotent and does not replace a %s response', async status => {
    const { model, service } = fixture({ ...plan, guests: [{ ...guest, status, invitationSentAt: at }] });
    const result = await service.markInvitationSent(owner, plannerId.toString(), { guestId: guest.id, revision: 3 });
    expect(result.guests[0]).toMatchObject({ status, invite, invitationSentAt: at });
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('preserves the server-owned timestamp when editing guests and ignores spoofed timestamps', async () => {
    const { model, service } = fixture({ ...plan, guests: [{ ...guest, invitationSentAt: at }] });
    await service.save(owner, plannerId.toString(), { revision: 3, guests: [{ ...guest, invitationSentAt: 'spoof' }] });
    const [, update] = model.findOneAndUpdate.mock.calls[0] as unknown as [any, any];
    expect(update.$set.guests[0].invitationSentAt).toBe(at);
    const pending = fixture();
    await pending.service.save(owner, plannerId.toString(), { revision: 3, guests: [{ ...guest, invitationSentAt: at }] });
    const [, pendingUpdate] = pending.model.findOneAndUpdate.mock.calls[0] as unknown as [any, any];
    expect(pendingUpdate.$set.guests[0]).not.toHaveProperty('invitationSentAt');
  });
  it('does not mark generated links as sent and does not expose send tracking on a guest link', async () => {
    const { model, service } = fixture();
    await service.invite(owner, plannerId.toString(), { revision: 3, guestIds: [guest.id] });
    const [, update] = model.findOneAndUpdate.mock.calls[0] as unknown as [any, any];
    expect(update.$set.guests[0]).not.toHaveProperty('invitationSentAt');
    const sent = fixture({ ...plan, guests: [{ ...guest, invitationSentAt: at }] });
    expect(await sent.service.rsvp(invite)).not.toHaveProperty('invitationSentAt');
    expect(await sent.service.rsvp(invite, undefined, owner)).toHaveProperty('invitationSentAt', at);
    expect((await sent.service.shared(plannerId.toString(), viewer)).guests[0]).toHaveProperty('invitationSentAt', at);
  });
});
