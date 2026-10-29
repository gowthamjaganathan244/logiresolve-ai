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

// This CDK slice predates the backend that is actually deployed (account 465078122271: API 18pvkex1t4,
// table logiresolve-dev-core, pool ap-southeast-2_36ZOu7T92). Deploying it there would collide with
// those resources, so it refuses unless explicitly told it's a separate account.
const DEPLOYED_BACKEND_ACCOUNT = '465078122271';
if (process.env.CDK_DEFAULT_ACCOUNT === DEPLOYED_BACKEND_ACCOUNT && process.env.LOGIRESOLVE_ALLOW_CDK_SLICE !== 'yes') {
  throw new Error(
    `Account ${DEPLOYED_BACKEND_ACCOUNT} already runs the deployed LogiResolve backend. This CDK slice uses the same names ` +
      '(logiresolve-dev-core, logiresolve-dev-api) and is not part of that deployment. Use a separate account.',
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
