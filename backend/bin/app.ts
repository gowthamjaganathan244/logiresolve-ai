#!/usr/bin/env node
import { App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { LogiResolveDevStack } from '../lib/dev-stack';

const REGION = 'ap-southeast-2';
if (process.env.CDK_DEFAULT_REGION && process.env.CDK_DEFAULT_REGION !== REGION) {
  throw new Error(
    `logiresolve-dev deploys only to ${REGION}; your CLI region is ${process.env.CDK_DEFAULT_REGION}. Set AWS_REGION=${REGION}.`,
  );
}

const app = new App();
new LogiResolveDevStack(app, 'logiresolve-dev', {
  stackName: 'logiresolve-dev',
  description: 'LogiResolve AI development backend (Cognito, API Gateway, Lambda, DynamoDB). Dev data only.',
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: REGION },
  envName: 'dev',
  callbackUrls: ['http://localhost:3000/auth/callback'],
  logoutUrls: ['http://localhost:3000/'],
  terminationProtection: false,
});
// Security and best-practice checks run on every synth; unresolved findings fail the synth.
Validations.of(app).addPlugins(new AwsSolutionsChecks(app, { verbose: true }));
