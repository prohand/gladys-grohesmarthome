// A GroheService bound to a fake GROHE cloud.

import { GroheClient } from '../../src/grohe/client.js';
import { GroheService } from '../../src/grohe/service.js';
import { normalizeConfig } from '../../src/config.js';
import { PASSWORD, USERNAME, createFakeGrohe } from './fakeGrohe.js';

export function createTestService(fakeOptions = {}, { now } = {}) {
  const fake = createFakeGrohe(fakeOptions);
  const service = new GroheService({
    createClient: (credentials) => new GroheClient({ ...credentials, fetch: fake.fetch }),
    ...(now ? { now } : {}),
  });
  const config = normalizeConfig({ username: USERNAME, password: PASSWORD });
  service.configure(config);
  return { fake, service, config };
}
