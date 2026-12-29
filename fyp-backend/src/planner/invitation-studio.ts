import { BadRequestException } from '@nestjs/common';

// Stored inside the existing Planner.card Mixed field; no database migration.
export const STUDIO_LIMIT = 2_500_000;
const templates = ['royal-wedding','mehndi','nikah','barat','walima','engagement','birthday','anniversary','baby-shower','graduation','corporate','celebration','royal-emerald','minimal-ivory','floral-luxury','marigold-mehndi','pearl-nikah','art-deco','velvet-anniversary','garden-birthday','starlight-baby','graduation-gala','corporate-elite','evening-soiree','silk-ivory','olive-vellum','rose-champagne','orchid-noir','midnight-gatsby','champagne-deco','mughal-jade','sapphire-nikah','saffron-paisley','indigo-blockprint','modern-monogram','linen-celebration','satin-rose','emerald-satin','lunar-pearl','midnight-orbit','terracotta-birthday','coastal-brunch','laurel-honours','navy-commencement','graphite-forum','white-studio','bistro-evening','burgundy-reserve','custom','legacy'] as const;
const patterns = ['none','floral','arch','ornate','confetti','geometry','stars','dots','waves','leaves','art-royal','art-mehndi','art-nikah','art-barat','art-walima','art-engagement','art-birthday','art-anniversary','art-baby','art-graduation','art-corporate','art-celebration','art-royal-emerald','art-minimal-ivory','art-floral-luxury','art-marigold-mehndi','art-pearl-nikah','art-art-deco','art-velvet-anniversary','art-garden-birthday','art-starlight-baby','art-graduation-gala','art-corporate-elite','art-evening-soiree','art-silk-ivory','art-olive-vellum','art-rose-champagne','art-orchid-noir','art-midnight-gatsby','art-champagne-deco','art-mughal-jade','art-sapphire-nikah','art-saffron-paisley','art-indigo-blockprint','art-modern-monogram','art-linen-celebration','art-satin-rose','art-emerald-satin','art-lunar-pearl','art-midnight-orbit','art-terracotta-birthday','art-coastal-brunch','art-laurel-honours','art-navy-commencement','art-graphite-forum','art-white-studio','art-bistro-evening','art-burgundy-reserve'] as const;
const fonts = ['serif','sans','calligraphy','urdu'] as const;
const bindings = ['custom','event','date','time','venue','guest','host','heading','message'] as const;
const elements = ['flower','leaf','heart','star','border','line','ornament','frame'] as const;
type Row = Record<string, unknown>;
const fail = (message: string): never => { throw new BadRequestException('Invitation Studio: ' + message); };
const object = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : fail('invalid design object');
function pick<T extends string>(value: unknown, options: readonly T[]): T {
  return options.includes(value as T) ? value as T : fail('invalid design selection');
}
function string(value: unknown, max: number): string {
  return typeof value === 'string' && value.length <= max ? value : fail('invalid text length');
}
function identifier(value: unknown): string {
  const id = string(value, 60);
  return /^[A-Za-z0-9_-]{8,60}$/.test(id) ? id : fail('invalid ID');
}
function number(value: unknown, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fail('invalid layer dimensions');
}
function color(value: unknown): string {
  const hex = string(value, 7);
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex : fail('invalid color');
}
function jpeg(value: unknown): string {
  const data = string(value, 350_000);
  if (!data) return '';
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match || match[1].length % 4) return fail('only bounded JPEG images are supported');
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length-2] !== 255 || bytes[bytes.length-1] !== 217) return fail('invalid JPEG image');
  return data;
}
function list<T extends {id: string}>(value: unknown, max: number, convert: (value: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) return fail('too many designs or layers');
  const rows = value.map(convert);
  if (new Set(rows.map(row => row.id)).size !== rows.length) return fail('duplicate design or layer IDs');
  return rows;
}
function layer(value: unknown) {
  const row = object(value), kind = pick(row.kind, ['text','image','element','qr'] as const);
  const base = { id: identifier(row.id), kind, x: number(row.x, 0, 1), y: number(row.y, 0, 1),
    w: number(row.w, .03, 1), h: number(row.h, .03, 1), rotation: number(row.rotation, -180, 180),
    ...(row.locked === undefined ? {} : { locked: row.locked === true }) };
  if (kind === 'text') return { ...base, binding: pick(row.binding, bindings), text: string(row.text, 500),
    color: color(row.color), font: pick(row.font, fonts), size: number(row.size, 12, 144),
    align: pick(row.align, ['left','center','right'] as const), bold: row.bold === true };
  if (kind === 'image') return { ...base, image: jpeg(row.image) || fail('photo is required'),
    ...(row.opacity === undefined ? {} : { opacity: number(row.opacity, 0, 1) }),
    ...(row.fit === undefined ? {} : { fit: pick(row.fit, ['contain','cover'] as const) }) };
  if (kind === 'element') return { ...base, element: pick(row.element, elements), color: color(row.color) };
  return base; // QR links are derived from the guest token at rendering time, never stored in drafts.
}
function design(value: unknown) {
  const row = object(value), bg = object(row.background);
  const name = string(row.name, 80).trim();
  const kind=pick(bg.kind, ['solid','gradient','pattern','image'] as const), image=jpeg(bg.image);
  if(kind==='image'&&!image)return fail('background photo is required');
  if (!name) return fail('design name is required');
  return { id: identifier(row.id), name, template: pick(row.template, templates),
    ratio: pick(row.ratio, ['portrait','square','landscape'] as const),
    ...(row.aspect === undefined ? {} : { aspect: number(row.aspect, .25, 4) }),
    language: pick(row.language, ['en','ur','both'] as const),
    background: { kind,
      color: color(bg.color), color2: color(bg.color2), pattern: pick(bg.pattern, patterns), image, ...(bg.fit === undefined ? {} : {fit: pick(bg.fit, ['contain','cover'] as const)}),
      ...(bg.opacity === undefined ? {} : {opacity: number(bg.opacity, 0, 1)}),
      ...(bg.rotation === undefined ? {} : {rotation: number(bg.rotation, -180, 180)}),
      ...(bg.zoom === undefined ? {} : {zoom: number(bg.zoom, 1, 3)}),
      ...(bg.offsetX === undefined ? {} : {offsetX: number(bg.offsetX, -1, 1)}),
      ...(bg.offsetY === undefined ? {} : {offsetY: number(bg.offsetY, -1, 1)}) },
    layers: list(row.layers, 30, layer) };
}
export type StudioDesign = ReturnType<typeof design>;
export type InvitationStudio = { version: 1; designs: StudioDesign[]; published?: StudioDesign };
export function validateInvitationStudio(value: unknown): InvitationStudio {
  const row = object(value);
  if (row.version !== 1) return fail('unsupported version');
  // Check the incoming size too, before parsing images or allocating large arrays.
  if (Buffer.byteLength(JSON.stringify(row), 'utf8') > STUDIO_LIMIT) return fail('saved designs exceed 2.5 MB; remove photos or unused drafts');
  const designs = list(row.designs, 8, design);
  const published = row.published == null ? undefined : design(row.published);
  if (published && !designs.some(item => item.id === published.id)) return fail('published design must belong to this event');
  return { version: 1, designs, ...(published ? { published } : {}) };
}


// Repair legacy fixed recipient labels in a response copy only. Preserve all
// unrelated custom text, the chosen recipient's styling, and stored drafts.
export function personalizeRecipientDesign(design: StudioDesign, guestNames: string[]): StudioDesign {
  const names = new Set(guestNames.map(name => name.trim().toLowerCase()).filter(Boolean));
  const legacyRecipient = (layer: StudioDesign['layers'][number]) => {
    if (layer.kind !== 'text' || !('binding' in layer) || layer.binding !== 'custom') return false;
    const match = /^(?:For|برائے)\s+(.+)$/iu.exec(layer.text.trim());
    return !!match && names.has(match[1].trim().toLowerCase());
  };
  const boundRecipient = (layer: StudioDesign['layers'][number]) =>
    layer.kind === 'text' && 'binding' in layer && layer.binding === 'guest';
  // Prefer the existing deliberately styled label over an empty template slot.
  const primary = design.layers.find(legacyRecipient) ??
    design.layers.find(layer => boundRecipient(layer) && 'text' in layer && !!layer.text.trim()) ??
    design.layers.find(boundRecipient);
  if (!primary) return design;
  return { ...design, layers: design.layers.flatMap(layer => {
    if (layer === primary) return [{ ...layer, binding: 'guest' as const, text: '' }];
    return legacyRecipient(layer) || boundRecipient(layer) ? [] : [layer];
  }) };
}
