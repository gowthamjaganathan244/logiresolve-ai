// lr-shipments-dev: GET /shipments/{id}, /shipments/{id}/events, /shipments/{id}/cases
import { createHandler } from '../core/http';
import { lambdaDeps } from '../core/runtime';
import { shipmentsImpls } from '../core/services';

export const handler = createHandler(shipmentsImpls, lambdaDeps);
