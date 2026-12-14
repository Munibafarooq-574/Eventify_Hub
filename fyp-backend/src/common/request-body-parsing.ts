import { INestApplication } from '@nestjs/common';
import { json, urlencoded } from 'express';

// Install all parsers explicitly. Nest's automatic parser detection can treat
// a route-scoped jsonParser as a global parser and skip ordinary JSON requests.
export const requestBodyApplicationOptions = { bodyParser: false } as const;

export function configureRequestBodyParsing(app: INestApplication) {
  // Planner invitations contain images; only this route needs the larger limit.
  app.use('/event-planner', json({ limit: '4mb' }));
  app.use(json());
  app.use(urlencoded({ extended: true }));
}
