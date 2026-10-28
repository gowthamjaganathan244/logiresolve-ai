// lr-cases-dev: POST /cases (createInvestigation)
import { createHandler } from '../core/http';
import { lambdaDeps } from '../core/runtime';
import { casesImpls } from '../core/services';

export const handler = createHandler(casesImpls, lambdaDeps);
