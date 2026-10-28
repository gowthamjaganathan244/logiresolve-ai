import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

export interface StackOutputs {
  ApiUrl: string;
  ApiId: string;
  TableName: string;
  UserPoolId: string;
  WebClientId: string;
  ContractTestClientId: string;
  CognitoDomain: string;
  CognitoIssuer: string;
  Functions: string;
  Region: string;
}
export const OUTPUTS_FILE = path.resolve(__dirname, '..', 'cdk-outputs.json');
/** Reads the outputs written by `npm run deploy` (cdk deploy --outputs-file). */
export function loadOutputs(): StackOutputs {
  if (!existsSync(OUTPUTS_FILE)) throw new Error('cdk-outputs.json not found. Run `npm run deploy` first.');
  return (JSON.parse(readFileSync(OUTPUTS_FILE, 'utf8')) as Record<string, StackOutputs>)['logiresolve-dev']!;
}
export const hasOutputs = () => existsSync(OUTPUTS_FILE);
