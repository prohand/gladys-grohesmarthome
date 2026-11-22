// -----------------------------------------------------------------------------
// Entry point of the GROHE Smarthome integration for Gladys Assistant.
//
// This file only creates the SDK instance, hands it to the wiring
// (src/integration.js) and connects. The SDK reads the variables the Gladys
// supervisor gives the container (GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN,
// GLADYS_INTEGRATION_SELECTOR) by itself.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { createIntegration } from './src/integration.js';

const gladys = new GladysIntegration();
const integration = createIntegration(gladys);

// The SDK disconnects cleanly and exits with code 0 on SIGTERM / SIGINT.
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal}, stopping`);
  integration.stop();
});

logger.info('Starting the GROHE Smarthome integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
