import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { PlannerService } from './planner.service';
jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined }));

const plannerId = new Types.ObjectId();
const owner = { id: new Types.ObjectId().toString(), role: 'organizer' };
const viewer = 'v'.repeat(32), editor = 'e'.repeat(32), invite = 'i'.repeat(32);
const guest = { id: 'guest-1234', name: 'Sara', email: 'sara@example.com', phone: '03001234567', group: 'Family', status: 'Pending', notes: 'Private note', invite };
const plan = {
  _id: plannerId, owner: owner.id, revision: 3, share: { viewer, editor }, guests: [guest], expenses: [],
  event: { name: 'Birthday', date: '2027-02-20', currency: 'PKR' }, card: { template: 'Birthday' },
};

function fixture(result: unknown = plan) {
  const model = {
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
      { $set: { guests: [{ ...guest, name: 'Sara Khan' }] }, $inc: { revision: 1 } },
      { new: true },
    );
  });

  it('updates the matching guest and returns no contacts or notes', async () => {
    const { model, service } = fixture({ ...plan, guests: [{ ...guest, status: 'Confirmed' }] });
    const result = await service.rsvp(invite, { status: 'Confirmed' });
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      { 'guests.invite': invite }, { $set: { 'guests.$.status': 'Confirmed' }, $inc: { revision: 1 } }, { new: true },
    );
    expect(result).toEqual({ guest: 'Sara', event: plan.event, card: plan.card, status: 'Confirmed' });
  });
});
