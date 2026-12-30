import { normalizeMarketplacePhone } from '../common/utils/marketplace-phone';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { createHash, randomBytes } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { NotificationService } from '../notifications/notifications.service';
import { Order } from '../schemas/order.schema';
import { InvitationStudio, validateInvitationStudio, personalizeRecipientDesign } from './invitation-studio';

export const categories = ['Venue', 'Catering', 'Decor', 'Photography', 'Dress', 'Makeup', 'Cards', 'Transport', 'Other'] as const;
export const groups = ['Family', 'Friends', 'Colleagues', 'Dulha side', 'Dulhan side', 'Other'] as const;
export const statuses = ['Pending', 'Confirmed', 'Declined'] as const;
export const templates = ['Shaadi', 'Mehndi', 'Barat', 'Walima', 'Birthday', 'Engagement', 'Corporate'] as const;
type Status = typeof statuses[number];
type Category = typeof categories[number];
type Template = typeof templates[number];
type User = { id: string; role: string };
type Guest = { id: string; name: string; phone: string; group: string; status: Status; notes: string;
  attendees?: number; checkedIn?: number; invite?: string; invitationDesign?: string; invitationSentAt?: string; email?: string /* legacy stored value only */ };
const MAX_GUEST_PARTY = 1000;
const normalizedGuestPhone = (phone: string) =>
  normalizeMarketplacePhone(phone, 'PK') ?? normalizeMarketplacePhone(phone, 'US');
function guestForResponse(guest: Guest) {
  const attendees = Number.isSafeInteger(guest.attendees) && guest.attendees! >= 1 && guest.attendees! <= MAX_GUEST_PARTY ? guest.attendees! : 1;
  const checkedIn = Number.isSafeInteger(guest.checkedIn) && guest.checkedIn! >= 0 && guest.checkedIn! <= attendees ? guest.checkedIn! : 0;
  const { email: _legacyEmail, ...rest } = guest;
  return { ...rest, attendees, checkedIn };
}
function plannerForResponse(planner: Planner): Planner {
  const guests = (planner.guests ?? []).map(guestForResponse);
  const studio = planner.card?.studio;
  if (!studio) return { ...planner, guests };
  const names = guests.map(guest => guest.name);
  return { ...planner, guests, card: { ...planner.card, studio: {
    ...studio, designs: studio.designs.map(design => personalizeRecipientDesign(design, names)),
    ...(studio.published && { published: personalizeRecipientDesign(studio.published, names) }),
  } } };
}
type Expense = { id: string; category: Category; vendor: string; estimate: number; actual: number; paid: number; due: string; remind: boolean; remindedFor?: string };
type Task = { id: string; title: string; date: string; done: boolean };
type Event = { name: string; date: string; time: string; venue: string; totalGuests?: number; currency: 'PKR' | 'USD' };
type Card = { host: string; template: Template; language: 'en' | 'ur'; color: string; font: 'serif' | 'sans-serif'; photo: string; message: string; studio?: InvitationStudio };
type Planner = {
  _id: Types.ObjectId; owner: string; revision: number; orderId?: string;
  event: Event; card: Card; guests: Guest[]; expenses: Expense[];
  budget: number; limits: Partial<Record<Category, number>>; tasks: Task[];
  share: { viewer?: string; editor?: string };
  invitationDesigns?: Record<string, Card>;
};
// Only a single rendered design is kept per snapshot, deduplicated across guests.
function invitationCard(card: Card, names: string[], designId?: string): Card {
  const { studio, ...legacy } = card;
  const design = designId ? studio?.designs.find(item => item.id === designId) : studio?.published;
  if (designId && !design) throw new BadRequestException('Choose a saved design for this event.');
  return design ? { ...legacy, photo: '', studio: { version: 1, designs: [], published: personalizeRecipientDesign(design, names) } } : legacy;
}
function assignInvitationCard(snapshots: Record<string, Card>, card: Card): string {
  const key = createHash('sha256').update(JSON.stringify(card)).digest('hex');
  snapshots[key] = card;
  return key;
}
function retainedInvitationCards(snapshots: Record<string, Card>, guests: Guest[]) {
  const retained = Object.fromEntries(guests.flatMap(guest =>
    guest.invite && guest.invitationDesign && snapshots[guest.invitationDesign]
      ? [[guest.invitationDesign, snapshots[guest.invitationDesign]]] : []));
  if (Buffer.byteLength(JSON.stringify(retained), 'utf8') > 4_000_000) {
    throw new BadRequestException('Too many invitation photo versions for this event. Reduce image sizes or remove unused guest invitations.');
  }
  return retained;
}
type Row = Record<string, unknown>;
const token = () => randomBytes(24).toString('base64url');
const text = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const record = (v: unknown): Row => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new BadRequestException('Invalid planner data');
  return v as Row;
};
const required = (v: unknown, max: number, label: string) => {
  const value = text(v, max);
  if (!value) throw new BadRequestException(label + ' is required');
  return value;
};
const id = (v: unknown) => {
  const value = text(v, 60);
  if (!/^[\w-]{8,60}$/.test(value)) throw new BadRequestException('Invalid row ID');
  return value;
};
const money = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e9) throw new BadRequestException('Invalid amount');
  return Math.round(v * 100) / 100;
};
const dateOnly = (v: unknown) => {
  const value = text(v, 10);
  if (value && (!/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)))) {
    throw new BadRequestException('Invalid date');
  }
  return value;
};
function validatePlanDate(date: string, zone: unknown) {
  if (!date) throw new BadRequestException('Event date is required');
  const parsed = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new BadRequestException('Invalid event date');
  }
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en', {
      timeZone: text(zone, 100) || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
  } catch {
    throw new BadRequestException('Invalid time zone');
  }
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  if (date < [values.year, values.month, values.day].join('-')) {
    throw new BadRequestException('Event date cannot be in the past');
  }
}
function eventTime(value: unknown) {
  const time = text(value, 30);
  if (!time) return '';
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(time);
  if (!match) throw new BadRequestException('Enter a valid event time, such as 2:00 PM');
  const hours = Number(match[1]), minutes = Number(match[2]), period = match[3]?.toUpperCase();
  if (minutes > 59 || (period ? hours < 1 || hours > 12 : hours > 23)) {
    throw new BadRequestException('Enter a valid event time, such as 2:00 PM');
  }
  const hour = period ? hours % 12 + (period === 'PM' ? 12 : 0) : hours;
  return String(hour).padStart(2, '0') + ':' + match[2];
}
function totalGuests(value: unknown) {
  if (value == null || value === '') return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new BadRequestException('Total guests must be a non-negative whole number');
  }
  return value;
}
const choice = <T extends string>(v: unknown, choices: readonly T[]): T => {
  if (!choices.includes(v as T)) throw new BadRequestException('Invalid selection');
  return v as T;
};
function collection<T extends { id: string }>(value: unknown, limit: number, convert: (row: Row) => T): T[] {
  if (!Array.isArray(value) || value.length > limit) throw new BadRequestException('Too many or invalid entries');
  const rows = value.map(item => convert(record(item)));
  if (new Set(rows.map(item => item.id)).size !== rows.length) throw new BadRequestException('Duplicate entries');
  return rows;
}

@Injectable()
export class PlannerService {
  private readonly logger = new Logger(PlannerService.name);
  constructor(
    @InjectModel('EventPlanner') private readonly planners: Model<Planner>,
    @InjectModel(Order.name) private readonly orders: Model<Order>,
    private readonly notifications: NotificationService,
  ) {}

  private owner(user: User) {
    if (!['client', 'organizer'].includes(user.role?.toLowerCase())) throw new ForbiddenException('Only clients can create a planner');
    return user.id;
  }

  async list(user: User) {
    const owner = this.owner(user);
    const [plans, orders] = await Promise.all([
      this.planners.find({ owner }).select('event orderId').sort({ updatedAt: -1 }).lean(),
      this.orders.find({ organizerId: owner }).select('eventName eventDate eventTime eventAddress currency').sort({ eventDate: -1 }).limit(200).lean(),
    ]);
    return { plans, orders };
  }

  async create(user: User, body: unknown) {
    const owner = this.owner(user), input = record(body);
    const orderId = text(input.orderId, 24);
    let event: Event;
    if (orderId) {
      if (!Types.ObjectId.isValid(orderId)) throw new BadRequestException('Invalid event ID');
      const order = await this.orders.findOne({ _id: orderId, organizerId: owner }).lean();
      if (!order) throw new NotFoundException('Event not found');
      event = { name: order.eventName, date: order.eventDate.toISOString().slice(0, 10), time: order.eventTime, venue: order.eventAddress, totalGuests: order.guests, currency: order.currency || 'PKR' };
    } else {
      event = this.event(input);
      validatePlanDate(event.date, input.timeZone);
      if (!event.time || !event.venue || event.totalGuests === undefined) {
        throw new BadRequestException('Time, venue and total guests are required');
      }
    }
    const data = { owner, event, card: { host: '', template: 'Birthday', language: 'en', color: '#780c60', font: 'serif', photo: '', message: '' } };
    if (orderId) {
      const planner = await this.planners.findOneAndUpdate({ owner, orderId }, { $setOnInsert: { ...data, orderId } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
      return planner && plannerForResponse(planner);
    }
    return plannerForResponse((await this.planners.create(data)).toObject());
  }

  async get(user: User, plannerId: string) {
    const owner = this.owner(user);
    const planner = Types.ObjectId.isValid(plannerId) && await this.planners.findOne({ _id: plannerId, owner }).lean();
    if (!planner) throw new NotFoundException('Planner not found');
    return plannerForResponse(planner);
  }

  private event(input: Row): Event {
    const guestTotal = totalGuests(input.totalGuests);
    return {
      name: required(input.name, 120, 'Event name'), date: dateOnly(input.date),
      time: eventTime(input.time), venue: text(input.venue, 200),
      currency: choice(input.currency, ['PKR', 'USD'] as const),
      ...(guestTotal !== undefined && { totalGuests: guestTotal }),
    };
  }

  private guests(value: unknown, previous: Guest[]) {
    const byId = new Map(previous.map(guest => [guest.id, guestForResponse(guest)]));
    const groupNames = new Map<string, string>(groups.map(group => [group.toLowerCase(), group]));
    for (const guest of previous) {
      if (!groupNames.has(guest.group.toLowerCase())) groupNames.set(guest.group.toLowerCase(), guest.group);
    }
    const next = collection(value, 1000, row => {
      const key = id(row.id);
      const oldGuest = byId.get(key);
      const rawPhone = text(row.phone, 40);
      const phone = normalizedGuestPhone(rawPhone);
      if (!phone && (!oldGuest || rawPhone !== oldGuest.phone)) {
        throw new BadRequestException('Each guest needs a valid Pakistan mobile or USA phone number');
      }
      const group = typeof row.group === 'string' ? row.group.trim() : '';
      if (!group || group.length > 60) throw new BadRequestException('Guest group must be 1–60 characters');
      const groupKey = group.toLowerCase();
      if (!groupNames.has(groupKey)) groupNames.set(groupKey, group);
      const attendees = 'attendees' in row ? row.attendees : oldGuest?.attendees ?? 1;
      const checkedIn = 'checkedIn' in row ? row.checkedIn : oldGuest?.checkedIn ?? 0;
      if (typeof attendees !== 'number' || !Number.isSafeInteger(attendees) || attendees < 1 || attendees > MAX_GUEST_PARTY) {
        throw new BadRequestException('Attendee count must be a whole number from 1 to 1,000');
      }
      if (typeof checkedIn !== 'number' || !Number.isSafeInteger(checkedIn) || checkedIn < 0 || checkedIn > attendees) {
        throw new BadRequestException('Checked-in count must be between zero and the attendee count');
      }
      return { id: key, name: required(row.name, 100, 'Guest name'), phone: phone ?? rawPhone,
        group: groupNames.get(groupKey)!, status: oldGuest?.invite && oldGuest.status !== 'Pending' ? oldGuest.status : choice(row.status, statuses), notes: text(row.notes, 500),
        attendees, checkedIn, ...(oldGuest?.invite && { invite: oldGuest.invite, ...(oldGuest.invitationDesign && { invitationDesign: oldGuest.invitationDesign }), ...(oldGuest.invitationSentAt && { invitationSentAt: oldGuest.invitationSentAt }) }) };
    });
    const seen = new Map<string, Guest[]>();
    for (const guest of next) {
      const phone = normalizedGuestPhone(guest.phone);
      if (!phone) continue;
      const matches = seen.get(phone) ?? [];
      matches.push(guest);
      seen.set(phone, matches);
    }
    for (const [phone, matches] of seen) {
      // Existing duplicate contacts may be corrected gradually; never introduce
      // a new duplicate, including a different spelling of the same number.
      if (matches.length > 1 && matches.some(guest => normalizedGuestPhone(byId.get(guest.id)?.phone ?? '') !== phone)) {
        throw new BadRequestException('Duplicate contact number: ' + phone);
      }
    }
    return next;
  }

  async save(user: User, plannerId: string, body: unknown) {
    const input = record(body), planner = await this.get(user, plannerId);
    const updates: Partial<Planner> = {};
    if ('event' in input) {
      const event = record(input.event);
      updates.event = this.event(event);
      if (updates.event.date !== planner.event.date) validatePlanDate(updates.event.date, event.timeZone);
      if (!('totalGuests' in event) && planner.event.totalGuests !== undefined) {
        updates.event.totalGuests = planner.event.totalGuests;
      }
      if (planner.orderId) updates.event.currency = planner.event.currency;
    }
    if ('guests' in input) updates.guests = this.guests(input.guests, planner.guests);
    if ('budget' in input) updates.budget = money(input.budget);
    if ('limits' in input) {
      const limits = record(input.limits);
      updates.limits = Object.fromEntries(categories.filter(category => category in limits).map(category => [category, money(limits[category])]));
    }
    if ('expenses' in input) {
      const previous = new Map(planner.expenses.map(expense => [expense.id, expense]));
      updates.expenses = collection(input.expenses, 300, row => {
        const key = id(row.id), actual = money(row.actual), paid = money(row.paid);
        if (paid > actual) throw new BadRequestException('Paid amount cannot exceed actual cost');
        return { id: key, category: choice(row.category, categories), vendor: text(row.vendor, 120),
          estimate: money(row.estimate), actual, paid, due: dateOnly(row.due), remind: row.remind === true,
          remindedFor: previous.get(key)?.remindedFor };
      });
    }
    if ('tasks' in input) updates.tasks = collection(input.tasks, 200, row => ({
      id: id(row.id), title: required(row.title, 120, 'Task'), date: dateOnly(row.date), done: row.done === true,
    }));
    if ('card' in input) {
      const card = record(input.card), color = text(card.color, 7), photo = text(card.photo, 500000);
      if (!/^#[\da-f]{6}$/i.test(color) || (photo && !/^data:image\/jpeg;base64,[A-Za-z\d+/=]+$/.test(photo))) {
        throw new BadRequestException('Invalid card color or photo');
      }
      updates.card = { host: text(card.host, 100), template: choice(card.template, templates),
        language: choice(card.language, ['en', 'ur'] as const), font: choice(card.font, ['serif', 'sans-serif'] as const),
        color, photo, message: text(card.message, 400),
        ...('studio' in card ? { studio: validateInvitationStudio(card.studio) } : planner.card.studio ? { studio: planner.card.studio } : {}) };
    }
    // Freeze old, unassigned links before the default card is changed or deleted.
    if (updates.card || updates.guests) {
      const snapshots = { ...planner.invitationDesigns };
      const guests = updates.guests ?? planner.guests;
      if (updates.card && guests.some(guest => guest.invite && !guest.invitationDesign)) {
        const key = assignInvitationCard(snapshots, invitationCard(planner.card, planner.guests.map(guest => guest.name)));
        updates.guests = guests.map(guest => guest.invite && !guest.invitationDesign ? { ...guest, invitationDesign: key } : guest);
      }
      if (Object.keys(snapshots).length) updates.invitationDesigns = retainedInvitationCards(snapshots, updates.guests ?? guests);
    }
    if (!Object.keys(updates).length) throw new BadRequestException('No planner changes supplied');
    return this.update(planner, input.revision, updates);
  }

  private async update(planner: Planner, revision: unknown, updates: Partial<Planner>, extra = {}) {
    if (revision !== planner.revision) throw new ConflictException('The planner changed. Reload before saving.');
    const result = await this.planners.findOneAndUpdate(
      { _id: planner._id, owner: planner.owner, revision, ...extra },
      { $set: updates, $inc: { revision: 1 } }, { new: true },
    ).lean();
    if (!result) throw new ConflictException('The planner changed. Reload before saving.');
    return plannerForResponse(result);
  }

  async share(user: User, plannerId: string, body: unknown) {
    const planner = await this.get(user, plannerId), input = record(body);
    const role = choice(input.role, ['viewer', 'editor'] as const);
    const share = { ...planner.share };
    if (input.revoke === true) delete share[role];
    else share[role] = token();
    return this.update(planner, input.revision, { share });
  }

  async invite(user: User, plannerId: string, body: unknown) {
    const planner = await this.get(user, plannerId), input = record(body);
    if (!Array.isArray(input.guestIds) || !input.guestIds.length || input.guestIds.length > 1000) throw new BadRequestException('Select guests');
    const keys = new Set(input.guestIds.map(id));
    if ([...keys].some(key => !planner.guests.some(guest => guest.id === key))) throw new NotFoundException('Guest not found');
    const explicit = 'designId' in input;
    const designId = input.designId === null ? undefined : explicit ? id(input.designId) : undefined;
    const snapshots = { ...planner.invitationDesigns };
    const card = invitationCard(planner.card, planner.guests.map(guest => guest.name), designId);
    const guests = planner.guests.map(guest => {
      if (!keys.has(guest.id)) return guest;
      if (!explicit && guest.invite && guest.invitationDesign && snapshots[guest.invitationDesign]) return guest;
      return { ...guest, invite: guest.invite ?? token(), invitationDesign: assignInvitationCard(snapshots, card) };
    });
    return this.update(planner, input.revision, { guests, invitationDesigns: retainedInvitationCards(snapshots, guests) });
  }

  // This is an organizer confirmation, not a WhatsApp delivery receipt.
  // Creating, copying or exporting a link must never record it as sent.
  async markInvitationSent(user: User, plannerId: string, body: unknown) {
    const input = record(body), planner = await this.get(user, plannerId);
    const guestId = id(input.guestId);
    const guest = planner.guests.find(row => row.id === guestId);
    if (!guest) throw new NotFoundException('Guest not found');
    if (!guest.invite) throw new BadRequestException('Prepare the invitation before marking it sent.');
    if (guest.invitationSentAt || guest.status !== 'Pending') return planner;
    const guests = planner.guests.map(row => row.id === guestId
      ? { ...row, invitationSentAt: new Date().toISOString() } : row);
    return this.update(planner, input.revision, { guests });
  }

  async shared(plannerId: string, key: string, body?: unknown) {
    if (!Types.ObjectId.isValid(plannerId) || !/^[\w-]{32}$/.test(key)) throw new NotFoundException('Guest list not found');
    const access = { $or: [{ 'share.viewer': key }, { 'share.editor': key }] };
    let planner = await this.planners.findOne({ _id: plannerId, ...access }).lean();
    if (!planner) throw new NotFoundException('Guest list not found');
    const role = planner.share.editor === key ? 'editor' : 'viewer';
    if (body !== undefined) {
      if (role !== 'editor') throw new ForbiddenException('This link is view-only');
      const input = record(body);
      planner = await this.update(planner, input.revision, { guests: this.guests(input.guests, planner.guests) }, { 'share.editor': key });
    }
    return { role, revision: planner.revision, name: planner.event.name, guests: planner.guests.map(guestForResponse).map(({ invite, invitationDesign, ...guest }) => guest) };
  }

  async rsvp(key: string, body?: unknown, user?: User) {
    if (!/^[\w-]{32}$/.test(key)) throw new NotFoundException('Invitation not found');
    const filter = { 'guests.invite': key };
    let planner: Planner | null;
    if (body !== undefined) {
      if (user) {
        const owned = await this.planners.findOne({ ...filter, owner: user.id }).lean();
        if (owned) throw new ForbiddenException('Organizers cannot respond to their own invitations');
      }
      const status = choice(record(body).status, ['Confirmed', 'Declined'] as const);
      planner = await this.planners.findOneAndUpdate({ guests: { $elemMatch: { invite: key, status: 'Pending' } } }, {
        $set: { 'guests.$.status': status }, $inc: { revision: 1 },
      }, { new: true }).lean();
      // A repeated or concurrent submission returns the original response.
      if (!planner) planner = await this.planners.findOne(filter).lean();
    } else planner = await this.planners.findOne(filter).lean();
    const guest = planner?.guests.find(row => row.invite === key);
    if (!guest || !planner) throw new NotFoundException('Invitation not found');
    const { name, date, time, venue, currency } = planner.event;
    // The link resolves its assigned snapshot, not the latest event default.
    const snapshot = guest.invitationDesign && planner.invitationDesigns?.[guest.invitationDesign];
    const card = invitationCard(snapshot || planner.card, planner.guests.map(row => row.name));
    return { event: { name, date, time, venue, currency }, card, guest: guest.name, status: guest.status,
      ...(user && String(planner.owner) === user.id ? { organizer: true, plannerId: String(planner._id), guestId: guest.id, ...(guest.invitationSentAt && { invitationSentAt: guest.invitationSentAt }) } : {}) };
  }

  @Cron('*/15 * * * *')
  async remindPayments() {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    const due = { $gte: today, $lte: tomorrow };
    const cursor = this.planners.find({ expenses: { $elemMatch: { remind: true, due } } }).select('owner event expenses').lean().cursor();
    for await (const plan of cursor) {
      for (const expense of plan.expenses) {
        if (!expense.remind || expense.paid >= expense.actual || expense.due < today || expense.due > tomorrow || expense.remindedFor === expense.due) continue;
        const claim = await this.planners.updateOne({
          _id: plan._id, expenses: { $elemMatch: { id: expense.id, due: expense.due, remind: true, paid: expense.paid, actual: expense.actual, remindedFor: { $ne: expense.due } } },
        }, { $set: { 'expenses.$.remindedFor': expense.due }, $inc: { revision: 1 } });
        if (!claim.modifiedCount) continue;
        try {
          await this.notifications.notifyUser(plan.owner, 'Vendor payment due', (expense.vendor || expense.category) + ' · ' + plan.event.name + ' · ' + expense.due, 'planner-payment');
        } catch {
          await this.planners.updateOne({ _id: plan._id, expenses: { $elemMatch: { id: expense.id, remindedFor: expense.due } } }, { $unset: { 'expenses.$.remindedFor': '' }, $inc: { revision: 1 } });
          this.logger.warn('Could not persist a planner payment reminder');
        }
      }
    }
  }
}
