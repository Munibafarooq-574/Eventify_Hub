import { BadRequestException } from '@nestjs/common';
import { validateInvitationStudio } from './invitation-studio';

const design = {
  id: 'design-123', name: 'Nikah', template: 'nikah', ratio: 'portrait', language: 'both',
  background: { kind: 'gradient', color: '#ffffff', color2: '#ecd4dc', pattern: 'none', image: '' },
  layers: [{ id: 'layer-123', kind: 'text', x: .1, y: .1, w: .8, h: .2, rotation: 0, binding: 'event',
    text: '', size: 36, color: '#780c60', font: 'urdu', align: 'center', bold: false },
  { id: 'layer-456', kind: 'qr', x: .4, y: .6, w: .2, h: .2, rotation: 0 }],
};
describe('Invitation Studio validation', () => {
  it('round-trips independent drafts and published snapshots without accepting embedded QR secrets', () => {
    const published = JSON.parse(JSON.stringify(design));
    const draft = { ...design, name: 'Draft only', layers: [...design.layers.slice(0,1), { ...design.layers[1], url: 'private' }] };
    const result = validateInvitationStudio({ version: 1, designs: [draft], published });
    expect(result.published).toEqual(published);
    expect(result.designs[0].name).toBe('Draft only');
    expect(result.designs[0].layers[1]).not.toHaveProperty('url');
  });
  it('preserves new artwork patterns and uploaded image aspect/fit without changing legacy designs', () => {
    const art = { ...design, background: {...design.background, kind:'pattern', pattern:'art-nikah'} };
    const uploaded = {...design, id:'upload-123', template:'custom', ratio:'landscape', aspect:1.75,
      background:{...design.background,kind:'image',image:'data:image/jpeg;base64,/9j/2Q==',fit:'contain',zoom:1.5,offsetX:.25,offsetY:-.2},layers:[]};
    const result=validateInvitationStudio({version:1,designs:[art,uploaded],published:uploaded});
    expect(result.designs[0]).toEqual(art);
    expect(result.published).toEqual(uploaded);
    expect(validateInvitationStudio({version:1,designs:[design]}).designs[0]).toEqual(design);
  });
  it('preserves photo opacity, fit, rotation and locked layers in drafts and published snapshots', () => {
    const photo = {...design, background:{...design.background,kind:'image',image:'data:image/jpeg;base64,/9j/2Q==',opacity:0.25,rotation:15,fit:'cover'}, layers:[...design.layers,{id:'photo-123',kind:'image',x:.1,y:.1,w:.5,h:.5,rotation:10,image:'data:image/jpeg;base64,/9j/2Q==',opacity:0,fit:'contain',locked:true}]};
    const result=validateInvitationStudio({version:1,designs:[photo],published:photo});
    expect(result.designs[0]).toEqual(photo);
    expect(result.published).toEqual(photo);
    expect(()=>validateInvitationStudio({version:1,designs:[{...photo,background:{...photo.background,opacity:1.1}}]})).toThrow(BadRequestException);
  });
  it.each(['royal-emerald', 'minimal-ivory', 'floral-luxury', 'marigold-mehndi', 'pearl-nikah', 'art-deco', 'velvet-anniversary', 'garden-birthday', 'starlight-baby', 'graduation-gala', 'corporate-elite', 'evening-soiree'])('round-trips the additional editable template %s', template => {
    const draft={...design,template,background:{...design.background,kind:'pattern',pattern:'art-'+template}};
    const saved=validateInvitationStudio({version:1,designs:[draft],published:draft});
    expect(saved.designs[0]).toEqual(draft);expect(saved.published).toEqual(draft);
  });
  it.each(['silk-ivory','olive-vellum','rose-champagne','orchid-noir','midnight-gatsby','champagne-deco','mughal-jade','sapphire-nikah','saffron-paisley','indigo-blockprint','modern-monogram','linen-celebration','satin-rose','emerald-satin','lunar-pearl','midnight-orbit','terracotta-birthday','coastal-brunch','laurel-honours','navy-commencement','graphite-forum','white-studio','bistro-evening','burgundy-reserve'])('validates premium template %s in drafts and published snapshots', template=>{
    const draft={...design,template,background:{...design.background,kind:'pattern',pattern:'art-'+template}};
    const result=validateInvitationStudio({version:1,designs:[draft],published:draft});
    expect(result.designs[0]).toEqual(draft);expect(result.published).toEqual(draft);
  });
  it.each([
    { ...design, ratio: 'invalid' },
    { ...design, aspect: 0.1 },
    { ...design, aspect: 5 },
    { ...design, background: { ...design.background, fit: 'stretch' } },
    { ...design, background: { ...design.background, zoom: 4 } },
    { ...design, background: { ...design.background, offsetX: 1.1 } },
    { ...design, background: { ...design.background, pattern: 'art-untrusted' } },
    { ...design, layers: [design.layers[0], design.layers[0]] },
    { ...design, layers: [{ ...design.layers[0], rotation: 181 }] },
    { ...design, background: { ...design.background, image: 'data:image/svg+xml;base64,AAAA' } },
    { ...design, layers: [{ ...design.layers[0], text: 'x'.repeat(501) }] },
  ])('rejects malformed design %j', invalid => {
    expect(() => validateInvitationStudio({ version: 1, designs: [invalid] })).toThrow(BadRequestException);
  });
  it('rejects duplicate drafts, oversized payloads and unrelated public snapshots', () => {
    expect(() => validateInvitationStudio({version:1,designs:[design,design]})).toThrow(BadRequestException);
    expect(() => validateInvitationStudio({version:1,designs:[design],published:{...design,id:'another-123'}})).toThrow(BadRequestException);
    expect(() => validateInvitationStudio({version:1,designs:[design],extra:'x'.repeat(2_500_000)})).toThrow(BadRequestException);
  });
});
